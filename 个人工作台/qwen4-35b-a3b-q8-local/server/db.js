/**
 * 数据层：SQLite (node:sqlite 内置模块，无需第三方依赖)
 * 数据文件位于 项目根目录/data/workbench.db
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = process.env.WORKBENCH_DB || path.join(DATA_DIR, 'workbench.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  project     TEXT NOT NULL DEFAULT '',
  priority    INTEGER NOT NULL DEFAULT 0,      -- 0 无 / 1 低 / 2 中 / 3 高
  due         TEXT,                            -- YYYY-MM-DD
  status      TEXT NOT NULL DEFAULT 'todo',    -- todo | doing | done
  tags        TEXT NOT NULL DEFAULT '',
  done_at     TEXT,
  deleted_at  TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT '',
  done        INTEGER NOT NULL DEFAULT 0,
  done_at     TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS todos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  todo_date   TEXT NOT NULL,                   -- YYYY-MM-DD
  done        INTEGER NOT NULL DEFAULT 0,
  repeat_rule TEXT NOT NULL DEFAULT '',        -- '' | daily | weekdays | weekly | monthly
  deleted_at  TEXT,
  done_at     TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL DEFAULT '',
  body        TEXT NOT NULL DEFAULT '',
  tags        TEXT NOT NULL DEFAULT '',
  pinned      INTEGER NOT NULL DEFAULT 0,
  deleted_at  TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_deleted   ON tasks(deleted_at, status);
CREATE INDEX IF NOT EXISTS idx_tasks_due       ON tasks(due);
CREATE INDEX IF NOT EXISTS idx_items_task      ON task_items(task_id);
CREATE INDEX IF NOT EXISTS idx_todos_date      ON todos(todo_date, deleted_at);
CREATE INDEX IF NOT EXISTS idx_notes_deleted   ON notes(deleted_at);
`);

/* ------------------------------------------------------------------ utils */

export function nowISO() {
  return new Date().toISOString();
}

export function todayStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseTags(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[,，\s]+/)
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean);
}

export function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}
export function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}
export function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

function nextSort(table) {
  const row = get(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM ${table}`);
  return (row?.m || 0) + 1000;
}

/* -------------------------------------------------------------- tasks */

export function taskWithItems(id) {
  const task = get('SELECT * FROM tasks WHERE id = ?', id);
  if (!task) return null;
  task.tags_list = parseTags(task.tags);
  task.items = all(
    'SELECT * FROM task_items WHERE task_id = ? ORDER BY sort_order, id',
    id
  );
  return task;
}

export function listTasks({ includeDeleted = false } = {}) {
  const where = includeDeleted ? '' : 'WHERE deleted_at IS NULL';
  const tasks = all(`SELECT * FROM tasks ${where} ORDER BY sort_order, id`);
  const items = all(
    `SELECT ti.* FROM task_items ti
     JOIN tasks t ON t.id = ti.task_id
     ${includeDeleted ? '' : 'WHERE t.deleted_at IS NULL'}
     ORDER BY ti.sort_order, ti.id`
  );
  const byTask = new Map();
  for (const it of items) {
    if (!byTask.has(it.task_id)) byTask.set(it.task_id, []);
    byTask.get(it.task_id).push(it);
  }
  return tasks.map((t) => ({ ...t, items: byTask.get(t.id) || [] }));
}

export function createTask(data = {}) {
  const ts = nowISO();
  const info = run(
    `INSERT INTO tasks (title, notes, project, priority, due, status, tags, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    data.title || '未命名任务',
    data.notes || '',
    data.project || '',
    data.priority | 0,
    data.due || null,
    data.status || 'todo',
    data.tags || '',
    data.sort_order ?? nextSort('tasks'),
    ts,
    ts
  );
  for (const [i, item] of (data.items || []).entries()) {
    run(
      'INSERT INTO task_items (task_id, title, sort_order, created_at) VALUES (?, ?, ?, ?)',
      Number(info.lastInsertRowid),
      String(item.title ?? item),
      i * 1000,
      ts
    );
  }
  return taskWithItems(Number(info.lastInsertRowid));
}

const TASK_FIELDS = ['title', 'notes', 'project', 'priority', 'due', 'status', 'tags'];

export function updateTask(id, patch = {}) {
  const sets = [];
  const params = [];
  for (const f of TASK_FIELDS) {
    if (patch[f] !== undefined) {
      sets.push(`${f} = ?`);
      params.push(patch[f] === null ? null : patch[f]);
    }
  }
  if (patch.status !== undefined) {
    const done = patch.status === 'done';
    sets.push('done_at = ?');
    params.push(done ? patch.done_at || nowISO() : null);
  }
  if (patch.deleted_at !== undefined) {
    sets.push('deleted_at = ?');
    params.push(patch.deleted_at);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    params.push(nowISO());
    params.push(id);
    run(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`, ...params);
  }
  return taskWithItems(id);
}

export function deleteTask(id, deleted = true) {
  updateTask(id, { deleted_at: deleted ? nowISO() : null });
}

/* -------------------------------------------------------- task items */

export function createTaskItem(taskId, title) {
  const ts = nowISO();
  const info = run(
    'INSERT INTO task_items (task_id, title, sort_order, created_at) VALUES (?, ?, ?, ?)',
    taskId,
    title,
    nextSortItems(taskId),
    ts
  );
  return get('SELECT * FROM task_items WHERE id = ?', Number(info.lastInsertRowid));
}

function nextSortItems(taskId) {
  const row = get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM task_items WHERE task_id = ?', taskId);
  return (row?.m || 0) + 1000;
}

export function updateTaskItem(id, patch = {}) {
  const sets = [];
  const params = [];
  if (patch.title !== undefined) {
    sets.push('title = ?');
    params.push(patch.title);
  }
  if (patch.done !== undefined) {
    sets.push('done = ?', 'done_at = ?');
    params.push(patch.done ? 1 : 0, patch.done ? nowISO() : null);
  }
  if (patch.sort_order !== undefined) {
    sets.push('sort_order = ?');
    params.push(patch.sort_order);
  }
  if (sets.length) {
    params.push(id);
    run(`UPDATE task_items SET ${sets.join(', ')} WHERE id = ?`, ...params);
  }
  return get('SELECT * FROM task_items WHERE id = ?', id);
}

export function deleteTaskItem(id) {
  run('DELETE FROM task_items WHERE id = ?', id);
}

/* -------------------------------------------------------------- todos */

export function listTodos({ includeDeleted = false } = {}) {
  const where = includeDeleted ? '' : 'WHERE deleted_at IS NULL';
  return all(`SELECT * FROM todos ${where} ORDER BY todo_date, sort_order, id`);
}

export function createTodo(data = {}) {
  const ts = nowISO();
  const info = run(
    `INSERT INTO todos (title, note, todo_date, repeat_rule, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    data.title || '未命名待办',
    data.note || '',
    data.todo_date || todayStr(),
    data.repeat_rule || '',
    data.sort_order ?? nextSort('todos'),
    ts,
    ts
  );
  return get('SELECT * FROM todos WHERE id = ?', Number(info.lastInsertRowid));
}

const TODO_FIELDS = ['title', 'note', 'todo_date', 'repeat_rule', 'done', 'sort_order'];

export function updateTodo(id, patch = {}) {
  const sets = [];
  const params = [];
  for (const f of TODO_FIELDS) {
    if (patch[f] !== undefined) {
      sets.push(`${f} = ?`);
      params.push(patch[f]);
    }
  }
  if (patch.done !== undefined) {
    sets.push('done_at = ?');
    params.push(patch.done ? nowISO() : null);
  }
  if (patch.deleted_at !== undefined) {
    sets.push('deleted_at = ?');
    params.push(patch.deleted_at);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    params.push(nowISO());
    params.push(id);
    run(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`, ...params);
  }
  return get('SELECT * FROM todos WHERE id = ?', id);
}

export function deleteTodo(id, deleted = true) {
  updateTodo(id, { deleted_at: deleted ? nowISO() : null });
}

/* -------------------------------------------------------------- notes */

export function listNotes({ includeDeleted = false } = {}) {
  const where = includeDeleted ? '' : 'WHERE deleted_at IS NULL';
  return all(`SELECT * FROM notes ${where} ORDER BY pinned DESC, updated_at DESC, id DESC`);
}

export function createNote(data = {}) {
  const ts = nowISO();
  const info = run(
    'INSERT INTO notes (title, body, tags, pinned, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    data.title || '',
    data.body || '',
    data.tags || '',
    data.pinned ? 1 : 0,
    data.sort_order ?? nextSort('notes'),
    ts,
    ts
  );
  return get('SELECT * FROM notes WHERE id = ?', Number(info.lastInsertRowid));
}

const NOTE_FIELDS = ['title', 'body', 'tags', 'pinned', 'sort_order'];

export function updateNote(id, patch = {}) {
  const sets = [];
  const params = [];
  for (const f of NOTE_FIELDS) {
    if (patch[f] !== undefined) {
      sets.push(`${f} = ?`);
      params.push(patch[f]);
    }
  }
  if (patch.deleted_at !== undefined) {
    sets.push('deleted_at = ?');
    params.push(patch.deleted_at);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    params.push(nowISO());
    params.push(id);
    run(`UPDATE notes SET ${sets.join(', ')} WHERE id = ?`, ...params);
  }
  return get('SELECT * FROM notes WHERE id = ?', id);
}

export function deleteNote(id, deleted = true) {
  updateNote(id, { deleted_at: deleted ? nowISO() : null });
}

/* ----------------------------------------------------------- settings */

export function getSetting(key, fallback = null) {
  const row = get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    String(value)
  );
  return { key, value: String(value) };
}

/* --------------------------------------------------- export / import */

export function exportAll() {
  return {
    app: 'personal-workbench',
    version: 1,
    exported_at: nowISO(),
    data: {
      tasks: listTasks({ includeDeleted: true }),
      todos: listTodos({ includeDeleted: true }),
      notes: listNotes({ includeDeleted: true }),
      settings: all('SELECT * FROM settings'),
    },
  };
}

/** 整库替换式导入：事务内清空后重建 */
export function importAll(payload) {
  const data = payload?.data || payload || {};
  db.exec('BEGIN');
  try {
    for (const t of ['task_items', 'tasks', 'todos', 'notes', 'settings']) {
      run(`DELETE FROM ${t}`);
    }
    for (const t of (data.tasks || [])) {
      const info = run(
        `INSERT INTO tasks (id, title, notes, project, priority, due, status, tags, done_at, deleted_at, sort_order, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        t.id, t.title || '', t.notes || '', t.project || '', t.priority | 0, t.due || null,
        t.status || 'todo', t.tags || '', t.done_at || null, t.deleted_at || null,
        t.sort_order ?? 0, t.created_at || nowISO(), t.updated_at || nowISO()
      );
      for (const [i, it] of (t.items || []).entries()) {
        run('INSERT INTO task_items (task_id, title, done, done_at, sort_order, created_at) VALUES (?,?,?,?,?,?)',
          Number(info.lastInsertRowid), String(it.title ?? it), it.done ? 1 : 0, it.done_at || null,
          it.sort_order ?? i * 1000, it.created_at || nowISO());
      }
    }
    for (const t of (data.todos || [])) {
      run(`INSERT INTO todos (id, title, note, todo_date, done, repeat_rule, deleted_at, done_at, sort_order, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        t.id, t.title || '', t.note || '', t.todo_date || todayStr(), t.done ? 1 : 0,
        t.repeat_rule || '', t.deleted_at || null, t.done_at || null, t.sort_order ?? 0,
        t.created_at || nowISO(), t.updated_at || nowISO());
    }
    for (const n of (data.notes || [])) {
      run(`INSERT INTO notes (id, title, body, tags, pinned, deleted_at, sort_order, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        n.id, n.title || '', n.body || '', n.tags || '', n.pinned ? 1 : 0, n.deleted_at || null,
        n.sort_order ?? 0, n.created_at || nowISO(), n.updated_at || nowISO());
    }
    for (const s of (data.settings || [])) {
      run('INSERT INTO settings (key, value) VALUES (?, ?)', s.key, String(s.value));
    }
    // 让自增序列避开已占用的 id
    for (const t of ['tasks', 'todos', 'notes', 'task_items']) {
      run(`DELETE FROM sqlite_sequence WHERE name = ?`, t);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return {
    tasks: listTasks().length,
    todos: listTodos().length,
    notes: listNotes().length,
  };
}

export function bootstrap() {
  return {
    tasks: listTasks(),
    todos: listTodos(),
    notes: listNotes(),
    settings: Object.fromEntries(all('SELECT key, value FROM settings').map((r) => [r.key, r.value])),
    server_today: todayStr(),
  };
}

/* ------------------------------------------------- 首次运行初始化 */

const WELCOME_BODY = `# 欢迎使用个人工作台 👋

这是一个完全运行在本机的任务 / 待办 / 笔记工具，数据保存在项目的 **data/workbench.db**（SQLite）里，不会上传到任何地方。

## 三个入口

- **今天** — 每日默认首页：今日待办、需要关注的任务、最近笔记
- **任务** — 带项目、优先级、截止日、子任务清单的完整任务管理
- **待办** — 按日管理的轻清单，支持「每天 / 工作日 / 每周 / 每月」重复
- **笔记** — Markdown 记录，自动保存，支持置顶与标签

## 最顺手的一件事：⌘K

随时按 **⌘K** 打开命令面板：搜索一切、执行命令、或直接创建。

## 输入语法（在任意输入框里直接用）

| 写法 | 作用 |
| --- | --- |
| \`#标签\` | 打标签 |
| \`@项目名\` | 归入项目 |
| \`!高\` / \`!2\` / \`!低\` | 优先级 |
| \`due:周五\` / \`截止:12-30\` | 截止日期 |
| \`今天\` \`明天\` \`下周一\` \`周末\` | 自动识别为截止日 |
| \`每天\` \`每周\` \`每月\` | 重复待办，完成后自动生成下一期 |

例如：\`写周报 #工作 @内容组 !高 due:周五\`

## 快捷键

- \`⌘K\` 命令面板　\`⌘N\` 新建　\`/\` 搜索　\`⌥1–5\` 切换视图　\`?\` 帮助
- 列表项悬停会出现操作按钮，按住拖动可排序

> 上面的示例内容可以随时删除。左下角「数据」可随时导出 JSON 备份。
`;

/** 数据库为空时写入一份新手引导（可随时删除） */
export function seedIfEmpty() {
  const anyData = get('SELECT (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM todos) + (SELECT COUNT(*) FROM notes) AS n');
  if ((anyData?.n || 0) > 0) return false;

  const t = todayStr();
  const d = (n) => {
    const x = new Date();
    x.setDate(x.getDate() + n);
    return todayStr(x);
  };

  createNote({ title: '欢迎使用个人工作台', body: WELCOME_BODY, tags: '指南', pinned: 1 });
  createTask({ title: '把这条示例任务换成你自己的事', project: '上手指引', priority: 2, due: d(1), tags: '示例', notes: '点开这条任务，右侧可以设置项目、优先级、截止日、子任务清单和 Markdown 备注。' });
  createTask({ title: '试着给任务拆几个子任务', project: '上手指引', priority: 0, due: d(3), tags: '示例' });
  createTodo({ title: '查看今天的安排', todo_date: t, repeat_rule: '' });
  createTodo({ title: '写下明天要做的第一件事', todo_date: t });
  createTodo({ title: '每日复盘 5 分钟', todo_date: d(1), repeat_rule: 'weekdays' });
  setSetting('seeded', '1');
  return true;
}

export const DB_PATH = DB_FILE;