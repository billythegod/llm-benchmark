#!/usr/bin/env node
/* 个人工作台 — 本机 HTTP 服务 + JSON 文件持久化（零依赖） */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const PORT = Number(process.env.PORT || 4188);
const HOST = process.env.HOST || '127.0.0.1';

/* ---------- 数据持久化 ---------- */
const emptyStore = () => ({ tasks: [], todos: [], notes: [] });

function loadStore() {
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const data = JSON.parse(raw);
    return {
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      todos: Array.isArray(data.todos) ? data.todos : [],
      notes: Array.isArray(data.notes) ? data.notes : [],
    };
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('读取数据失败，将使用空数据:', err.message);
    return emptyStore();
  }
}

let store = loadStore();

function saveStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = STORE_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, STORE_PATH); // 原子替换，避免写坏数据
}

/* ---------- 工具 ---------- */
const uid = () => crypto.randomUUID();
const nowISO = () => new Date().toISOString();

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/* ---------- 校验 ---------- */
const PRIORITIES = ['high', 'medium', 'low'];
const STATUSES = ['todo', 'doing', 'done'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function str(v, max) {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}

function cleanTags(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const t of v) {
    const s = str(String(t), 24);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 5) break;
  }
  return out;
}

function cleanDate(v) {
  if (v == null || v === '') return '';
  const s = str(String(v), 10);
  if (!DATE_RE.test(s)) throw new Error('日期格式应为 YYYY-MM-DD');
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime())) throw new Error('日期无效');
  return s;
}

function validateTask(body, isUpdate) {
  const out = {};
  if (!isUpdate || 'title' in body) {
    const title = str(body.title, 200);
    if (!title) throw new Error('任务标题不能为空');
    out.title = title;
  }
  if ('note' in body) out.note = str(body.note, 2000);
  if ('priority' in body) {
    if (!PRIORITIES.includes(body.priority)) throw new Error('优先级无效');
    out.priority = body.priority;
  }
  if ('status' in body) {
    if (!STATUSES.includes(body.status)) throw new Error('状态无效');
    out.status = body.status;
  }
  if ('due' in body) out.due = cleanDate(body.due);
  if ('tags' in body) out.tags = cleanTags(body.tags);
  return out;
}

function validateTodo(body, isUpdate) {
  const out = {};
  if (!isUpdate || 'title' in body) {
    const title = str(body.title, 200);
    if (!title) throw new Error('待办内容不能为空');
    out.title = title;
  }
  if ('date' in body) {
    const d = cleanDate(body.date);
    if (!d) throw new Error('日期不能为空');
    out.date = d;
  } else if (!isUpdate) {
    out.date = new Date().toISOString().slice(0, 10);
  }
  if ('done' in body) out.done = !!body.done;
  return out;
}

function validateNote(body, isUpdate) {
  const out = {};
  if (!isUpdate || 'title' in body) {
    const title = str(body.title, 200);
    if (!title) throw new Error('笔记标题不能为空');
    out.title = title;
  }
  if ('content' in body) out.content = str(body.content, 50000);
  if ('tags' in body) out.tags = cleanTags(body.tags);
  if ('pinned' in body) out.pinned = !!body.pinned;
  return out;
}

/* ---------- 路由 ---------- */
function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  const method = req.method;

  // 静态资源
  if (method === 'GET' && !p.startsWith('/api/')) return serveStatic(p, res);

  if (!p.startsWith('/api/')) return sendError(res, 404, 'Not found');

  const segments = p.split('/').filter(Boolean); // ['api','tasks', ...]
  const resource = segments[1];
  const id = segments[2];

  const handle = async () => {
    /* ---- overview ---- */
    if (p === '/api/overview' && method === 'GET') {
      const today = new Date().toISOString().slice(0, 10);
      const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
      const tasks = store.tasks;
      const todos = store.todos.filter((t) => t.date === today);
      const doneTasks = tasks.filter((t) => t.status === 'done' && t.updatedAt >= weekAgo);
      return sendJson(res, 200, {
        counts: {
          total: tasks.length,
          open: tasks.filter((t) => t.status !== 'done').length,
          doing: tasks.filter((t) => t.status === 'doing').length,
          done: tasks.filter((t) => t.status === 'done').length,
          notes: store.notes.length,
          todosToday: todos.length,
          todosTodayDone: todos.filter((t) => t.done).length,
          doneThisWeek: doneTasks.length,
        },
      });
    }

    /* ---- tasks ---- */
    if (resource === 'tasks' && method === 'GET') return sendJson(res, 200, store.tasks);

    if (resource === 'tasks' && method === 'POST') {
      const body = await readBody(req);
      const clean = validateTask(body, false);
      const task = {
        id: uid(),
        title: clean.title,
        note: clean.note || '',
        priority: clean.priority || 'medium',
        status: clean.status || 'todo',
        due: clean.due || '',
        tags: clean.tags || [],
        createdAt: nowISO(),
        updatedAt: nowISO(),
      };
      store.tasks.unshift(task);
      saveStore();
      return sendJson(res, 201, task);
    }

    if (resource === 'tasks' && method === 'PATCH' && id) {
      const task = store.tasks.find((t) => t.id === id);
      if (!task) return sendError(res, 404, '任务不存在');
      const body = await readBody(req);
      const clean = validateTask(body, true);
      Object.assign(task, clean, { updatedAt: nowISO() });
      saveStore();
      return sendJson(res, 200, task);
    }

    if (resource === 'tasks' && method === 'DELETE' && id) {
      const idx = store.tasks.findIndex((t) => t.id === id);
      if (idx === -1) return sendError(res, 404, '任务不存在');
      store.tasks.splice(idx, 1);
      saveStore();
      return sendJson(res, 200, { ok: true });
    }

    /* ---- todos ---- */
    if (resource === 'todos' && method === 'GET') {
      const date = url.searchParams.get('date');
      const list = date ? store.todos.filter((t) => t.date === date) : store.todos;
      return sendJson(res, 200, list);
    }

    if (resource === 'todos' && method === 'POST') {
      const body = await readBody(req);
      const clean = validateTodo(body, false);
      const todo = {
        id: uid(),
        title: clean.title,
        date: clean.date,
        done: false,
        createdAt: nowISO(),
      };
      store.todos.unshift(todo);
      saveStore();
      return sendJson(res, 201, todo);
    }

    if (resource === 'todos' && method === 'PATCH' && id) {
      const todo = store.todos.find((t) => t.id === id);
      if (!todo) return sendError(res, 404, '待办不存在');
      const body = await readBody(req);
      const clean = validateTodo(body, true);
      if ('done' in clean) todo.done = clean.done;
      if ('title' in clean) todo.title = clean.title;
      if ('date' in clean) todo.date = clean.date;
      saveStore();
      return sendJson(res, 200, todo);
    }

    if (resource === 'todos' && method === 'DELETE' && id) {
      const idx = store.todos.findIndex((t) => t.id === id);
      if (idx === -1) return sendError(res, 404, '待办不存在');
      store.todos.splice(idx, 1);
      saveStore();
      return sendJson(res, 200, { ok: true });
    }

    /* ---- notes ---- */
    if (resource === 'notes' && method === 'GET') return sendJson(res, 200, store.notes);

    if (resource === 'notes' && method === 'POST') {
      const body = await readBody(req);
      const clean = validateNote(body, false);
      const note = {
        id: uid(),
        title: clean.title,
        content: clean.content || '',
        tags: clean.tags || [],
        pinned: !!clean.pinned,
        createdAt: nowISO(),
        updatedAt: nowISO(),
      };
      store.notes.unshift(note);
      saveStore();
      return sendJson(res, 201, note);
    }

    if (resource === 'notes' && method === 'PATCH' && id) {
      const note = store.notes.find((n) => n.id === id);
      if (!note) return sendError(res, 404, '笔记不存在');
      const body = await readBody(req);
      const clean = validateNote(body, true);
      Object.assign(note, clean, { updatedAt: nowISO() });
      saveStore();
      return sendJson(res, 200, note);
    }

    if (resource === 'notes' && method === 'DELETE' && id) {
      const idx = store.notes.findIndex((n) => n.id === id);
      if (idx === -1) return sendError(res, 404, '笔记不存在');
      store.notes.splice(idx, 1);
      saveStore();
      return sendJson(res, 200, { ok: true });
    }

    sendError(res, 404, 'Not found');
  };

  handle().catch((err) => {
    if (res.headersSent) return;
    const msg = err && err.message ? err.message : '服务器内部错误';
    const status = /^(任务标题|待办内容|笔记标题|日期|请求体|日期格式)/.test(msg) ? 400 : 500;
    sendError(res, status, msg);
  });
}

/* ---------- 静态资源 ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(urlPath, res) {
  const decoded = decodeURIComponent(urlPath);
  let rel = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  if (rel === '.' || rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) return sendError(res, 403, 'Forbidden');

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA fallback: 未命中的非 API 路径返回 index.html
      const idx = path.join(PUBLIC_DIR, 'index.html');
      fs.readFile(idx, (e2, buf) => {
        if (e2) return sendError(res, 404, 'Not found');
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(buf);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------- 启动 ---------- */
const server = http.createServer((req, res) => {
  try {
    route(req, res);
  } catch (err) {
    if (!res.headersSent) sendError(res, 500, err.message || '服务器内部错误');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  个人工作台已启动`);
  console.log(`  本地地址: http://${HOST}:${PORT}\n`);
  console.log(`  数据文件: ${STORE_PATH}\n`);
});

process.on('SIGINT', () => {
  saveStore();
  process.exit(0);
});
process.on('SIGTERM', () => {
  saveStore();
  process.exit(0);
});
