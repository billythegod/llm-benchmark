// HTTP 服务与命令行入口：静态文件、请求体上限、来源校验都在这一层。
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, relPath, createPathScrubber, openStore } from './store.js';
import { createApi } from './api.js';

const DEFAULT_PORT = 4310;
const DEFAULT_HOST = '127.0.0.1';
// 端口被占用时向后最多再试 20 个
const MAX_PORT_TRIES = 20;
const BODY_LIMIT = 10 * 1024 * 1024;
// 超限后不再缓存内容，但为了能把 413 应答出去，会继续丢弃数据直到这个上限
const DRAIN_LIMIT = 64 * 1024 * 1024;
const WRITE_METHODS = new Set(['POST', 'PATCH', 'DELETE']);
const API_PREFIX = '/api';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pdf': 'application/pdf',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

// 所有响应都带这两项：每次都回源校验，且不许浏览器猜类型
const BASE_HEADERS = {
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
};

// ---------------------------------------------------------------- 应答工具

function sendText(res, status, text, type = 'text/plain; charset=utf-8', extra = {}) {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(status, { ...BASE_HEADERS, 'Content-Type': type, ...extra });
  res.end(text);
}

const sendJson = (res, status, payload, extra = {}) => (
  sendText(res, status, JSON.stringify(payload), 'application/json; charset=utf-8', extra)
);

const sendError = (res, status, message) => sendJson(res, status, { ok: false, error: message });

// 发送单个文件。返回 false 表示文件不存在或读不了；isHead 时只发响应头
async function sendFile(res, filePath, isHead) {
  let handle;
  try {
    // 先打开再写响应头：打不开还能正常回 404，而不是发了一半才断开
    handle = await fsp.open(filePath, 'r');
  } catch (err) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR', 'EACCES', 'EPERM'].includes(err.code)) return false;
    throw err;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) { await handle.close(); return false; }
    const headers = {
      ...BASE_HEADERS,
      'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
    };
    if (isHead) { res.writeHead(200, headers); res.end(); await handle.close(); return true; }
    res.writeHead(200, headers);
    const stream = handle.createReadStream(); // 流结束时自动关闭文件句柄
    await new Promise((resolve) => {
      // 'close' 在正常读完和出错时都会触发，用它结束等待；连接提前断开时顺手销毁文件流
      stream.on('close', resolve);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    });
    return true;
  } catch (err) {
    await handle.close().catch(() => {});
    throw err;
  }
}

// ---------------------------------------------------------------- 请求体

// 读到上限就停止缓存并丢弃后续数据，等客户端发完再回 413（直接断开会让 fetch 收不到应答）
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > BODY_LIMIT) {
        tooLarge = true;
        chunks.length = 0;
        if (total > DRAIN_LIMIT) req.destroy();
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    // 'end' 在正常读完时触发；连接被客户端提前断开时只会有 'close'，据此判断请求不完整
    req.on('end', () => finish({ aborted: false, tooLarge, text: tooLarge ? '' : Buffer.concat(chunks).toString('utf8') }));
    req.on('error', () => finish({ aborted: true, tooLarge: false, text: '' }));
    req.on('close', () => finish({ aborted: true, tooLarge: false, text: '' }));
  });
}

const isJsonType = (header) => typeof header === 'string'
  && header.split(';')[0].trim().toLowerCase() === 'application/json';

// 带了 Origin 就必须是本服务自己的回环地址，用于挡住其他网页借浏览器对本机接口发请求
function isAllowedOrigin(origin, port) {
  let url;
  try { url = new URL(origin); } catch { return false; }
  if (url.protocol !== 'http:') return false;
  if (Number(url.port || 80) !== port) return false;
  return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
}

// ---------------------------------------------------------------- 静态文件

const isInside = (dir, target) => target === dir || target.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

// 明显的穿越写法：反斜杠，以及编码过的点 / 斜杠 / 反斜杠 / 空字节
const SUSPICIOUS_PATH = /[\\]|%(?:2e|2f|5c|00)/i;

async function serveStatic(res, method, rawPath, publicDir) {
  if (method !== 'GET' && method !== 'HEAD') return sendError(res, 405, '静态资源只支持 GET');
  let decoded;
  try {
    // 必须检查"原始"请求路径：URL 解析器会把 %2e%2e 当成 .. 悄悄折叠，到这一步就看不出来了
    if (SUSPICIOUS_PATH.test(rawPath)) return sendText(res, 403, '禁止访问');
    decoded = decodeURIComponent(rawPath);
  } catch {
    return sendError(res, 400, '请求路径编码不正确');
  }
  const segments = decoded.split('/');
  // 隐藏文件和目录（以 . 开头）一律不对外提供
  if (segments.some((s) => s === '..' || (s.length > 1 && s.startsWith('.')))) {
    return sendText(res, 403, '禁止访问');
  }
  // 已排除 ..，normalize 只会折叠 . 和重复斜杠
  const relative = path.posix.normalize(decoded);
  // 无扩展名的路径（含首页）回退到 index.html，交给前端路由
  const target = path.posix.extname(relative) ? relative : '/index.html';

  let realRoot;
  try { realRoot = await fsp.realpath(publicDir); } catch {
    return sendText(res, 404, 'Not Found'); // 静态目录还不存在（前端尚未就绪）
  }
  const candidate = path.resolve(publicDir, `.${target}`);
  if (!isInside(publicDir, candidate)) return sendText(res, 403, '禁止访问');
  let realTarget;
  try { realTarget = await fsp.realpath(candidate); } catch { return sendText(res, 404, 'Not Found'); }
  // 解析后的真实路径必须仍在静态目录内：挡住指向目录外的软链接
  if (!isInside(realRoot, realTarget)) return sendText(res, 403, '禁止访问');
  if (!(await sendFile(res, realTarget, method === 'HEAD'))) return sendText(res, 404, 'Not Found');
  return undefined;
}

// ---------------------------------------------------------------- 请求分发

async function handleApi(req, res, method, rawPath, query, ctx) {
  const origin = req.headers.origin;
  if (origin !== undefined && !isAllowedOrigin(origin, ctx.port)) {
    return sendError(res, 403, '请求来源不被允许');
  }
  if (WRITE_METHODS.has(method) && !isJsonType(req.headers['content-type'])) {
    return sendError(res, 415, '请求的 Content-Type 必须是 application/json');
  }
  let body;
  if (WRITE_METHODS.has(method)) {
    const read = await readBody(req);
    if (read.aborted) return undefined; // 连接已断，应答无处可送
    if (read.tooLarge) return sendError(res, 413, '请求体超过 10MB 限制');
    if (!read.text.trim()) {
      body = {}; // 没带请求体（例如 restore）按空对象处理
    } else {
      try { body = JSON.parse(read.text); } catch { return sendError(res, 400, '请求体不是合法的 JSON'); }
    }
  }
  let pathname;
  try { pathname = decodeURIComponent(rawPath); } catch { return sendError(res, 400, '请求路径编码不正确'); }
  const result = await ctx.router.handle({ method, pathname, query, body });
  const headers = { ...BASE_HEADERS, 'Cache-Control': 'no-store', ...result.headers };
  return sendText(res, result.status, result.text ?? JSON.stringify(result.body), 'application/json; charset=utf-8', headers);
}

async function handleRequest(req, res, ctx) {
  const method = req.method || 'GET';
  const rawUrl = String(req.url || '/');
  const withoutFragment = rawUrl.split('#')[0];
  const q = withoutFragment.indexOf('?');
  const query = new URLSearchParams(q === -1 ? '' : withoutFragment.slice(q + 1));
  // 折叠开头的重复斜杠：客户端把带尾斜杠的地址和 "/api/.." 拼在一起时会出现 "//api/.."
  const rawPath = (q === -1 ? withoutFragment : withoutFragment.slice(0, q)).replace(/^\/{2,}/, '/');
  if (rawPath === API_PREFIX || rawPath.startsWith(`${API_PREFIX}/`)) {
    return handleApi(req, res, method, rawPath, query, ctx);
  }
  return serveStatic(res, method, rawPath, ctx.publicDir);
}

// ---------------------------------------------------------------- startServer

function listenOnce(server, host, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => { server.off('listening', onListening); reject(err); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

// 端口被占用时向后依次尝试
async function listenWithRetry(server, host, port) {
  let current = port;
  for (let attempt = 0; ; attempt += 1) {
    try {
      await listenOnce(server, host, current);
      // 传 0 时由系统分配端口，实际端口要从 server 上读
      return { port: server.address().port, attempts: attempt };
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || port === 0 || attempt >= MAX_PORT_TRIES) throw err;
      current += 1;
    }
  }
}

// 展示地址永远由程序自己拼：通配地址换成回环地址，不把任何外部输入拼进 URL
function displayUrl(host, port) {
  let name = host;
  if (!name || name === '0.0.0.0' || name === '::' || name === 'localhost') name = '127.0.0.1';
  if (name === '::1') name = '[::1]';
  return `http://${name}:${port}`;
}

/**
 * 启动服务。port 为 0 时由系统分配端口。
 * 返回 { url, port, close() }；close() 会停止接收新请求并刷盘。
 * 这里的 open 参数只是占位：打开浏览器只由命令行入口 main() 负责，测试不会触发。
 */
export async function startServer({
  port = 0,
  host = DEFAULT_HOST,
  dataDir = path.join(ROOT, 'data'),
  publicDir = path.join(ROOT, 'public'),
  open: openBrowserRequested = false,
} = {}) {
  void openBrowserRequested;
  const store = await openStore(dataDir);
  const scrub = createPathScrubber(dataDir, publicDir);
  const ctx = { port: 0, publicDir: path.resolve(publicDir), router: createApi({ store }) };
  const server = http.createServer((req, res) => {
    handleRequest(req, res, ctx).catch((err) => {
      // 未预期的异常：打印到 stderr（去掉本机路径）并回 500 JSON
      const pathPart = String(req.url || '/').split('?')[0];
      console.error(`[案头][错误] 处理请求出错 ${req.method} ${pathPart}：${scrub(err?.stack || err)}`);
      sendError(res, 500, '服务器内部错误');
    });
  });
  // 协议解析失败（例如裸 TCP 探测）时回一个 400 并断开，不让默认的英文堆栈刷屏
  server.on('clientError', (err, socket) => {
    if (socket.writable && !socket.destroyed) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });

  let actualPort;
  let attempts = 0;
  try {
    ({ port: actualPort, attempts } = await listenWithRetry(server, host, port));
  } catch (err) {
    await store.flush();
    throw err;
  }
  ctx.port = actualPort;

  let closing = null;
  const close = () => {
    if (!closing) {
      closing = (async () => {
        // 先停止接收并等在途请求结束（有上限），再刷盘，避免漏掉正在处理的写操作
        await new Promise((resolve) => {
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          server.close(finish);
          server.closeIdleConnections?.();
          const timer = setTimeout(() => { server.closeAllConnections?.(); finish(); }, 1500);
          timer.unref?.();
        });
        await store.flush();
      })();
    }
    return closing;
  };

  return {
    url: displayUrl(host, actualPort),
    port: actualPort,
    /** 端口被占用时向后尝试的次数，0 表示用的就是指定端口 */
    portAttempts: attempts,
    /** 启动时若从备份恢复，这里是备份文件名；否则为 null */
    recoveredFrom: store.recoveredFrom,
    close,
  };
}

// ---------------------------------------------------------------- 命令行

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    let arg = argv[i];
    let inline;
    const eq = arg.indexOf('=');
    if (arg.startsWith('--') && eq !== -1) {
      inline = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const value = () => (inline !== undefined ? inline : argv[(i += 1)]);
    switch (arg) {
      case '--port': out.port = value(); break;
      case '--host': out.host = value(); break;
      case '--data': case '--data-dir': out.data = value(); break;
      case '--open': out.open = true; break;
      case '--no-open': out.open = false; break;
      default: break; // 未知参数忽略
    }
  }
  return out;
}

// 优先级：命令行参数 > 环境变量 > 默认值
export function resolveOptions(argv, env = process.env) {
  const args = parseArgs(argv);
  const parsePort = (raw) => {
    if (raw === undefined || raw === '') return undefined;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`端口不合法：${raw}`);
    return n;
  };
  const envValue = (name) => (typeof env[name] === 'string' && env[name] !== '' ? env[name] : undefined);
  // NO_OPEN 设了、且不是 0 / false，才表示"不要打开浏览器"
  const envNoOpen = typeof env.NO_OPEN === 'string' && !['', '0', 'false'].includes(env.NO_OPEN.trim().toLowerCase());
  const dataRaw = args.data ?? envValue('DATA_DIR');
  return {
    port: parsePort(args.port) ?? parsePort(envValue('PORT')) ?? DEFAULT_PORT,
    host: args.host ?? envValue('HOST') ?? DEFAULT_HOST,
    dataDir: dataRaw ? path.resolve(dataRaw) : path.join(ROOT, 'data'),
    open: args.open ?? !envNoOpen,
  };
}

function openBrowser(url) {
  if (process.platform !== 'darwin') return;
  // url 由程序自己拼出，不含任何用户输入
  execFile('open', [url], (err) => {
    if (err) console.error(`[案头] 自动打开浏览器失败，请手动访问 ${url}`);
  });
}

export async function main(argv = process.argv.slice(2)) {
  let options;
  let service;
  // 日志里不能出现本机绝对路径：错误信息统一经过它脱敏
  let scrub = createPathScrubber();
  try {
    options = resolveOptions(argv);
    scrub = createPathScrubber(options.dataDir, path.join(ROOT, 'public'));
    service = await startServer(options);
  } catch (err) {
    const reason = err.code === 'EADDRINUSE' ? '端口被占用，且后续端口也都被占用' : scrub(err.message);
    console.error(`[案头] 启动失败：${reason}`);
    process.exitCode = 1;
    return;
  }
  if (service.portAttempts > 0) console.log(`[案头] 端口 ${options.port} 被占用，已改用 ${service.port}`);
  console.log(`[案头] 服务已启动：${service.url}`);
  console.log(`[案头] 数据目录：${relPath(options.dataDir)}`);
  if (service.recoveredFrom) console.log(`[案头] 本次启动从备份 ${service.recoveredFrom} 恢复了数据`);
  if (options.open) openBrowser(service.url);

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    try { await service.close(); } catch (err) { console.error(`[案头] 退出前刷盘出错：${scrub(err.message)}`); }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  // 直接关掉终端窗口时会收到 SIGHUP，也要先把数据落盘
  process.on('SIGHUP', shutdown);

  // 兜底：没被接住的异常不能让进程带着未落盘的数据直接崩掉。先刷盘再退出，日志里去掉本机路径
  let crashed = false;
  const crash = (label, err) => {
    if (crashed) return;
    crashed = true;
    try { console.error(`[案头][错误] ${label}：${scrub(err?.stack || err)}`); } catch { /* 输出流已关闭时忽略 */ }
    service.close().catch(() => {}).finally(() => process.exit(1));
  };
  process.on('uncaughtException', (err) => crash('发生未处理的异常，已保存数据并退出', err));
  process.on('unhandledRejection', (err) => crash('发生未处理的异步错误，已保存数据并退出', err));
}

// 仅当本模块是入口时才执行 main（按真实路径比较，兼容软链接启动）
function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(path.resolve(entry)) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  // main() 自己已经处理过启动失败；这里只兜真正意料之外的异常
  main().catch((err) => {
    console.error(`[案头] 启动失败：${createPathScrubber()(err?.message ?? err)}`);
    process.exitCode = 1;
  });
}
