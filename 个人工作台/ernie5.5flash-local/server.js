'use strict';

/**
 * 个人工作台 · 本地服务
 * 零依赖：静态文件 + JSON 持久化 + REST API
 * 启动：node server.js  然后打开 http://127.0.0.1:4173
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { Store, COLLECTIONS } = require('./lib/store');

const PORT = Number(process.env.PORT || 4318);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 4 * 1024 * 1024;

const store = new Store();
store.load();

// 数据文件位置提示（启动时打印一次）
const DATA_FILE = path.relative(process.cwd(), require('./lib/store').DB_FILE);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/* ---------------------------------- 工具 ---------------------------------- */

const uid = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);
const bool = (v, fallback = false) => (typeof v === 'boolean' ? v : fallback);
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const nullableStr = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const dateOrNull = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const strArray = (v) =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, 20) : [];
const color = (v, fallback = '#d4552f') => (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : fallback);

function todayKey() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(Object.assign(new Error('JSON 格式错误'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/* -------------------------------- 字段规整 -------------------------------- */

function applyTask(target, body, isNew) {
  if (isNew || 'title' in body) target.title = str(body.title).trim().slice(0, 200) || (isNew ? '未命名任务' : target.title);
  if (isNew || 'notes' in body) target.notes = str(body.notes).slice(0, 20000);
  if (isNew || 'projectId' in body) target.projectId = nullableStr(body.projectId);
  if (isNew || 'status' in body) {
    const status = ['todo', 'doing', 'done'].includes(body.status) ? body.status : 'todo';
    if (status !== target.status) {
      target.completedAt = status === 'done' ? new Date().toISOString() : null;
    }
    target.status = status;
  }
  if (isNew || 'priority' in body) target.priority = Math.min(3, Math.max(0, num(body.priority, 1)));
  if (isNew || 'due' in body) target.due = dateOrNull(body.due);
  if (isNew || 'tags' in body) target.tags = strArray(body.tags);
}

function applyProject(target, body, isNew) {
  if (isNew || 'name' in body) target.name = str(body.name).trim().slice(0, 60) || (isNew ? '未命名项目' : target.name);
  if (isNew || 'color' in body) target.color = color(body.color);
  if (isNew || 'archived' in body) target.archived = bool(body.archived);
}

function applyHabit(target, body, isNew) {
  if (isNew || 'name' in body) target.name = str(body.name).trim().slice(0, 60) || (isNew ? '未命名习惯' : target.name);
  if (isNew || 'icon' in body) target.icon = str(body.icon, 'target').slice(0, 30);
  if (isNew || 'color' in body) target.color = color(body.color, '#2f6b57');
  if (isNew || 'target' in body) target.target = Math.min(50, Math.max(1, num(body.target, 1)));
  if (isNew || 'unit' in body) target.unit = str(body.unit, '次').slice(0, 6);
  if (isNew || 'archived' in body) target.archived = bool(body.archived);
  if (isNew) target.log = {};
}

function applyTodo(target, body, isNew) {
  if (isNew || 'text' in body) target.text = str(body.text).trim().slice(0, 300) || (isNew ? '新的待办' : target.text);
  if (isNew || 'done' in body) target.done = bool(body.done);
  if (isNew || 'date' in body) target.date = dateOrNull(body.date) || todayKey();
}

function applyNote(target, body, isNew) {
  if (isNew || 'title' in body) target.title = str(body.title).slice(0, 200);
  if (isNew || 'body' in body) target.body = str(body.body).slice(0, 200000);
  if (isNew || 'tags' in body) target.tags = strArray(body.tags);
  if (isNew || 'pinned' in body) target.pinned = bool(body.pinned);
  if (isNew || 'color' in body) target.color = color(body.color, '');
}

function applyFocus(target, body, isNew) {
  if (isNew || 'minutes' in body) target.minutes = Math.min(600, Math.max(1, num(body.minutes, 25)));
  if (isNew || 'taskId' in body) target.taskId = nullableStr(body.taskId);
  if (isNew || 'startedAt' in body) target.startedAt = str(body.startedAt, new Date().toISOString());
}

const APPLIERS = {
  tasks: applyTask,
  projects: applyProject,
  habits: applyHabit,
  todos: applyTodo,
  notes: applyNote,
  focus: applyFocus,
};

function newEntity(col) {
  const now = new Date().toISOString();
  const base = { id: uid(col.slice(0, 3)), createdAt: now, updatedAt: now };
  if (col === 'tasks') return { ...base, title: '', notes: '', projectId: null, status: 'todo', priority: 1, due: null, tags: [], completedAt: null };
  if (col === 'projects') return { ...base, name: '', color: '#d4552f', archived: false };
  if (col === 'habits') return { ...base, name: '', icon: 'target', color: '#2f6b57', target: 1, unit: '次', log: {}, archived: false };
  if (col === 'todos') return { ...base, text: '', done: false, date: todayKey() };
  if (col === 'notes') return { ...base, title: '', body: '', tags: [], pinned: false, color: '' };
  return base;
}

/* ---------------------------------- 路由 ---------------------------------- */

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method.toUpperCase();

  if (parts[1] === 'health') return send(res, 200, { ok: true, now: new Date().toISOString() });

  if (parts[1] === 'state' && method === 'GET') {
    return send(res, 200, store.state);
  }

  if (parts[1] === 'export' && method === 'GET') {
    const body = JSON.stringify(store.state, null, 2);
    return send(res, 200, body, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="workbench-${todayKey()}.json"`,
    });
  }

  if (parts[1] === 'import' && method === 'POST') {
    const body = await readJson(req);
    const next = body && body.state ? body.state : body;
    if (!next || typeof next !== 'object' || !Array.isArray(next.tasks)) {
      return send(res, 400, { error: '导入的数据格式不正确' });
    }
    store.replace(next);
    return send(res, 200, store.state);
  }

  if (parts[1] === 'reset' && method === 'POST') {
    store.reset();
    return send(res, 200, store.state);
  }

  if (parts[1] === 'settings' && method === 'PATCH') {
    const body = await readJson(req);
    const s = store.state.settings;
    if (typeof body.name === 'string') s.name = body.name.slice(0, 40);
    if (['light', 'dark', 'auto'].includes(body.theme)) s.theme = body.theme;
    if (body.weekStart === 0 || body.weekStart === 1) s.weekStart = body.weekStart;
    if (Number.isFinite(Number(body.focusMinutes))) s.focusMinutes = Math.min(120, Math.max(5, Number(body.focusMinutes)));
    store.persist();
    return send(res, 200, store.state);
  }

  // 习惯打卡：/api/habits/:id/toggle
  if (parts[1] === 'habits' && parts[3] === 'toggle' && method === 'POST') {
    const habit = store.state.habits.find((h) => h.id === parts[2]);
    if (!habit) return send(res, 404, { error: '习惯不存在' });
    const body = await readJson(req);
    const date = dateOrNull(body.date) || todayKey();
    const current = num(habit.log[date], 0);
    const next = current >= habit.target ? 0 : habit.target;
    if (next === 0) delete habit.log[date];
    else habit.log[date] = next;
    habit.updatedAt = new Date().toISOString();
    store.persist();
    return send(res, 200, habit);
  }

  // 任务 / 待办 勾选
  if ((parts[1] === 'tasks' || parts[1] === 'todos') && parts[3] === 'toggle' && method === 'POST') {
    const list = store.state[parts[1]];
    const item = list.find((x) => x.id === parts[2]);
    if (!item) return send(res, 404, { error: '记录不存在' });
    if (parts[1] === 'tasks') {
      item.status = item.status === 'done' ? 'todo' : 'done';
      item.completedAt = item.status === 'done' ? new Date().toISOString() : null;
    } else {
      item.done = !item.done;
    }
    item.updatedAt = new Date().toISOString();
    store.persist();
    return send(res, 200, item);
  }

  // 集合级操作
  const col = parts[1];
  if (COLLECTIONS.includes(col)) {
    const list = store.collection(col);

    if (method === 'GET' && !parts[2]) return send(res, 200, list);

    if (method === 'POST' && !parts[2]) {
      const body = await readJson(req);
      const entity = newEntity(col);
      APPLIERS[col](entity, body, true);
      entity.updatedAt = new Date().toISOString();
      list.push(entity);
      store.persist();
      return send(res, 201, entity);
    }

    if (parts[2]) {
      const idx = list.findIndex((x) => x.id === parts[2]);
      if (idx === -1) return send(res, 404, { error: '记录不存在' });

      if (method === 'PATCH') {
        const body = await readJson(req);
        const entity = list[idx];
        APPLIERS[col](entity, body, false);
        entity.updatedAt = new Date().toISOString();
        if (col === 'notes' || col === 'tasks') entity.updatedAt = new Date().toISOString();
        store.persist();
        return send(res, 200, entity);
      }

      if (method === 'DELETE') {
        const [removed] = list.splice(idx, 1);
        store.persist();
        return send(res, 200, removed);
      }
    }
  }

  return send(res, 404, { error: '接口不存在' });
}

function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (_) {
    return send(res, 400, { error: '路径错误' });
  }
  if (pathname === '/') pathname = '/index.html';

  const filePath = path.join(PUBLIC_DIR, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, { error: '禁止访问' });

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // 单页应用回退
      if (!path.extname(pathname)) {
        return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, buf) => {
          if (e2) return send(res, 404, { error: '未找到' });
          res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
          res.end(buf);
        });
      }
      return send(res, 404, { error: '未找到' });
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-store' : 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: '方法不允许' });
    return serveStatic(req, res, url);
  } catch (err) {
    console.error('[api]', err);
    if (!res.headersSent) send(res, err.status || 500, { error: err.message || '服务器内部错误' });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  个人工作台已启动');
  console.log(`  ➜  http://${HOST}:${PORT}`);
  console.log(`  ➜  数据文件 ${DATA_FILE}`);
  console.log('');
});

function shutdown() {
  console.log('\n已保存数据，再见。');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);