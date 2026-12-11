#!/usr/bin/env node
// 个人工作台 —— 本地服务入口。
// 一个进程同时提供：REST API（/api/*）、前端静态资源（dist/）或 Vite 开发中间件。
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { openDatabase } from './db.js';
import { createRepo, HttpError } from './repo.js';
import { seedIfNeeded } from './seed.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const MAX_BODY = 25 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function parseArgs(argv) {
  const opts = { dev: false, open: true, seed: true, help: false, port: undefined, host: undefined, db: undefined };
  for (const arg of argv) {
    if (arg === '--dev') opts.dev = true;
    else if (arg === '--no-open') opts.open = false;
    else if (arg === '--no-seed') opts.seed = false;
    else if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg.startsWith('--port=')) opts.port = Number(arg.slice(7));
    else if (arg.startsWith('--host=')) opts.host = arg.slice(7);
    else if (arg.startsWith('--db=')) opts.db = arg.slice(5);
    else {
      console.error(`未知参数：${arg}`);
      opts.help = true;
    }
  }
  return opts;
}

function printHelp() {
  console.log(`个人工作台

用法：node server/index.js [选项]

选项：
  --dev          开发模式（使用 Vite 中间件，支持热更新）
  --port=端口     指定端口，默认 4580（被占用时自动顺延）
  --host=地址     监听地址，默认 127.0.0.1（仅本机可访问）
  --db=路径       数据库文件路径，默认 data/workbench.db
  --no-seed      首次启动时不写入引导数据
  --no-open      启动后不自动打开浏览器
  -h, --help     显示帮助

环境变量：PORT、HOST、WORKBENCH_DB、WORKBENCH_NO_OPEN、WORKBENCH_NO_SEED`);
}

function sendJson(res, status, payload) {
  if (status === 204) {
    res.writeHead(204);
    res.end();
    return;
  }
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, '请求内容过大');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, '请求内容不是有效的 JSON');
  }
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    /* 打不开浏览器不影响服务 */
  }
}

/**
 * 为生产模式生成内容安全策略：允许内联脚本的方式是计算其 SHA-256 哈希，
 * 这样首屏的主题预设脚本仍然可以运行，同时阻止其他任何内联脚本。
 */
async function buildContentSecurityPolicy() {
  try {
    const html = await readFile(path.join(DIST, 'index.html'), 'utf8');
    const hashes = [];
    for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      hashes.push(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
    }
    const scriptSrc = ["'self'", ...hashes].join(' ');
    return [
      "default-src 'self'",
      `script-src ${scriptSrc}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; ');
  } catch {
    return null;
  }
}

async function listenWithFallback(server, port, host, attemptsLeft = 20) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('error', onError);
      if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
        resolve(listenWithFallback(server, port + 1, host, attemptsLeft - 1));
      } else {
        reject(err);
      }
    };
    server.once('error', onError);
    server.listen(port, host, () => {
      server.removeListener('error', onError);
      resolve(port);
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const port = Number.isFinite(args.port) ? args.port : Number(process.env.PORT) || 4580;
  const host = args.host || process.env.HOST || '127.0.0.1';
  const dbPath = path.resolve(args.db || process.env.WORKBENCH_DB || path.join(ROOT, 'data', 'workbench.db'));
  const shouldOpen = args.open && !process.env.WORKBENCH_NO_OPEN;
  const shouldSeed = args.seed && !process.env.WORKBENCH_NO_SEED;

  let db;
  try {
    db = openDatabase(dbPath);
  } catch (err) {
    if (err && err.code === 'ERR_UNKNOWN_BUILTIN_MODULE') {
      console.error('当前 Node.js 版本不支持 node:sqlite，请升级到 Node.js 24 或更高版本。');
      process.exit(1);
    }
    throw err;
  }
  const repo = createRepo(db);
  const seeded = seedIfNeeded(repo, { enabled: shouldSeed });

  // ---------- 路由 ----------
  /** @type {Array<[string, string, (ctx: any) => any, number?]>} */
  const routes = [
    ['GET', '/api/health', () => ({ ok: true, time: new Date().toISOString() })],
    ['GET', '/api/bootstrap', () => repo.bootstrap()],

    ['GET', '/api/tasks', () => repo.listTasks()],
    ['POST', '/api/tasks', (c) => repo.createTask(c.body), 201],
    ['POST', '/api/tasks/reorder', (c) => repo.reorderTasks(c.body?.items)],
    ['POST', '/api/tasks/bulk', (c) => repo.bulkUpdateTasks(c.body?.ids, c.body?.patch)],
    ['POST', '/api/tasks/bulk-delete', (c) => repo.bulkDeleteTasks(c.body?.ids)],
    ['POST', '/api/tasks/bulk-restore', (c) => repo.bulkRestoreTasks(c.body?.ids)],
    ['PATCH', '/api/tasks/:id', (c) => repo.updateTask(c.params.id, c.body)],
    ['DELETE', '/api/tasks/:id', (c) => repo.deleteTask(c.params.id, c.query.get('permanent') === '1')],
    ['POST', '/api/tasks/:id/restore', (c) => repo.restoreTask(c.params.id)],
    ['POST', '/api/tasks/:id/duplicate', (c) => repo.duplicateTask(c.params.id), 201],

    ['GET', '/api/projects', () => repo.listProjects()],
    ['POST', '/api/projects', (c) => repo.createProject(c.body), 201],
    ['PATCH', '/api/projects/:id', (c) => repo.updateProject(c.params.id, c.body)],
    ['DELETE', '/api/projects/:id', (c) => repo.deleteProject(c.params.id)],

    ['GET', '/api/tags', () => repo.listTags()],
    ['POST', '/api/tags', (c) => repo.createTag(c.body), 201],
    ['PATCH', '/api/tags/:id', (c) => repo.updateTag(c.params.id, c.body)],
    ['DELETE', '/api/tags/:id', (c) => repo.deleteTag(c.params.id)],

    ['GET', '/api/notes', () => repo.listNotes()],
    ['POST', '/api/notes', (c) => repo.createNote(c.body), 201],
    ['PATCH', '/api/notes/:id', (c) => repo.updateNote(c.params.id, c.body)],
    ['DELETE', '/api/notes/:id', (c) => repo.deleteNote(c.params.id, c.query.get('permanent') === '1')],
    ['POST', '/api/notes/:id/restore', (c) => repo.restoreNote(c.params.id)],

    ['GET', '/api/habits', () => ({ habits: repo.listHabits(), logs: repo.listHabitLogs() })],
    ['POST', '/api/habits', (c) => repo.createHabit(c.body), 201],
    ['PATCH', '/api/habits/:id', (c) => repo.updateHabit(c.params.id, c.body)],
    ['DELETE', '/api/habits/:id', (c) => repo.deleteHabit(c.params.id)],
    ['POST', '/api/habits/:id/toggle', (c) => repo.toggleHabit(c.params.id, c.body?.date)],

    ['PUT', '/api/daily/:date', (c) => repo.putDailyLog(c.params.date, c.body)],
    ['PUT', '/api/focus/:date', (c) => repo.putFocusItems(c.params.date, c.body?.slots)],
    ['GET', '/api/focus-sessions', () => repo.listFocusSessions()],
    ['POST', '/api/focus-sessions', (c) => repo.createFocusSession(c.body), 201],
    ['DELETE', '/api/focus-sessions/:id', (c) => repo.deleteFocusSession(c.params.id)],

    ['GET', '/api/settings', () => repo.getSettings()],
    ['PUT', '/api/settings', (c) => repo.putSettings(c.body)],

    ['POST', '/api/trash/empty', () => repo.emptyTrash()],
    ['GET', '/api/backup/export', () => repo.exportAll()],
    ['POST', '/api/backup/import', (c) => repo.importAll(c.body)],
    ['GET', '/api/backup/db', () => null], // 特殊处理：直接下载数据库文件
  ];

  function matchRoute(method, pathname) {
    const segments = pathname.split('/').filter(Boolean);
    let pathMatched = false;
    for (const [rMethod, pattern, handler, status] of routes) {
      const parts = pattern.split('/').filter(Boolean);
      if (parts.length !== segments.length) continue;
      const params = {};
      let matched = true;
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i];
        if (part.startsWith(':')) {
          try {
            params[part.slice(1)] = decodeURIComponent(segments[i]);
          } catch {
            matched = false;
            break;
          }
        } else if (part !== segments[i]) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
      pathMatched = true;
      if (rMethod === method) return { handler, params, status: status ?? 200 };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  }

  async function handleApi(req, res, url) {
    // 只接受同源请求：浏览器发起的写操作必须来自本服务自身页面
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin) {
        let originHost = '';
        try {
          originHost = new URL(origin).host;
        } catch {
          originHost = '';
        }
        if (originHost !== req.headers.host) throw new HttpError(403, '拒绝跨站请求');
      }
      const contentType = String(req.headers['content-type'] || '');
      if (!contentType.includes('application/json')) {
        throw new HttpError(415, '请求必须使用 application/json');
      }
    }

    const match = matchRoute(req.method, url.pathname);
    if (!match) throw new HttpError(404, '接口不存在');
    if (match.methodNotAllowed) throw new HttpError(405, '不支持的请求方法');

    if (url.pathname === '/api/backup/db') {
      repo.checkpoint();
      const filename = `workbench-${new Date().toISOString().slice(0, 10)}.db`;
      const size = statSync(dbPath).size;
      res.writeHead(200, {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Length': size,
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      });
      createReadStream(dbPath).pipe(res);
      return;
    }

    const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readJson(req, MAX_BODY);
    const result = await match.handler({ params: match.params, body, query: url.searchParams, req });
    sendJson(res, match.status, result);
  }

  // ---------- 静态资源 ----------
  /** @type {string | null} */
  let csp = null; // 启动时根据模式决定是否启用

  async function sendFile(req, res, filePath) {
    let info;
    try {
      info = await stat(filePath);
    } catch {
      return false;
    }
    if (!info.isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    const isHashed = filePath.includes(`${path.sep}assets${path.sep}`);
    const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': info.size,
      ETag: etag,
      'Cache-Control': isHashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (ext === '.html') {
      // 禁止被其他网站嵌入，避免针对本机应用的点击劫持
      headers['X-Frame-Options'] = 'DENY';
      headers['Referrer-Policy'] = 'no-referrer';
      if (csp) headers['Content-Security-Policy'] = csp;
    }
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': headers['Cache-Control'] });
      res.end();
      return true;
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    createReadStream(filePath).pipe(res);
    return true;
  }

  async function serveStatic(req, res, url) {
    let rel;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end('Bad Request');
      return;
    }
    if (rel.endsWith('/')) rel += 'index.html';
    const filePath = path.join(DIST, rel);
    if (filePath !== DIST && !filePath.startsWith(DIST + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if (await sendFile(req, res, filePath)) return;
    // 单页应用：未命中的路径回退到 index.html
    if (!path.extname(rel) && (await sendFile(req, res, path.join(DIST, 'index.html')))) return;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
  }

  function serveMissingBuild(res) {
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>个人工作台</title>
<style>body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f6f7f9;color:#1b1f27;display:grid;place-items:center;height:100vh;margin:0}
.box{background:#fff;border:1px solid #e3e6eb;border-radius:14px;padding:28px 32px;max-width:520px;box-shadow:0 8px 30px rgba(16,24,40,.08)}
code{background:#f1f3f6;padding:2px 6px;border-radius:6px;font-size:13px}h1{font-size:18px;margin:0 0 12px}p{line-height:1.7;color:#5b6472;font-size:14px}</style></head>
<body><div class="box"><h1>还没有前端构建产物</h1>
<p>请在项目目录运行 <code>npm run build</code> 后刷新页面，或者运行 <code>npm run dev</code> 进入开发模式。</p>
<p>如果 node_modules 不存在，请先执行 <code>npm install</code>。</p></div></body></html>`;
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  }

  // ---------- 启动 ----------
  const hasBuild = existsSync(path.join(DIST, 'index.html'));
  let dev = args.dev;
  if (!dev && !hasBuild) {
    try {
      await import('vite');
      dev = true;
      console.log('未找到 dist/ 构建产物，已自动切换到开发模式（Vite）。');
    } catch {
      dev = false;
    }
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const run = async () => {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
        return;
      }
      if (dev && vite) {
        vite.middlewares(req, res, () => {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
        });
        return;
      }
      if (!hasBuild) {
        serveMissingBuild(res);
        return;
      }
      await serveStatic(req, res, url);
    };
    run().catch((err) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message });
        return;
      }
      console.error(`[${new Date().toISOString()}] ${req.method} ${url.pathname} 处理失败：`, err);
      sendJson(res, 500, { error: '服务器内部错误' });
    });
  });

  if (!dev) csp = await buildContentSecurityPolicy();

  /** @type {import('vite').ViteDevServer | null} */
  let vite = null;
  if (dev) {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      root: ROOT,
      appType: 'spa',
      logLevel: 'info',
      server: { middlewareMode: true, hmr: { server } },
    });
  }

  const actualPort = await listenWithFallback(server, port, host);
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const url = `http://${displayHost}:${actualPort}`;

  console.log('');
  console.log('  个人工作台已启动');
  console.log(`  ➜  打开 ${url}`);
  console.log(`  ➜  数据文件 ${dbPath}`);
  console.log(`  ➜  模式 ${dev ? '开发（Vite 热更新）' : '生产（静态资源）'}${seeded ? ' · 已写入首次引导数据' : ''}`);
  if (host !== '127.0.0.1' && host !== 'localhost') {
    console.log('  ⚠  当前监听地址不是 127.0.0.1，局域网内其他设备可能可以访问。');
  }
  console.log('  按 Ctrl+C 停止服务');
  console.log('');

  if (shouldOpen) openBrowser(url);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    server.close();
    try {
      if (vite) await vite.close();
    } catch {
      /* 忽略 */
    }
    try {
      repo.checkpoint();
      db.close();
    } catch {
      /* 忽略 */
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('启动失败：', err);
  process.exit(1);
});
