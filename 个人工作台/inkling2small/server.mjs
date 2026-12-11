// 个人工作台 — 本地服务（Node 标准库 + node:sqlite，零外部依赖）
// 启动: node server.mjs  然后访问 http://127.0.0.1:8787
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { promises as fs, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'workbench.db');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';

// ---------- 数据库 ----------
mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','doing','done')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('high','medium','low')),
  due_date TEXT,
  tags TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  day TEXT,                       -- 'YYYY-MM-DD'，NULL = 待办池（未排期）
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  done_at TEXT
);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_todos_day ON todos(day);
CREATE INDEX IF NOT EXISTS idx_notes_pinned ON notes(pinned);
`);

const q = (sql, params = []) => db.prepare(sql).all(...params);
const one = (sql, params = []) => db.prepare(sql).get(...params);
const run = (sql, params = []) => db.prepare(sql).run(...params);
const nowISO = () => new Date().toISOString();
const todayStr = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const addDays = (base, days) => {
  const d = new Date(base + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ---------- 工具 ----------
const sendJSON = (res, status, obj) => {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
};
const bad = (res, msg) => sendJSON(res, 400, { error: msg });
const notFound = (res) => sendJSON(res, 404, { error: 'not found' });
const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) {
        reject(new Error('body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
    req.on('error', reject);
  });

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00'));
const cleanTags = (s) =>
  String(s || '')
    .split(/[,，、\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12)
    .join(',');
const str = (v, max = 5000) => (v == null ? '' : String(v).slice(0, max).trim());
const intId = (s) => {
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// ---------- 业务逻辑 ----------
function tasksQuery({ status, priority, q: search, tag, due }) {
  const where = [], params = [];
  if (status && ['todo', 'doing', 'done'].includes(status)) { where.push('status = ?'); params.push(status); }
  if (priority && ['high', 'medium', 'low'].includes(priority)) { where.push('priority = ?'); params.push(priority); }
  if (search) { where.push('(title LIKE ? OR detail LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  if (tag) { where.push("(',' || tags || ',') LIKE ?"); params.push(`%,${tag},%`); }
  if (due === 'today') { where.push('due_date = ? AND status != ?'); params.push(todayStr(), 'done'); }
  else if (due === 'overdue') { where.push('due_date < ? AND status != ?'); params.push(todayStr(), 'done'); }
  else if (due === 'soon') { where.push('due_date BETWEEN ? AND ? AND status != ?'); params.push(todayStr(), addDays(todayStr(), 3), 'done'); }
  const sql = `SELECT * FROM tasks ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY status='done', priority='high' DESC, due_date IS NULL, due_date ASC, updated_at DESC`;
  return q(sql, params);
}

function todosForDay(day) {
  if (day === 'inbox') return q(`SELECT * FROM todos WHERE day IS NULL ORDER BY done ASC, id ASC`);
  if (!isDate(day)) return null;
  return q(`SELECT * FROM todos WHERE day = ? ORDER BY done ASC, id ASC`, [day]);
}

function notesQuery({ q: search, tag, pinned }) {
  const where = [], params = [];
  if (search) { where.push('(title LIKE ? OR body LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  if (tag) { where.push("(',' || tags || ',') LIKE ?"); params.push(`%,${tag},%`); }
  if (pinned === '1') { where.push('pinned = 1'); }
  const sql = `SELECT * FROM notes ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY pinned DESC, updated_at DESC`;
  return q(sql, params);
}

function allTags() {
  const rows = q(`SELECT tags FROM tasks UNION ALL SELECT tags FROM notes`);
  const map = new Map();
  for (const r of rows) for (const t of r.tags.split(',').map((x) => x.trim()).filter(Boolean)) map.set(t, (map.get(t) || 0) + 1);
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));
}

function overview() {
  const today = todayStr();
  const todos = todosForDay(today);
  const doing = q(`SELECT * FROM tasks WHERE status = 'doing' ORDER BY priority='high' DESC, updated_at DESC`);
  const overdue = q(`SELECT * FROM tasks WHERE due_date < ? AND status != 'done' ORDER BY due_date ASC`, [today]);
  const dueToday = q(`SELECT * FROM tasks WHERE due_date = ? AND status != 'done' ORDER BY priority='high' DESC`, [today]);
  const soon = q(`SELECT * FROM tasks WHERE due_date BETWEEN ? AND ? AND status != 'done' ORDER BY due_date ASC`, [today, addDays(today, 3)]);
  const openTasks = one(`SELECT COUNT(*) AS n FROM tasks WHERE status != 'done'`).n;
  const totalNotes = one(`SELECT COUNT(*) AS n FROM notes`).n;
  const weekAgo = addDays(today, -7);
  const doneWeek = one(`SELECT COUNT(*) AS n FROM tasks WHERE completed_at >= ?`, [weekAgo]).n
    + one(`SELECT COUNT(*) AS n FROM todos WHERE done_at >= ?`, [weekAgo]).n;
  const pinned = q(`SELECT * FROM notes WHERE pinned = 1 ORDER BY updated_at DESC LIMIT 6`);
  const recent = q(`SELECT * FROM notes ORDER BY updated_at DESC LIMIT 6`);
  const inboxCount = one(`SELECT COUNT(*) AS n FROM todos WHERE day IS NULL AND done = 0`).n;
  const yesterday = addDays(today, -1);
  const carryCount = one(`SELECT COUNT(*) AS n FROM todos WHERE day = ? AND done = 0`, [yesterday]).n;
  return {
    today, weekday: new Date(today + 'T00:00:00').getDay(),
    todos, todosDone: todos.filter((t) => t.done).length, todosTotal: todos.length,
    doing, overdue, dueToday, soon, openTasks, totalNotes, doneWeek,
    pinned, recent, inboxCount, yesterday, carryCount,
  };
}

function globalSearch(text) {
  const like = `%${text}%`;
  return {
    tasks: q(`SELECT * FROM tasks WHERE title LIKE ? OR detail LIKE ? ORDER BY updated_at DESC LIMIT 20`, [like, like]),
    todos: q(`SELECT * FROM todos WHERE title LIKE ? ORDER BY done ASC, id ASC LIMIT 20`, [like]),
    notes: q(`SELECT * FROM notes WHERE title LIKE ? OR body LIKE ? ORDER BY updated_at DESC LIMIT 20`, [like, like]),
  };
}

// ---------- 路由 ----------
const routes = [
  // 概览
  ['GET', '/api/overview', async () => ({ ok: true, data: overview() })],
  ['GET', '/api/search', async (_req, url) => {
    const term = str(url.searchParams.get('q'), 200);
    if (!term) return { ok: true, data: { tasks: [], todos: [], notes: [] } };
    return { ok: true, data: globalSearch(term) };
  }],
  ['GET', '/api/meta/tags', async () => ({ ok: true, data: allTags() })],
  ['GET', '/api/health', async () => ({ ok: true, data: { db: DB_PATH } })],

  // 任务
  ['GET', '/api/tasks/:id', async (_req, _url, _body, id) => {
    const cur = one('SELECT * FROM tasks WHERE id = ?', [id]);
    if (!cur) return notFound(_req);
    return { ok: true, data: cur };
  }],
  ['GET', '/api/tasks', async (_req, url) => ({
    ok: true,
    data: tasksQuery({
      status: url.searchParams.get('status'),
      priority: url.searchParams.get('priority'),
      q: str(url.searchParams.get('q'), 200),
      tag: str(url.searchParams.get('tag'), 60),
      due: url.searchParams.get('due'),
    }),
  })],
  ['POST', '/api/tasks', async (_req, url, body) => {
    const title = str(body.title, 300);
    if (!title) return bad(_req, '标题不能为空');
    const status = ['todo', 'doing', 'done'].includes(body.status) ? body.status : 'todo';
    const priority = ['high', 'medium', 'low'].includes(body.priority) ? body.priority : 'medium';
    const due = body.due_date ? str(body.due_date, 10) : null;
    if (due && !isDate(due)) return bad(_req, '截止日期格式应为 YYYY-MM-DD');
    const tags = cleanTags(body.tags);
    const detail = str(body.detail, 20000);
    const info = run(
      `INSERT INTO tasks (title, detail, status, priority, due_date, tags, created_at, updated_at, completed_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [title, detail, status, priority, due, tags, nowISO(), nowISO(), status === 'done' ? nowISO() : null]
    );
    return { ok: true, data: one('SELECT * FROM tasks WHERE id = ?', [info.lastInsertRowid]) };
  }],
  ['PATCH', '/api/tasks/:id', async (_req, url, body, id) => {
    const cur = one('SELECT * FROM tasks WHERE id = ?', [id]);
    if (!cur) return notFound(_req);
    const title = body.title != null ? str(body.title, 300) : cur.title;
    if (!title) return bad(_req, '标题不能为空');
    const detail = body.detail != null ? str(body.detail, 20000) : cur.detail;
    const status = body.status != null ? (['todo', 'doing', 'done'].includes(body.status) ? body.status : cur.status) : cur.status;
    const priority = body.priority != null ? (['high', 'medium', 'low'].includes(body.priority) ? body.priority : cur.priority) : cur.priority;
    const due_date = body.due_date !== undefined ? (body.due_date ? str(body.due_date, 10) : null) : cur.due_date;
    if (due_date && !isDate(due_date)) return bad(_req, '截止日期格式应为 YYYY-MM-DD');
    const tags = body.tags != null ? cleanTags(body.tags) : cur.tags;
    const completed_at = status === 'done' ? (cur.completed_at || nowISO()) : null;
    run(
      `UPDATE tasks SET title=?, detail=?, status=?, priority=?, due_date=?, tags=?, updated_at=?, completed_at=? WHERE id=?`,
      [title, detail, status, priority, due_date, tags, nowISO(), completed_at, id]
    );
    return { ok: true, data: one('SELECT * FROM tasks WHERE id = ?', [id]) };
  }],
  ['DELETE', '/api/tasks/:id', async (_req, _url, _body, id) => {
    run('DELETE FROM tasks WHERE id = ?', [id]);
    return { ok: true };
  }],

  // 待办
  ['GET', '/api/todos', async (_req, url) => {
    const day = url.searchParams.get('day') || todayStr();
    const data = todosForDay(day);
    if (data === null) return bad(_req, '日期格式应为 YYYY-MM-DD，或 inbox');
    return { ok: true, data };
  }],
  ['POST', '/api/todos', async (_req, _url, body) => {
    const title = str(body.title, 300);
    if (!title) return bad(_req, '内容不能为空');
    const day = body.day === 'inbox' || body.day == null ? null : str(body.day, 10);
    if (day && !isDate(day)) return bad(_req, '日期格式应为 YYYY-MM-DD');
    const info = run(`INSERT INTO todos (title, done, day, created_at) VALUES (?, 0, ?, ?)`, [title, day, nowISO()]);
    return { ok: true, data: one('SELECT * FROM todos WHERE id = ?', [info.lastInsertRowid]) };
  }],
  ['PATCH', '/api/todos/:id', async (_req, _url, body, id) => {
    const cur = one('SELECT * FROM todos WHERE id = ?', [id]);
    if (!cur) return notFound(_req);
    const title = body.title != null ? str(body.title, 300) : cur.title;
    if (!title) return bad(_req, '内容不能为空');
    const done = body.done != null ? (body.done ? 1 : 0) : cur.done;
    const day = body.day !== undefined ? (body.day === 'inbox' || !body.day ? null : str(body.day, 10)) : cur.day;
    if (day && !isDate(day)) return bad(_req, '日期格式应为 YYYY-MM-DD');
    const done_at = done ? (cur.done_at || nowISO()) : null;
    run(`UPDATE todos SET title=?, done=?, day=?, done_at=? WHERE id=?`, [title, done, day, done_at, id]);
    return { ok: true, data: one('SELECT * FROM todos WHERE id = ?', [id]) };
  }],
  ['DELETE', '/api/todos/:id', async (_req, _url, _body, id) => {
    run('DELETE FROM todos WHERE id = ?', [id]);
    return { ok: true };
  }],
  ['POST', '/api/todos/migrate', async (_req, _url, body) => {
    const from = str(body.from, 10), to = str(body.to, 10);
    if (!isDate(from) || !isDate(to)) return bad(_req, '日期格式应为 YYYY-MM-DD');
    const info = run(`UPDATE todos SET day = ? WHERE day = ? AND done = 0`, [to, from]);
    return { ok: true, data: { moved: info.changes } };
  }],

  // 笔记
  ['GET', '/api/notes/:id', async (_req, _url, _body, id) => {
    const cur = one('SELECT * FROM notes WHERE id = ?', [id]);
    if (!cur) return notFound(_req);
    return { ok: true, data: cur };
  }],
  ['GET', '/api/notes', async (_req, url) => ({
    ok: true,
    data: notesQuery({
      q: str(url.searchParams.get('q'), 200),
      tag: str(url.searchParams.get('tag'), 60),
      pinned: url.searchParams.get('pinned'),
    }),
  })],
  ['POST', '/api/notes', async (_req, _url, body) => {
    const title = str(body.title, 300);
    if (!title) return bad(_req, '标题不能为空');
    const info = run(
      `INSERT INTO notes (title, body, tags, pinned, created_at, updated_at) VALUES (?,?,?,0,?,?)`,
      [title, str(body.body, 50000), cleanTags(body.tags), nowISO(), nowISO()]
    );
    return { ok: true, data: one('SELECT * FROM notes WHERE id = ?', [info.lastInsertRowid]) };
  }],
  ['PATCH', '/api/notes/:id', async (_req, _url, body, id) => {
    const cur = one('SELECT * FROM notes WHERE id = ?', [id]);
    if (!cur) return notFound(_req);
    const title = body.title != null ? str(body.title, 300) : cur.title;
    if (!title) return bad(_req, '标题不能为空');
    const bodyText = body.body != null ? str(body.body, 50000) : cur.body;
    const tags = body.tags != null ? cleanTags(body.tags) : cur.tags;
    const pinned = body.pinned != null ? (body.pinned ? 1 : 0) : cur.pinned;
    run(`UPDATE notes SET title=?, body=?, tags=?, pinned=?, updated_at=? WHERE id=?`, [title, bodyText, tags, pinned, nowISO(), id]);
    return { ok: true, data: one('SELECT * FROM notes WHERE id = ?', [id]) };
  }],
  ['DELETE', '/api/notes/:id', async (_req, _url, _body, id) => {
    run('DELETE FROM notes WHERE id = ?', [id]);
    return { ok: true };
  }],
];

function matchRoute(method, pathname) {
  for (const [m, pattern] of routes) {
    if (m !== method) continue;
    const pParts = pattern.split('/');
    const uParts = pathname.split('/');
    if (pParts.length !== uParts.length) continue;
    const params = [];
    let ok = true;
    for (let i = 0; i < pParts.length; i++) {
      if (pParts[i].startsWith(':')) params.push(intId(uParts[i]));
      else if (pParts[i] !== uParts[i]) { ok = false; break; }
    }
    if (!ok) continue;
    if (params.some((p) => p === null)) continue;
    return { handler: routes.find(([mm, pp]) => mm === m && pp === pattern)[2], id: params[0] ?? null };
  }
  return null;
}

// 健壮的 URL 解析：同时支持百分号编码与原始 UTF-8 字节
function parseUrl(req) {
  const raw = req.url || '/';
  const [rawPath, rawQuery] = raw.split('?');
  let pathname = rawPath || '/';
  try { pathname = decodeURIComponent(pathname); } catch { /* 保留原样 */ }
  const params = new Map();
  if (rawQuery) {
    for (const pair of rawQuery.split('&')) {
      const idx = pair.indexOf('=');
      const k = idx === -1 ? pair : pair.slice(0, idx);
      const v = idx === -1 ? '' : pair.slice(idx + 1).replace(/\+/g, ' ');
      try { params.set(decodeURIComponent(k), decodeURIComponent(v)); }
      catch { params.set(k, v); }
    }
  }
  return { pathname, searchParams: { get: (k) => (params.has(k) ? params.get(k) : null) } };
}

// ---------- 静态文件 ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};
async function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  try {
    const content = await fs.readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': content.length,
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
  }
}

// ---------- 主服务 ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = parseUrl(req);
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/api/')) {
      const body = req.method === 'POST' || req.method === 'PATCH' ? await readBody(req) : {};
      const match = matchRoute(req.method, pathname);
      if (!match) return notFound(res);
      const out = await match.handler(res, url, body, match.id);
      if (out === undefined) return; // handler 已自行响应（错误情况）
      return sendJSON(res, 200, out);
    }
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    await serveStatic(res, pathname);
  } catch (err) {
    console.error('[error]', err);
    sendJSON(res, 500, { error: '服务器内部错误' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`个人工作台已启动 → http://${HOST}:${PORT}`);
  console.log(`数据文件: ${DB_PATH}`);
});
