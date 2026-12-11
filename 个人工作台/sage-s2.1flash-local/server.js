#!/usr/bin/env node
'use strict';

/**
 * 案头 · 个人工作台 — 本机服务
 * 零依赖：仅使用 Node.js 内置模块（http / fs / path / crypto / node:sqlite）。
 * 存储优先使用内置 node:sqlite；不可用时自动退回 JSON 文件（临时文件 + 原子重命名 + 备份）。
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT) || 7681;
const HOST = process.env.HOST || '127.0.0.1';
const DAY = 86400000;
const TRASH_TTL = 30 * DAY;
const BODY_LIMIT = 8 * 1024 * 1024;

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------------- 基础工具 ---------------- */

const uuid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();
const todayStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function isDateStr(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00');
  return !Number.isNaN(d.getTime()) && todayStr(d) === v;
}
function normTags(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const t of v) {
    const s = str(t, 24);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 10) break;
  }
  return out;
}
function normColor(v, fallback) {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}

/* ---------------- 存储层 ---------------- */

function sqliteAvailable() {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const d = new DatabaseSync(':memory:');
    d.exec('CREATE TABLE t(a)');
    d.prepare('INSERT INTO t VALUES (1)').run();
    d.prepare('SELECT a FROM t').get();
    d.close();
    return true;
  } catch {
    return false;
  }
}

function createSqliteStore(file) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  const stmtGet = db.prepare('SELECT v FROM kv WHERE k = ?');
  const stmtSet = db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
  return {
    engine: 'sqlite',
    read() {
      const row = stmtGet.get('state');
      return row ? JSON.parse(row.v) : null;
    },
    write(state) { stmtSet.run('state', JSON.stringify(state)); },
    close() { try { db.close(); } catch { /* ignore */ } },
  };
}

function createJsonStore(file) {
  const tmp = file + '.tmp';
  const bak = file + '.bak';
  return {
    engine: 'json',
    read() {
      try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* 损坏则尝试备份 */ }
      try { if (fs.existsSync(bak)) return JSON.parse(fs.readFileSync(bak, 'utf8')); } catch { /* 放弃 */ }
      return null;
    },
    write(state) {
      const json = JSON.stringify(state);
      if (fs.existsSync(file)) fs.copyFileSync(file, bak);
      fs.writeFileSync(tmp, json);
      fs.renameSync(tmp, file);
    },
    close() { /* 无需处理 */ },
  };
}

const store = sqliteAvailable()
  ? createSqliteStore(path.join(DATA_DIR, 'workbench.db'))
  : createJsonStore(path.join(DATA_DIR, 'state.json'));

/* ---------------- 数据模型与校验 ---------------- */

function defaultState() {
  const t = nowIso();
  return {
    version: 1,
    created_at: t,
    lists: [
      { id: uuid(), name: '收件箱', color: '#8a93a3', is_inbox: true, created_at: t, sort_order: 0 },
      { id: uuid(), name: '工作', color: '#35618f', is_inbox: false, created_at: t, sort_order: 1 },
      { id: uuid(), name: '生活', color: '#35785a', is_inbox: false, created_at: t, sort_order: 2 },
    ],
    tasks: [],
    notes: [],
  };
}

function seedState() {
  const s = defaultState();
  const t = nowIso();
  const inbox = s.lists[0];
  s.tasks.push({
    id: uuid(), list_id: inbox.id,
    title: '欢迎来到「案头」· 勾选完成这张卡片试试',
    note: '点击任务标题可以设置截止日期、优先级和标签；拖动任务可以调整顺序。',
    due: todayStr(), priority: 1, tags: ['上手'],
    completed: false, completed_at: null,
    created_at: t, updated_at: t, deleted: false, deleted_at: null, sort_order: 0,
  });
  s.notes.push({
    id: uuid(), title: '案头使用说明', pinned: true, color: '',
    content: [
      '欢迎来到「案头」—— 一个安放在本机的小小工作台。',
      '',
      '## 它能做什么',
      '',
      '- **今日**：今天要做的事放在一处，逾期会标红提醒',
      '- **任务**：清单、截止日期、优先级、标签，支持拖动排序',
      '- **笔记**：支持 Markdown 的笔记，自动保存',
      '',
      '## 试试这些',
      '',
      '1. 在「今日」页的输入框里添加一件今天要做的事',
      '2. 点击任务标题，设置截止日期和优先级',
      '3. 按 `Ctrl+K` 搜索或随手创建；按 `n` 新建任务；按 `?` 查看全部快捷键',
      '',
      '> 数据都保存在本机 data 目录，随时可以在「数据」里导出备份。',
      '',
      '从一件小事开始，今天也会很扎实。',
    ].join('\n'),
    created_at: t, updated_at: t, deleted: false, deleted_at: null,
  });
  return s;
}

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const out = {
    version: 1,
    created_at: typeof s.created_at === 'string' ? s.created_at : nowIso(),
    lists: Array.isArray(s.lists) ? s.lists : [],
    tasks: Array.isArray(s.tasks) ? s.tasks : [],
    notes: Array.isArray(s.notes) ? s.notes : [],
  };

  const lists = [];
  for (const l of out.lists) {
    const name = str(l && l.name, 60);
    if (!name) continue;
    lists.push({
      id: typeof l.id === 'string' && l.id ? l.id : uuid(),
      name,
      color: normColor(l && l.color, '#8a93a3'),
      is_inbox: Boolean(l && l.is_inbox),
      created_at: typeof l.created_at === 'string' ? l.created_at : nowIso(),
      sort_order: Number.isFinite(l && l.sort_order) ? l.sort_order : lists.length,
    });
  }
  if (!lists.length) {
    lists.push({ id: uuid(), name: '收件箱', color: '#8a93a3', is_inbox: true, created_at: nowIso(), sort_order: 0 });
  }
  if (!lists.some(l => l.is_inbox)) lists[0].is_inbox = true;
  out.lists = lists;

  const listIds = new Set(lists.map(l => l.id));
  const inbox = lists.find(l => l.is_inbox);

  out.tasks = out.tasks.filter(Boolean).map((t, i) => ({
    id: typeof t.id === 'string' && t.id ? t.id : uuid(),
    list_id: listIds.has(t.list_id) ? t.list_id : inbox.id,
    title: str(t.title, 500) || '（无标题）',
    note: str(t.note, 20000),
    due: isDateStr(t.due) ? t.due : null,
    priority: [0, 1, 2, 3].includes(t.priority) ? t.priority : 0,
    tags: normTags(t.tags),
    completed: Boolean(t.completed),
    completed_at: typeof t.completed_at === 'string' ? t.completed_at : null,
    created_at: typeof t.created_at === 'string' ? t.created_at : nowIso(),
    updated_at: typeof t.updated_at === 'string' ? t.updated_at : nowIso(),
    deleted: Boolean(t.deleted),
    deleted_at: typeof t.deleted_at === 'string' ? t.deleted_at : null,
    sort_order: Number.isFinite(t.sort_order) ? t.sort_order : i,
  }));

  out.notes = out.notes.filter(Boolean).map((n) => ({
    id: typeof n.id === 'string' && n.id ? n.id : uuid(),
    title: str(n.title, 200),
    content: str(n.content, 100000),
    color: normColor(n.color, ''),
    pinned: Boolean(n.pinned),
    created_at: typeof n.created_at === 'string' ? n.created_at : nowIso(),
    updated_at: typeof n.updated_at === 'string' ? n.updated_at : nowIso(),
    deleted: Boolean(n.deleted),
    deleted_at: typeof n.deleted_at === 'string' ? n.deleted_at : null,
  }));

  return out;
}

let state = normalizeState(store.read());
if (!store.read()) {
  state = seedState();
  persist();
}

function persist() { store.write(state); }

function purgeTrash() {
  const cutoff = Date.now() - TRASH_TTL;
  state.tasks = state.tasks.filter(t => !(t.deleted && t.deleted_at && Date.parse(t.deleted_at) < cutoff));
  state.notes = state.notes.filter(n => !(n.deleted && n.deleted_at && Date.parse(n.deleted_at) < cutoff));
}

const inboxList = () => state.lists.find(l => l.is_inbox) || state.lists[0];

/* ---------------- 业务校验 ---------------- */

function applyTaskPatch(task, body) {
  if (body.title !== undefined) {
    const title = str(body.title, 500);
    if (!title) throw httpError(400, '任务标题不能为空');
    task.title = title;
  }
  if (body.note !== undefined) task.note = str(body.note, 20000);
  if (body.list_id !== undefined) {
    if (body.list_id === null || body.list_id === '') task.list_id = inboxList().id;
    else if (state.lists.some(l => l.id === body.list_id)) task.list_id = body.list_id;
    else throw httpError(400, '清单不存在');
  }
  if (body.due !== undefined) {
    if (body.due === null || body.due === '') task.due = null;
    else if (isDateStr(body.due)) task.due = body.due;
    else throw httpError(400, '截止日期格式应为 YYYY-MM-DD');
  }
  if (body.priority !== undefined) {
    const p = Number(body.priority);
    if (![0, 1, 2, 3].includes(p)) throw httpError(400, '优先级不合法');
    task.priority = p;
  }
  if (body.tags !== undefined) task.tags = normTags(body.tags);
  if (body.completed !== undefined) {
    const c = Boolean(body.completed);
    if (c !== task.completed) {
      task.completed = c;
      task.completed_at = c ? nowIso() : null;
    }
  }
  task.updated_at = nowIso();
}

function applyNotePatch(note, body) {
  if (body.title !== undefined) note.title = str(body.title, 200);
  if (body.content !== undefined) note.content = str(body.content, 100000);
  if (body.color !== undefined) note.color = normColor(body.color, '');
  if (body.pinned !== undefined) note.pinned = Boolean(body.pinned);
  note.updated_at = nowIso();
}

/* ---------------- HTTP 帮助 ---------------- */

function send(res, status, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, headers));
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > BODY_LIMIT) { reject(httpError(413, '请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(httpError(400, 'JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}

/* ---------------- API 处理 ---------------- */

async function handleApi(req, res, pathname) {
  const method = req.method;
  const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readBody(req) : {};
  let m;

  if (pathname === '/api/bootstrap' && method === 'GET') {
    purgeTrash();
    persist();
    return send(res, 200, {
      ok: true,
      lists: state.lists,
      tasks: state.tasks,
      notes: state.notes,
      engine: store.engine,
      dataDir: DATA_DIR,
      today: todayStr(),
    });
  }

  if (pathname === '/api/export' && method === 'GET') {
    const json = JSON.stringify(state, null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="antou-backup-${todayStr()}.json"`,
      'Cache-Control': 'no-store',
    });
    return void res.end(json);
  }

  if (pathname === '/api/import' && method === 'POST') {
    const data = body && body.data;
    if (!data || typeof data !== 'object') throw httpError(400, '缺少备份数据');
    try { fs.writeFileSync(path.join(DATA_DIR, 'backup-before-import.json'), JSON.stringify(state, null, 2)); } catch { /* 备份失败不阻塞 */ }
    state = normalizeState(data);
    persist();
    return send(res, 200, {
      ok: true,
      counts: { lists: state.lists.length, tasks: state.tasks.length, notes: state.notes.length },
    });
  }

  /* ---------- 清单 ---------- */

  if (pathname === '/api/lists' && method === 'POST') {
    const name = str(body.name, 60);
    if (!name) throw httpError(400, '清单名称不能为空');
    const list = {
      id: uuid(), name,
      color: normColor(body.color, '#8a93a3'),
      is_inbox: false, created_at: nowIso(),
      sort_order: Math.max(0, ...state.lists.map(l => l.sort_order)) + 1,
    };
    state.lists.push(list);
    persist();
    return send(res, 200, { ok: true, list });
  }

  if ((m = pathname.match(/^\/api\/lists\/([\w-]+)$/))) {
    const list = state.lists.find(l => l.id === m[1]);
    if (!list) throw httpError(404, '清单不存在');
    if (method === 'PATCH') {
      const name = str(body.name, 60);
      if (body.name !== undefined && !name) throw httpError(400, '清单名称不能为空');
      if (name) list.name = name;
      if (body.color !== undefined) list.color = normColor(body.color, list.color);
      persist();
      return send(res, 200, { ok: true, list });
    }
    if (method === 'DELETE') {
      if (list.is_inbox) throw httpError(400, '默认清单不能删除');
      const inbox = inboxList();
      let moved = 0;
      for (const t of state.tasks) {
        if (t.list_id === list.id) { t.list_id = inbox.id; t.updated_at = nowIso(); moved++; }
      }
      state.lists = state.lists.filter(l => l.id !== list.id);
      persist();
      return send(res, 200, { ok: true, moved });
    }
  }

  /* ---------- 任务 ---------- */

  if (pathname === '/api/tasks/reorder' && method === 'POST') {
    if (!Array.isArray(body.ids)) throw httpError(400, '缺少 ids');
    const seen = new Set();
    const ids = body.ids.filter(id => typeof id === 'string' && !seen.has(id) && seen.add(id)).slice(0, 1000);
    const byId = new Map(state.tasks.map(t => [t.id, t]));
    ids.forEach((id, i) => {
      const t = byId.get(id);
      if (t && !t.deleted) { t.sort_order = i; t.updated_at = nowIso(); }
    });
    persist();
    return send(res, 200, { ok: true, tasks: ids.map(id => byId.get(id)).filter(Boolean) });
  }

  if (pathname === '/api/tasks' && method === 'POST') {
    const t = {
      id: uuid(), list_id: null, title: '', note: '', due: null, priority: 0, tags: [],
      completed: false, completed_at: null, created_at: nowIso(), updated_at: nowIso(),
      deleted: false, deleted_at: null, sort_order: 0,
    };
    applyTaskPatch(t, body);
    const siblings = state.tasks.filter(x => !x.deleted && x.list_id === t.list_id).map(x => x.sort_order);
    t.sort_order = siblings.length ? Math.min(...siblings) - 1 : 0;
    state.tasks.push(t);
    persist();
    return send(res, 200, { ok: true, task: t });
  }

  if ((m = pathname.match(/^\/api\/tasks\/([\w-]+)$/))) {
    const t = state.tasks.find(x => x.id === m[1] && !x.deleted);
    if (!t) throw httpError(404, '任务不存在');
    if (method === 'PATCH') {
      applyTaskPatch(t, body);
      persist();
      return send(res, 200, { ok: true, task: t });
    }
    if (method === 'DELETE') {
      t.deleted = true;
      t.deleted_at = nowIso();
      t.updated_at = nowIso();
      persist();
      return send(res, 200, { ok: true });
    }
  }

  /* ---------- 笔记 ---------- */

  if (pathname === '/api/notes' && method === 'POST') {
    const n = {
      id: uuid(), title: str(body.title, 200), content: str(body.content, 100000),
      color: normColor(body.color, ''), pinned: Boolean(body.pinned),
      created_at: nowIso(), updated_at: nowIso(), deleted: false, deleted_at: null,
    };
    state.notes.push(n);
    persist();
    return send(res, 200, { ok: true, note: n });
  }

  if ((m = pathname.match(/^\/api\/notes\/([\w-]+)$/))) {
    const n = state.notes.find(x => x.id === m[1] && !x.deleted);
    if (!n) throw httpError(404, '笔记不存在');
    // PATCH 与 POST（sendBeacon 兜底）都用于保存
    if (method === 'PATCH' || method === 'POST') {
      applyNotePatch(n, body);
      persist();
      return send(res, 200, { ok: true, note: n });
    }
    if (method === 'DELETE') {
      n.deleted = true;
      n.deleted_at = nowIso();
      n.updated_at = nowIso();
      persist();
      return send(res, 200, { ok: true });
    }
  }

  /* ---------- 回收站 ---------- */

  if (pathname === '/api/trash' && method === 'GET') {
    const tasks = state.tasks.filter(t => t.deleted).sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : -1));
    const notes = state.notes.filter(n => n.deleted).sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : -1));
    return send(res, 200, { ok: true, tasks, notes });
  }

  if (pathname === '/api/trash/restore' && method === 'POST') {
    const type = body.type;
    const id = body.id;
    if (type !== 'task' && type !== 'note') throw httpError(400, '类型不合法');
    const coll = type === 'task' ? state.tasks : state.notes;
    const item = coll.find(x => x.id === id && x.deleted);
    if (!item) throw httpError(404, '内容不存在或已彻底删除');
    item.deleted = false;
    item.deleted_at = null;
    item.updated_at = nowIso();
    persist();
    return send(res, 200, { ok: true, [type]: item });
  }

  if (pathname === '/api/trash/clear' && method === 'POST') {
    state.tasks = state.tasks.filter(t => !t.deleted);
    state.notes = state.notes.filter(n => !n.deleted);
    persist();
    return send(res, 200, { ok: true });
  }

  if ((m = pathname.match(/^\/api\/trash\/(task|note)\/([\w-]+)$/)) && method === 'DELETE') {
    const coll = m[1] === 'task' ? state.tasks : state.notes;
    const idx = coll.findIndex(x => x.id === m[2] && x.deleted);
    if (idx < 0) throw httpError(404, '内容不存在');
    coll.splice(idx, 1);
    persist();
    return send(res, 200, { ok: true });
  }

  throw httpError(404, '接口不存在');
}

/* ---------------- 静态文件 ---------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function serveStatic(res, pathname) {
  let p;
  try { p = decodeURIComponent(pathname === '/' ? '/index.html' : pathname); } catch { return sendText(res, 400, 'bad request'); }
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 403, 'forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendText(res, 404, 'not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------------- 服务入口 ---------------- */

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname.startsWith('/api/')) {
      const result = await handleApi(req, res, u.pathname);
      return result;
    }
    if (req.method === 'GET') return serveStatic(res, u.pathname);
    sendText(res, 405, 'method not allowed');
  } catch (err) {
    const status = err.status || 500;
    if (!res.headersSent) send(res, status, { error: err.message || '服务器错误' });
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  const line = '─'.repeat(46);
  console.log('');
  console.log('  案头 · 个人工作台');
  console.log(`  ${line}`);
  console.log(`  本机访问   http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`  数据目录   ${DATA_DIR}`);
  console.log(`  存储引擎   ${store.engine === 'sqlite' ? 'SQLite（Node 内置）' : 'JSON 文件'}`);
  console.log(`  ${line}`);
  console.log('  Ctrl+C 停止服务');
  console.log('');
});

process.on('SIGINT', () => {
  store.close();
  process.exit(0);
});

process.on('uncaughtException', (err) => {
  console.error('[案头] 未捕获异常:', err);
});