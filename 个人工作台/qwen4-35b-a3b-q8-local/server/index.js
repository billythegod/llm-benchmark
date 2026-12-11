/**
 * 本地工作台服务：纯 Node 内置模块实现（http / fs / path / node:sqlite）
 * 零第三方依赖，`node server/index.js` 即可运行。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bootstrap, exportAll, importAll, get, all, run, nowISO, todayStr, DB_PATH,
  listTasks, taskWithItems, createTask, updateTask, deleteTask,
  createTaskItem, updateTaskItem, deleteTaskItem,
  listTodos, createTodo, updateTodo, deleteTodo,
  listNotes, createNote, updateNote, deleteNote,
  getSetting, setSetting, seedIfEmpty,
} from './db.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || process.argv.find((a) => a.startsWith('--port='))?.split('=')[1] || 4321);
const HOST = process.env.HOST || '127.0.0.1';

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
};

/* ----------------------------------------------------------- helpers */

function sendJSON(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const ok = (res, data) => sendJSON(res, 200, { ok: true, data });
const fail = (res, code, message) => sendJSON(res, code, { ok: false, error: message });

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 20 * 1024 * 1024) throw new Error('请求体过大');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('JSON 解析失败');
  }
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) return fail(res, 403, 'forbidden');

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA 回退
      const fallback = path.join(PUBLIC_DIR, 'index.html');
      if (fs.existsSync(fallback)) {
        return res.writeHead(200, { 'Content-Type': MIME['.html'] }).end(fs.readFileSync(fallback));
      }
      return fail(res, 404, 'not found');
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

/* -------------------------------------------------------------- API */

// 重复待办：完成后自动生成下一期

/** 计算某个重复规则下的下一个日期 */
export function nextRepeatDate(rule, from) {
  const [y, m, d] = String(from).split('-').map(Number);
  const cursor = new Date(y, m - 1, d);
  if (rule === 'weekly') {
    cursor.setDate(cursor.getDate() + 7);
    return todayStr(cursor);
  }
  if (rule === 'monthly') {
    const next = new Date(y, m, d); // 下个月同一天（Date 自动进位）
    if (next.getDate() < d) next.setDate(0); // 月末对齐：1/31 → 2/28(29)
    return todayStr(next);
  }
  if (rule === 'weekdays') {
    let c = new Date(cursor);
    for (let i = 0; i < 10; i++) {
      c.setDate(c.getDate() + 1);
      const dow = c.getDay();
      if (dow !== 0 && dow !== 6) break;
    }
    return todayStr(c);
  }
  cursor.setDate(cursor.getDate() + 1); // daily 及兜底
  return todayStr(cursor);
}

function handleRepeatOnComplete(todo) {
  if (!todo.repeat_rule || !todo.done) return null;
  const date = nextRepeatDate(todo.repeat_rule, todo.todo_date);
  return createTodo({
    title: todo.title,
    note: todo.note,
    todo_date: date,
    repeat_rule: todo.repeat_rule,
    sort_order: todo.sort_order,
  });
}

async function api(req, res, url) {
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const [res0, idStr, sub] = parts;
  const id = idStr ? Number(idStr) : null;
  const method = req.method;

  /* ---------- state / meta ---------- */
  if (res0 === 'state' && method === 'GET') return ok(res, bootstrap());

  if (res0 === 'export' && method === 'GET') {
    const payload = exportAll();
    const stamp = todayStr();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="workbench-backup-${stamp}.json"`,
    });
    return res.end(JSON.stringify(payload, null, 2));
  }

  if (res0 === 'import' && method === 'POST') {
    const body = await readBody(req);
    const counts = importAll(body);
    return ok(res, counts);
  }

  if (res0 === 'settings') {
    if (method === 'GET') return ok(res, { [idStr]: getSetting(idStr) });
    if (method === 'PUT' || method === 'POST') {
      const body = await readBody(req);
      if (res0 === 'settings' && !idStr && body.settings) {
        for (const [k, v] of Object.entries(body.settings)) setSetting(k, v);
      } else if (idStr) {
        setSetting(idStr, body.value ?? '');
      }
      return ok(res, { saved: true });
    }
  }

  /* ---------- tasks ---------- */
  if (res0 === 'tasks') {
    if (id && !sub && method === 'GET') return ok(res, taskWithItems(id));
    if (id && sub === 'items' && method === 'POST') {
      const body = await readBody(req);
      if (!String(body.title || '').trim()) return fail(res, 400, '子任务不能为空');
      const item = createTaskItem(id, String(body.title).trim());
      return ok(res, { task: taskWithItems(id), item });
    }
    if (method === 'GET') return ok(res, listTasks());
    if (method === 'POST') {
      const body = await readBody(req);
      return ok(res, createTask(body));
    }
    if (id && method === 'PATCH') {
      const body = await readBody(req);
      return ok(res, updateTask(id, body));
    }
    if (id && method === 'DELETE') {
      const body = await readBody(req).catch(() => ({}));
      deleteTask(id, body.permanent !== true);
      return ok(res, { deleted: id, permanent: body.permanent === true });
    }
  }

  if (res0 === 'task-items' && id) {
    if (method === 'PATCH') {
      const body = await readBody(req);
      const item = updateTaskItem(id, body);
      return ok(res, { item, task: item ? taskWithItems(item.task_id) : null });
    }
    if (method === 'DELETE') {
      deleteTaskItem(id);
      return ok(res, { deleted: id });
    }
  }

  if (res0 === 'tasks-reorder' && method === 'POST') {
    const body = await readBody(req);
    (body.ids || []).forEach((tid, i) => updateTask(tid, { sort_order: (i + 1) * 1000 }));
    return ok(res, listTasks());
  }

  /* ---------- todos ---------- */
  if (res0 === 'todos') {
    if (method === 'GET') {
      const date = url.searchParams.get('date');
      const rows = listTodos();
      return ok(res, date ? rows.filter((t) => t.todo_date === date) : rows);
    }
    if (method === 'POST') {
      const body = await readBody(req);
      return ok(res, createTodo(body));
    }
    if (id && method === 'PATCH') {
      const body = await readBody(req);
      const todo = updateTodo(id, body);
      const spawned = todo?.done ? handleRepeatOnComplete(todo) : null;
      return ok(res, { todo, spawned });
    }
    if (id && method === 'DELETE') {
      const body = await readBody(req).catch(() => ({}));
      deleteTodo(id, body.permanent !== true);
      return ok(res, { deleted: id, permanent: body.permanent === true });
    }
  }

  if (res0 === 'todos-reorder' && method === 'POST') {
    const body = await readBody(req);
    (body.ids || []).forEach((tid, i) => updateTodo(tid, { sort_order: (i + 1) * 1000 }));
    return ok(res, listTodos());
  }

  /* ---------- notes ---------- */
  if (res0 === 'notes') {
    if (id && !sub && method === 'GET') {
      return ok(res, get('SELECT * FROM notes WHERE id = ?', id) || null);
    }
    if (method === 'GET') return ok(res, listNotes());
    if (method === 'POST') {
      const body = await readBody(req);
      return ok(res, createNote(body));
    }
    if (id && method === 'PATCH') return ok(res, updateNote(id, await readBody(req)));
    if (id && method === 'DELETE') {
      const body = await readBody(req).catch(() => ({}));
      deleteNote(id, body.permanent !== true);
      return ok(res, { deleted: id, permanent: body.permanent === true });
    }
  }

  /* ---------- trash ---------- */
  if (res0 === 'trash' && method === 'GET') {
    return ok(res, {
      tasks: listTasks({ includeDeleted: true }).filter((t) => t.deleted_at),
      todos: listTodos({ includeDeleted: true }).filter((t) => t.deleted_at),
      notes: listNotes({ includeDeleted: true }).filter((n) => n.deleted_at),
    });
  }
  if (res0 === 'trash' && method === 'DELETE') {
    run('DELETE FROM task_items WHERE task_id IN (SELECT id FROM tasks WHERE deleted_at IS NOT NULL)');
    run('DELETE FROM tasks WHERE deleted_at IS NOT NULL');
    run('DELETE FROM todos WHERE deleted_at IS NOT NULL');
    run('DELETE FROM notes WHERE deleted_at IS NOT NULL');
    return ok(res, { purged: true });
  }

  /* ---------- today ---------- */
  if (res0 === 'today') {
    return ok(res, { date: todayStr(), now: nowISO() });
  }

  return fail(res, 404, `未知接口: ${method} ${url.pathname}`);
}

/* ------------------------------------------------------------ server */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/health') {
    return ok(res, { status: 'up', db: DB_PATH, time: nowISO() });
  }

  if (url.pathname.startsWith('/api/')) {
    try {
      await api(req, res, url);
    } catch (err) {
      console.error('[api]', req.method, url.pathname, err);
      if (!res.headersSent) fail(res, 500, err.message || '服务器内部错误');
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method not allowed');
  serveStatic(req, res, url.pathname);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ 端口 ${PORT} 已被占用。可换个端口启动：node server/index.js --port=4400\n`);
    process.exit(1);
  }
  throw err;
});

seedIfEmpty();

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  🗂  个人工作台已启动');
  console.log(`  ➜  地址      http://${HOST}:${PORT}`);
  console.log(`  ➜  数据文件  ${DB_PATH}`);
  console.log('');
  console.log('  按 Ctrl+C 停止服务');
  console.log('');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log('\n  正在保存并退出…');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500);
  });
}