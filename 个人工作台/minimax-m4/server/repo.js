// 数据访问与业务校验层。所有 SQL 都在这里，HTTP 层只做路由与序列化。
import { randomUUID } from 'node:crypto';

export class HttpError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const STATUSES = ['todo', 'doing', 'done'];
const RECURRENCES = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
const FOCUS_KINDS = ['work', 'shortBreak', 'longBreak'];

const now = () => new Date().toISOString();
const uid = () => randomUUID();
const bool = (v) => (v ? 1 : 0);

// ---------- 校验工具 ----------

function str(v, field, { required = false, max = 2000 } = {}) {
  if (v === undefined || v === null) {
    if (required) throw new HttpError(400, `${field}不能为空`);
    return null;
  }
  if (typeof v !== 'string') throw new HttpError(400, `${field}必须是文本`);
  if (required && !v.trim()) throw new HttpError(400, `${field}不能为空`);
  if (v.length > max) throw new HttpError(400, `${field}过长（最多 ${max} 个字符）`);
  return v;
}

function isRealDate(value) {
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function optDate(v, field) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || !DATE_RE.test(v) || !isRealDate(v)) {
    throw new HttpError(400, `${field}格式应为 YYYY-MM-DD`);
  }
  return v;
}

function optTime(v, field) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw new HttpError(400, `${field}格式应为 HH:MM`);
  return v;
}

function optInt(v, field, min, max) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${field}应为 ${min} 到 ${max} 之间的整数`);
  }
  return n;
}

function num(v, field, min = -Infinity, max = Infinity) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${field}不是有效数字`);
  return n;
}

function oneOf(v, field, allowed) {
  if (v === null || v === undefined || v === '') return null;
  if (!allowed.includes(v)) throw new HttpError(400, `${field}取值无效`);
  return v;
}

function color(v, field, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v !== 'string' || !COLOR_RE.test(v)) throw new HttpError(400, `${field}格式应为 #RRGGBB`);
  return v.toLowerCase();
}

function idList(v, field) {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v)) throw new HttpError(400, `${field}必须是数组`);
  const out = [];
  for (const item of v) {
    if (typeof item !== 'string' || !item) throw new HttpError(400, `${field}包含无效的 ID`);
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

function idArray(v, field) {
  const list = idList(v, field);
  if (!list || list.length === 0) throw new HttpError(400, `${field}不能为空`);
  return list;
}

// ---------- 行 -> JSON ----------

function taskJson(row, tagIds = []) {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    status: row.status,
    priority: row.priority,
    dueDate: row.due_date,
    scheduledDate: row.scheduled_date,
    startTime: row.start_time,
    estimateMinutes: row.estimate_minutes,
    projectId: row.project_id,
    parentId: row.parent_id,
    recurrence: row.recurrence,
    sortOrder: row.sort_order,
    completedAt: row.completed_at,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tagIds,
  };
}

function projectJson(row) {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    archived: !!row.archived,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function noteJson(row, tagIds = []) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    pinned: !!row.pinned,
    projectId: row.project_id,
    tagIds,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function habitJson(row) {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    sortOrder: row.sort_order,
    archived: !!row.archived,
    createdAt: row.created_at,
  };
}

// 任务字段：JSON 键 -> 列名
const TASK_COLUMNS = {
  title: 'title',
  notes: 'notes',
  status: 'status',
  priority: 'priority',
  dueDate: 'due_date',
  scheduledDate: 'scheduled_date',
  startTime: 'start_time',
  estimateMinutes: 'estimate_minutes',
  projectId: 'project_id',
  parentId: 'parent_id',
  recurrence: 'recurrence',
  sortOrder: 'sort_order',
};

const NOTE_COLUMNS = {
  title: 'title',
  content: 'content',
  pinned: 'pinned',
  projectId: 'project_id',
};

function parseTaskFields(input, { creating = false } = {}) {
  /** @type {Record<string, any>} */
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);

  if (creating || has('title')) {
    const title = str(input.title, '任务标题', { required: true, max: 500 });
    out.title = title.trim();
  }
  if (creating || has('notes')) out.notes = str(input.notes, '任务备注', { max: 100000 }) ?? '';
  if (creating || has('status')) {
    const status = creating ? (input.status ?? 'todo') : input.status;
    if (!STATUSES.includes(status)) throw new HttpError(400, '任务状态无效');
    out.status = status;
  }
  if (creating || has('priority')) {
    const p = creating ? (input.priority ?? 0) : input.priority;
    out.priority = optInt(p, '优先级', 0, 3) ?? 0;
  }
  if (creating || has('dueDate')) out.due_date = optDate(input.dueDate, '截止日期');
  if (creating || has('scheduledDate')) out.scheduled_date = optDate(input.scheduledDate, '计划日期');
  if (creating || has('startTime')) out.start_time = optTime(input.startTime, '开始时间');
  if (creating || has('estimateMinutes')) {
    out.estimate_minutes = optInt(input.estimateMinutes, '预计时长', 0, 24 * 60);
  }
  if (creating || has('projectId')) {
    out.project_id = str(input.projectId, '项目', { max: 100 }) || null;
  }
  if (creating || has('parentId')) {
    out.parent_id = str(input.parentId, '父任务', { max: 100 }) || null;
  }
  if (creating || has('recurrence')) {
    out.recurrence = oneOf(input.recurrence, '重复规则', RECURRENCES);
  }
  if (creating || has('sortOrder')) {
    out.sort_order = creating && input.sortOrder === undefined ? null : num(input.sortOrder, '排序值', -1e12, 1e12);
  }
  return out;
}

function parseNoteFields(input, { creating = false } = {}) {
  /** @type {Record<string, any>} */
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
  if (creating || has('title')) out.title = str(input.title, '笔记标题', { max: 500 }) ?? '';
  if (creating || has('content')) out.content = str(input.content, '笔记内容', { max: 5_000_000 }) ?? '';
  if (creating || has('pinned')) {
    if (typeof input.pinned !== 'boolean' && input.pinned !== undefined && input.pinned !== null) {
      throw new HttpError(400, '置顶标记必须是布尔值');
    }
    out.pinned = bool(input.pinned);
  }
  if (creating || has('projectId')) out.project_id = str(input.projectId, '项目', { max: 100 }) || null;
  return out;
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createRepo(db) {
  /** @type {Map<string, import('node:sqlite').StatementSync>} */
  const cache = new Map();
  const q = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = db.prepare(sql);
      cache.set(sql, s);
    }
    return s;
  };

  let txDepth = 0;
  const tx = (fn) => {
    if (txDepth > 0) return fn();
    db.exec('BEGIN IMMEDIATE');
    txDepth += 1;
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* 事务已结束 */
      }
      throw err;
    } finally {
      txDepth -= 1;
    }
  };

  // ---------- 关联数据 ----------

  function tagMap(table, keyCol) {
    const map = new Map();
    for (const row of q(`SELECT ${keyCol} AS owner, tag_id FROM ${table}`).all()) {
      const list = map.get(row.owner);
      if (list) list.push(row.tag_id);
      else map.set(row.owner, [row.tag_id]);
    }
    return map;
  }

  function requireProject(id) {
    if (!id) return;
    if (!q('SELECT 1 FROM projects WHERE id = ?').get(id)) throw new HttpError(400, '指定的项目不存在');
  }

  function requireTags(ids) {
    if (!ids) return;
    for (const id of ids) {
      if (!q('SELECT 1 FROM tags WHERE id = ?').get(id)) throw new HttpError(400, '指定的标签不存在');
    }
  }

  function requireParent(id, selfId) {
    if (!id) return;
    if (selfId && id === selfId) throw new HttpError(400, '任务不能作为自己的父任务');
    const parent = q('SELECT id, parent_id FROM tasks WHERE id = ?').get(id);
    if (!parent) throw new HttpError(400, '父任务不存在');
    if (parent.parent_id) throw new HttpError(400, '子任务不能再包含子任务');
  }

  function setTags(table, keyCol, ownerId, ids) {
    q(`DELETE FROM ${table} WHERE ${keyCol} = ?`).run(ownerId);
    const insert = q(`INSERT OR IGNORE INTO ${table} (${keyCol}, tag_id) VALUES (?, ?)`);
    for (const id of ids) insert.run(ownerId, id);
  }

  // ---------- 任务 ----------

  function getTask(id) {
    const row = q('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!row) throw new HttpError(404, '任务不存在');
    const tags = q('SELECT tag_id FROM task_tags WHERE task_id = ?')
      .all(id)
      .map((r) => r.tag_id);
    return taskJson(row, tags);
  }

  function listTasks() {
    const rows = q('SELECT * FROM tasks ORDER BY sort_order ASC, created_at ASC').all();
    const tags = tagMap('task_tags', 'task_id');
    return rows.map((row) => taskJson(row, tags.get(row.id) ?? []));
  }

  function nextSortOrder(status, parentId) {
    const row = q(
      'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM tasks WHERE status = ? AND parent_id IS ? AND deleted_at IS NULL',
    ).get(status, parentId);
    return row.next;
  }

  function createTask(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, '无效的任务数据');
    const f = parseTaskFields(input, { creating: true });
    const tagIds = idList(input.tagIds, '标签') ?? [];
    const id = uid();
    const ts = now();
    const status = f.status;
    const sortOrder = f.sort_order ?? nextSortOrder(status, f.parent_id);

    tx(() => {
      requireProject(f.project_id);
      requireParent(f.parent_id, id);
      requireTags(tagIds);
      q(
        `INSERT INTO tasks (id, title, notes, status, priority, due_date, scheduled_date, start_time,
           estimate_minutes, project_id, parent_id, recurrence, sort_order, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        f.title,
        f.notes,
        status,
        f.priority,
        f.due_date,
        f.scheduled_date,
        f.start_time,
        f.estimate_minutes,
        f.project_id,
        f.parent_id,
        f.recurrence,
        sortOrder,
        status === 'done' ? ts : null,
        ts,
        ts,
      );
      setTags('task_tags', 'task_id', id, tagIds);
    });
    return getTask(id);
  }

  function updateTask(id, patch) {
    if (!patch || typeof patch !== 'object') throw new HttpError(400, '无效的任务数据');
    const existing = q('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '任务不存在');

    const f = parseTaskFields(patch);
    const sets = [];
    const params = [];
    for (const [key, column] of Object.entries(TASK_COLUMNS)) {
      if (Object.prototype.hasOwnProperty.call(f, column)) {
        sets.push(`${column} = ?`);
        params.push(f[column]);
      }
    }
    const ts = now();
    if (Object.prototype.hasOwnProperty.call(f, 'status')) {
      if (f.status === 'done' && existing.status !== 'done') {
        sets.push('completed_at = ?');
        params.push(ts);
      } else if (f.status !== 'done' && existing.status === 'done') {
        sets.push('completed_at = NULL');
      }
    }
    const tagIds = idList(patch.tagIds, '标签');

    tx(() => {
      if (Object.prototype.hasOwnProperty.call(f, 'project_id')) requireProject(f.project_id);
      if (Object.prototype.hasOwnProperty.call(f, 'parent_id')) requireParent(f.parent_id, id);
      requireTags(tagIds);
      if (sets.length > 0) {
        sets.push('updated_at = ?');
        params.push(ts);
        q(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
      }
      if (tagIds) {
        setTags('task_tags', 'task_id', id, tagIds);
        q('UPDATE tasks SET updated_at = ? WHERE id = ?').run(ts, id);
      }
    });
    return getTask(id);
  }

  /** 软删除（连同子任务）或彻底删除 */
  function deleteTask(id, permanent = false) {
    const existing = q('SELECT id FROM tasks WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '任务不存在');
    const ts = now();
    tx(() => {
      if (permanent) {
        q('DELETE FROM tasks WHERE id = ?').run(id);
        return;
      }
      q(
        `WITH RECURSIVE tree(id) AS (
           SELECT id FROM tasks WHERE id = ?
           UNION ALL
           SELECT t.id FROM tasks t JOIN tree ON t.parent_id = tree.id
         )
         UPDATE tasks SET deleted_at = ?, updated_at = ?
         WHERE id IN (SELECT id FROM tree) AND deleted_at IS NULL`,
      ).run(id, ts, ts);
    });
    return { ok: true };
  }

  function restoreTask(id) {
    const existing = q('SELECT id FROM tasks WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '任务不存在');
    const ts = now();
    tx(() => {
      q(
        `WITH RECURSIVE tree(id) AS (
           SELECT id FROM tasks WHERE id = ?
           UNION ALL
           SELECT t.id FROM tasks t JOIN tree ON t.parent_id = tree.id
         )
         UPDATE tasks SET deleted_at = NULL, updated_at = ?
         WHERE id IN (SELECT id FROM tree)`,
      ).run(id, ts);
    });
    return getTask(id);
  }

  function bulkDeleteTasks(ids) {
    const list = idArray(ids, '任务 ID');
    const ts = now();
    tx(() => {
      for (const id of list) {
        if (!q('SELECT 1 FROM tasks WHERE id = ?').get(id)) continue;
        q(
          `WITH RECURSIVE tree(id) AS (
             SELECT id FROM tasks WHERE id = ?
             UNION ALL
             SELECT t.id FROM tasks t JOIN tree ON t.parent_id = tree.id
           )
           UPDATE tasks SET deleted_at = ?, updated_at = ?
           WHERE id IN (SELECT id FROM tree) AND deleted_at IS NULL`,
        ).run(id, ts, ts);
      }
    });
    return { ok: true };
  }

  function bulkRestoreTasks(ids) {
    const list = idArray(ids, '任务 ID');
    const ts = now();
    tx(() => {
      for (const id of list) {
        if (!q('SELECT 1 FROM tasks WHERE id = ?').get(id)) continue;
        q(
          `WITH RECURSIVE tree(id) AS (
             SELECT id FROM tasks WHERE id = ?
             UNION ALL
             SELECT t.id FROM tasks t JOIN tree ON t.parent_id = tree.id
           )
           UPDATE tasks SET deleted_at = NULL, updated_at = ?
           WHERE id IN (SELECT id FROM tree)`,
        ).run(id, ts);
      }
    });
    return { ok: true };
  }

  function duplicateTask(id) {
    const source = getTask(id);
    const copy = createTask({
      title: `${source.title}（副本）`,
      notes: source.notes,
      status: 'todo',
      priority: source.priority,
      dueDate: source.dueDate,
      scheduledDate: source.scheduledDate,
      startTime: source.startTime,
      estimateMinutes: source.estimateMinutes,
      projectId: source.projectId,
      recurrence: source.recurrence,
      tagIds: source.tagIds,
    });
    const children = q('SELECT id FROM tasks WHERE parent_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(id)
      .map((r) => r.id);
    for (const childId of children) {
      const child = getTask(childId);
      createTask({
        title: child.title,
        notes: child.notes,
        status: child.status,
        priority: child.priority,
        projectId: child.projectId,
        parentId: copy.id,
        tagIds: child.tagIds,
      });
    }
    return copy;
  }

  function reorderTasks(items) {
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, '排序数据不能为空');
    if (items.length > 2000) throw new HttpError(400, '一次最多排序 2000 个任务');
    tx(() => {
      const ts = now();
      for (const item of items) {
        if (!item || typeof item.id !== 'string') throw new HttpError(400, '排序数据格式错误');
        const order = num(item.sortOrder, '排序值', -1e12, 1e12);
        const existing = q('SELECT status FROM tasks WHERE id = ?').get(item.id);
        if (!existing) continue;
        if (item.status !== undefined) {
          if (!STATUSES.includes(item.status)) throw new HttpError(400, '任务状态无效');
          const completedAt = item.status === 'done' ? (existing.status === 'done' ? undefined : ts) : null;
          if (completedAt === undefined) {
            q('UPDATE tasks SET sort_order = ?, status = ?, updated_at = ? WHERE id = ?').run(order, item.status, ts, item.id);
          } else {
            q('UPDATE tasks SET sort_order = ?, status = ?, completed_at = ?, updated_at = ? WHERE id = ?').run(
              order,
              item.status,
              completedAt,
              ts,
              item.id,
            );
          }
        } else {
          q('UPDATE tasks SET sort_order = ?, updated_at = ? WHERE id = ?').run(order, ts, item.id);
        }
      }
    });
    return { ok: true };
  }

  function bulkUpdateTasks(ids, patch) {
    if (!patch || typeof patch !== 'object') throw new HttpError(400, '无效的更新数据');
    const updated = [];
    tx(() => {
      for (const id of idArray(ids, '任务 ID')) {
        const task = updateTask(id, patch);
        updated.push(task);
      }
    });
    return updated;
  }

  // ---------- 项目 ----------

  function listProjects() {
    return q('SELECT * FROM projects ORDER BY archived ASC, sort_order ASC, created_at ASC').all().map(projectJson);
  }

  function getProject(id) {
    const row = q('SELECT * FROM projects WHERE id = ?').get(id);
    if (!row) throw new HttpError(404, '项目不存在');
    return projectJson(row);
  }

  function createProject(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, '无效的项目数据');
    const name = str(input.name, '项目名称', { required: true, max: 80 }).trim();
    const c = color(input.color, '项目颜色', '#6366f1');
    const id = uid();
    const ts = now();
    const next = q('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM projects').get().n;
    q(
      'INSERT INTO projects (id, name, color, archived, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?)',
    ).run(id, name, c, input.sortOrder === undefined ? next : num(input.sortOrder, '排序值'), ts, ts);
    return getProject(id);
  }

  function updateProject(id, patch) {
    if (!patch || typeof patch !== 'object') throw new HttpError(400, '无效的项目数据');
    getProject(id);
    const sets = [];
    const params = [];
    if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
      sets.push('name = ?');
      params.push(str(patch.name, '项目名称', { required: true, max: 80 }).trim());
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'color')) {
      sets.push('color = ?');
      params.push(color(patch.color, '项目颜色', '#6366f1'));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'archived')) {
      if (typeof patch.archived !== 'boolean') throw new HttpError(400, '归档标记必须是布尔值');
      sets.push('archived = ?');
      params.push(bool(patch.archived));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'sortOrder')) {
      sets.push('sort_order = ?');
      params.push(num(patch.sortOrder, '排序值', -1e12, 1e12));
    }
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(now());
      q(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
    }
    return getProject(id);
  }

  function deleteProject(id) {
    getProject(id);
    q('DELETE FROM projects WHERE id = ?').run(id);
    return { ok: true };
  }

  // ---------- 标签 ----------

  function listTags() {
    return q('SELECT * FROM tags ORDER BY name COLLATE NOCASE ASC').all();
  }

  function getTag(id) {
    const row = q('SELECT * FROM tags WHERE id = ?').get(id);
    if (!row) throw new HttpError(404, '标签不存在');
    return row;
  }

  function createTag(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, '无效的标签数据');
    const name = str(input.name, '标签名称', { required: true, max: 40 }).trim().replace(/^#/, '');
    if (!name) throw new HttpError(400, '标签名称不能为空');
    const dup = q('SELECT id FROM tags WHERE name = ? COLLATE NOCASE').get(name);
    if (dup) throw new HttpError(409, '同名标签已存在');
    const id = uid();
    q('INSERT INTO tags (id, name, color) VALUES (?, ?, ?)').run(id, name, color(input.color, '标签颜色', '#64748b'));
    return getTag(id);
  }

  function updateTag(id, patch) {
    getTag(id);
    const sets = [];
    const params = [];
    if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
      const name = str(patch.name, '标签名称', { required: true, max: 40 }).trim().replace(/^#/, '');
      if (!name) throw new HttpError(400, '标签名称不能为空');
      const dup = q('SELECT id FROM tags WHERE name = ? COLLATE NOCASE AND id != ?').get(name, id);
      if (dup) throw new HttpError(409, '同名标签已存在');
      sets.push('name = ?');
      params.push(name);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'color')) {
      sets.push('color = ?');
      params.push(color(patch.color, '标签颜色', '#64748b'));
    }
    if (sets.length > 0) q(`UPDATE tags SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
    return getTag(id);
  }

  function deleteTag(id) {
    getTag(id);
    q('DELETE FROM tags WHERE id = ?').run(id);
    return { ok: true };
  }

  // ---------- 笔记 ----------

  function getNote(id) {
    const row = q('SELECT * FROM notes WHERE id = ?').get(id);
    if (!row) throw new HttpError(404, '笔记不存在');
    const tags = q('SELECT tag_id FROM note_tags WHERE note_id = ?')
      .all(id)
      .map((r) => r.tag_id);
    return noteJson(row, tags);
  }

  function listNotes() {
    const rows = q('SELECT * FROM notes ORDER BY updated_at DESC').all();
    const tags = tagMap('note_tags', 'note_id');
    return rows.map((row) => noteJson(row, tags.get(row.id) ?? []));
  }

  function createNote(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, '无效的笔记数据');
    const f = parseNoteFields(input, { creating: true });
    const tagIds = idList(input.tagIds, '标签') ?? [];
    const id = uid();
    const ts = now();
    tx(() => {
      requireProject(f.project_id);
      requireTags(tagIds);
      q(
        'INSERT INTO notes (id, title, content, pinned, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(id, f.title, f.content, f.pinned, f.project_id, ts, ts);
      setTags('note_tags', 'note_id', id, tagIds);
    });
    return getNote(id);
  }

  function updateNote(id, patch) {
    if (!patch || typeof patch !== 'object') throw new HttpError(400, '无效的笔记数据');
    const existing = q('SELECT id FROM notes WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '笔记不存在');
    const f = parseNoteFields(patch);
    const sets = [];
    const params = [];
    for (const [key, column] of Object.entries(NOTE_COLUMNS)) {
      if (Object.prototype.hasOwnProperty.call(f, column)) {
        sets.push(`${column} = ?`);
        params.push(f[column]);
      }
    }
    const tagIds = idList(patch.tagIds, '标签');
    const ts = now();
    tx(() => {
      if (Object.prototype.hasOwnProperty.call(f, 'project_id')) requireProject(f.project_id);
      requireTags(tagIds);
      if (sets.length > 0) {
        sets.push('updated_at = ?');
        params.push(ts);
        q(`UPDATE notes SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
      }
      if (tagIds) {
        setTags('note_tags', 'note_id', id, tagIds);
        q('UPDATE notes SET updated_at = ? WHERE id = ?').run(ts, id);
      }
    });
    return getNote(id);
  }

  function deleteNote(id, permanent = false) {
    const existing = q('SELECT id FROM notes WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '笔记不存在');
    if (permanent) q('DELETE FROM notes WHERE id = ?').run(id);
    else q('UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), id);
    return { ok: true };
  }

  function restoreNote(id) {
    const existing = q('SELECT id FROM notes WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, '笔记不存在');
    q('UPDATE notes SET deleted_at = NULL, updated_at = ? WHERE id = ?').run(now(), id);
    return getNote(id);
  }

  // ---------- 习惯 ----------

  function listHabits() {
    return q('SELECT * FROM habits ORDER BY archived ASC, sort_order ASC, created_at ASC').all().map(habitJson);
  }

  function listHabitLogs() {
    return q('SELECT habit_id AS habitId, date FROM habit_logs ORDER BY date ASC').all();
  }

  function getHabit(id) {
    const row = q('SELECT * FROM habits WHERE id = ?').get(id);
    if (!row) throw new HttpError(404, '习惯不存在');
    return habitJson(row);
  }

  function createHabit(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, '无效的习惯数据');
    const name = str(input.name, '习惯名称', { required: true, max: 60 }).trim();
    const icon = str(input.icon, '习惯图标', { max: 8 }) ?? '✨';
    const c = color(input.color, '习惯颜色', '#6366f1');
    const id = uid();
    const next = q('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM habits').get().n;
    q('INSERT INTO habits (id, name, icon, color, sort_order, archived, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)').run(
      id,
      name,
      icon,
      c,
      input.sortOrder === undefined ? next : num(input.sortOrder, '排序值'),
      now(),
    );
    return getHabit(id);
  }

  function updateHabit(id, patch) {
    if (!patch || typeof patch !== 'object') throw new HttpError(400, '无效的习惯数据');
    getHabit(id);
    const sets = [];
    const params = [];
    if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
      sets.push('name = ?');
      params.push(str(patch.name, '习惯名称', { required: true, max: 60 }).trim());
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'icon')) {
      sets.push('icon = ?');
      params.push(str(patch.icon, '习惯图标', { max: 8 }) ?? '✨');
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'color')) {
      sets.push('color = ?');
      params.push(color(patch.color, '习惯颜色', '#6366f1'));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'archived')) {
      if (typeof patch.archived !== 'boolean') throw new HttpError(400, '归档标记必须是布尔值');
      sets.push('archived = ?');
      params.push(bool(patch.archived));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'sortOrder')) {
      sets.push('sort_order = ?');
      params.push(num(patch.sortOrder, '排序值', -1e12, 1e12));
    }
    if (sets.length > 0) q(`UPDATE habits SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
    return getHabit(id);
  }

  function deleteHabit(id) {
    getHabit(id);
    q('DELETE FROM habits WHERE id = ?').run(id);
    return { ok: true };
  }

  function toggleHabit(id, date) {
    getHabit(id);
    const d = optDate(date, '日期');
    if (!d) throw new HttpError(400, '日期不能为空');
    const existing = q('SELECT 1 FROM habit_logs WHERE habit_id = ? AND date = ?').get(id, d);
    if (existing) {
      q('DELETE FROM habit_logs WHERE habit_id = ? AND date = ?').run(id, d);
      return { habitId: id, date: d, done: false };
    }
    q('INSERT INTO habit_logs (habit_id, date) VALUES (?, ?)').run(id, d);
    return { habitId: id, date: d, done: true };
  }

  // ---------- 每日记录 ----------

  function listDailyLogs() {
    return q('SELECT date, content, mood, energy, updated_at AS updatedAt FROM daily_logs ORDER BY date ASC').all();
  }

  function putDailyLog(date, patch) {
    const d = optDate(date, '日期');
    if (!d) throw new HttpError(400, '日期不能为空');
    if (!patch || typeof patch !== 'object') throw new HttpError(400, '无效的记录数据');
    const existing = q('SELECT * FROM daily_logs WHERE date = ?').get(d);
    const content = Object.prototype.hasOwnProperty.call(patch, 'content')
      ? (str(patch.content, '记录内容', { max: 500000 }) ?? '')
      : (existing?.content ?? '');
    const mood = Object.prototype.hasOwnProperty.call(patch, 'mood')
      ? optInt(patch.mood, '心情', 1, 5)
      : (existing?.mood ?? null);
    const energy = Object.prototype.hasOwnProperty.call(patch, 'energy')
      ? optInt(patch.energy, '精力', 1, 5)
      : (existing?.energy ?? null);
    const ts = now();
    q(
      `INSERT INTO daily_logs (date, content, mood, energy, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET content = excluded.content, mood = excluded.mood,
         energy = excluded.energy, updated_at = excluded.updated_at`,
    ).run(d, content, mood, energy, ts);
    return { date: d, content, mood, energy, updatedAt: ts };
  }

  // ---------- 今日焦点 ----------

  function listFocusItems() {
    return q('SELECT date, slot, task_id AS taskId FROM focus_items ORDER BY date ASC, slot ASC').all();
  }

  function putFocusItems(date, slots) {
    const d = optDate(date, '日期');
    if (!d) throw new HttpError(400, '日期不能为空');
    if (!Array.isArray(slots)) throw new HttpError(400, '焦点数据格式错误');
    const cleaned = slots.slice(0, 3).map((id) => (id ? String(id) : null));
    while (cleaned.length < 3) cleaned.push(null);
    tx(() => {
      q('DELETE FROM focus_items WHERE date = ?').run(d);
      const seen = new Set();
      for (let slot = 0; slot < 3; slot += 1) {
        const taskId = cleaned[slot];
        if (!taskId) continue;
        if (seen.has(taskId)) throw new HttpError(400, '同一任务不能重复设为焦点');
        seen.add(taskId);
        if (!q('SELECT 1 FROM tasks WHERE id = ? AND deleted_at IS NULL').get(taskId)) {
          throw new HttpError(400, '焦点的任务不存在或已删除');
        }
        q('INSERT INTO focus_items (date, slot, task_id) VALUES (?, ?, ?)').run(d, slot, taskId);
      }
    });
    return listFocusItems().filter((item) => item.date === d);
  }

  // ---------- 专注记录 ----------

  function listFocusSessions() {
    return q(
      `SELECT id, task_id AS taskId, started_at AS startedAt, ended_at AS endedAt, minutes, kind,
              completed FROM focus_sessions ORDER BY started_at ASC`,
    ).all().map((row) => ({ ...row, completed: !!row.completed }));
  }

  function createFocusSession(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, '无效的专注记录');
    const minutes = optInt(input.minutes, '专注时长', 1, 600);
    if (!minutes) throw new HttpError(400, '专注时长不能为空');
    const startedAt = str(input.startedAt, '开始时间', { required: true, max: 40 });
    const endedAt = str(input.endedAt, '结束时间', { required: true, max: 40 });
    if (Number.isNaN(Date.parse(startedAt)) || Number.isNaN(Date.parse(endedAt))) {
      throw new HttpError(400, '时间格式无效');
    }
    const taskId = str(input.taskId, '关联任务', { max: 100 }) || null;
    const kind = oneOf(input.kind, '类型', FOCUS_KINDS) ?? 'work';
    const id = uid();
    if (taskId && !q('SELECT 1 FROM tasks WHERE id = ?').get(taskId)) {
      throw new HttpError(400, '关联的任务不存在');
    }
    q(
      'INSERT INTO focus_sessions (id, task_id, started_at, ended_at, minutes, kind, completed) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, taskId, startedAt, endedAt, minutes, kind, bool(input.completed !== false));
    const row = q(
      `SELECT id, task_id AS taskId, started_at AS startedAt, ended_at AS endedAt, minutes, kind, completed
       FROM focus_sessions WHERE id = ?`,
    ).get(id);
    return { ...row, completed: !!row.completed };
  }

  function deleteFocusSession(id) {
    q('DELETE FROM focus_sessions WHERE id = ?').run(id);
    return { ok: true };
  }

  // ---------- 设置 ----------

  function getSettings() {
    /** @type {Record<string, any>} */
    const out = {};
    for (const row of q('SELECT key, value FROM settings').all()) {
      try {
        out[row.key] = JSON.parse(row.value);
      } catch {
        out[row.key] = row.value;
      }
    }
    return out;
  }

  function putSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HttpError(400, '无效的设置数据');
    const upsert = q(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    tx(() => {
      for (const [key, value] of Object.entries(patch)) {
        if (!/^[a-zA-Z][a-zA-Z0-9_]{0,60}$/.test(key)) throw new HttpError(400, `设置项名称无效：${key}`);
        upsert.run(key, JSON.stringify(value ?? null));
      }
    });
    return getSettings();
  }

  // ---------- 回收站 ----------

  function emptyTrash() {
    const info = tx(() => {
      const tasks = q('DELETE FROM tasks WHERE deleted_at IS NOT NULL').run();
      const notes = q('DELETE FROM notes WHERE deleted_at IS NOT NULL').run();
      return { tasks: Number(tasks.changes), notes: Number(notes.changes) };
    });
    return info;
  }

  // ---------- 汇总与备份 ----------

  function bootstrap() {
    return {
      projects: listProjects(),
      tags: listTags(),
      tasks: listTasks(),
      notes: listNotes(),
      habits: listHabits(),
      habitLogs: listHabitLogs(),
      dailyLogs: listDailyLogs(),
      focusItems: listFocusItems(),
      focusSessions: listFocusSessions(),
      settings: getSettings(),
      serverTime: now(),
    };
  }

  function exportAll() {
    return { version: 1, exportedAt: now(), data: bootstrap() };
  }

  function importAll(payload) {
    if (!payload || typeof payload !== 'object') throw new HttpError(400, '备份文件格式不正确');
    const data = payload.data ?? payload;
    if (!data || typeof data !== 'object') throw new HttpError(400, '备份文件缺少 data 字段');
    const arr = (name) => {
      const v = data[name];
      if (v === undefined || v === null) return [];
      if (!Array.isArray(v)) throw new HttpError(400, `备份中的 ${name} 不是数组`);
      return v;
    };
    const mustId = (item, name, index) => {
      if (!item || typeof item !== 'object') throw new HttpError(400, `${name}[${index}] 不是对象`);
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!id || id.length > 100) throw new HttpError(400, `${name}[${index}] 的 id 无效`);
      return id;
    };
    const nullableId = (v) => (typeof v === 'string' && v ? v : null);
    const isoOr = (v, fallback) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fallback);

    const projects = arr('projects');
    const tags = arr('tags');
    const tasks = arr('tasks');
    const notes = arr('notes');
    const habits = arr('habits');
    const habitLogs = arr('habitLogs');
    const dailyLogs = arr('dailyLogs');
    const focusItems = arr('focusItems');
    const focusSessions = arr('focusSessions');
    const settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
    const ts = now();

    let counts;
    try {
      counts = tx(() => {
      db.exec('PRAGMA defer_foreign_keys = ON');
      for (const table of [
        'focus_items',
        'focus_sessions',
        'task_tags',
        'note_tags',
        'tasks',
        'notes',
        'habit_logs',
        'habits',
        'daily_logs',
        'tags',
        'projects',
        'settings',
      ]) {
        q(`DELETE FROM ${table}`).run();
      }

      for (const [i, p] of projects.entries()) {
        const id = mustId(p, 'projects', i);
        q(
          'INSERT INTO projects (id, name, color, archived, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(
          id,
          str(p.name, '项目名称', { required: true, max: 80 }),
          color(p.color, '项目颜色', '#6366f1'),
          bool(p.archived),
          Number.isFinite(p.sortOrder) ? p.sortOrder : i,
          isoOr(p.createdAt, ts),
          isoOr(p.updatedAt, ts),
        );
      }
      for (const [i, t] of tags.entries()) {
        const id = mustId(t, 'tags', i);
        q('INSERT INTO tags (id, name, color) VALUES (?, ?, ?)').run(
          id,
          str(t.name, '标签名称', { required: true, max: 40 }),
          color(t.color, '标签颜色', '#64748b'),
        );
      }

      // 先插入父任务，再插入子任务
      const ordered = [...tasks].sort((a, b) => (a?.parentId ? 1 : 0) - (b?.parentId ? 1 : 0));
      for (const [i, t] of ordered.entries()) {
        const id = mustId(t, 'tasks', i);
        const status = STATUSES.includes(t.status) ? t.status : 'todo';
        q(
          `INSERT INTO tasks (id, title, notes, status, priority, due_date, scheduled_date, start_time,
             estimate_minutes, project_id, parent_id, recurrence, sort_order, completed_at, deleted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          str(t.title, '任务标题', { required: true, max: 500 }),
          str(t.notes, '任务备注', { max: 100000 }) ?? '',
          status,
          optInt(t.priority, '优先级', 0, 3) ?? 0,
          optDate(t.dueDate, '截止日期'),
          optDate(t.scheduledDate, '计划日期'),
          optTime(t.startTime, '开始时间'),
          optInt(t.estimateMinutes, '预计时长', 0, 1440),
          nullableId(t.projectId),
          nullableId(t.parentId),
          oneOf(t.recurrence, '重复规则', RECURRENCES),
          Number.isFinite(t.sortOrder) ? t.sortOrder : i,
          status === 'done' ? isoOr(t.completedAt, ts) : null,
          isoOr(t.deletedAt, null),
          isoOr(t.createdAt, ts),
          isoOr(t.updatedAt, ts),
        );
        for (const tagId of idList(t.tagIds, '任务标签') ?? []) {
          q('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)').run(id, tagId);
        }
      }

      for (const [i, n] of notes.entries()) {
        const id = mustId(n, 'notes', i);
        q(
          'INSERT INTO notes (id, title, content, pinned, project_id, deleted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(
          id,
          str(n.title, '笔记标题', { max: 500 }) ?? '',
          str(n.content, '笔记内容', { max: 5_000_000 }) ?? '',
          bool(n.pinned),
          nullableId(n.projectId),
          isoOr(n.deletedAt, null),
          isoOr(n.createdAt, ts),
          isoOr(n.updatedAt, ts),
        );
        for (const tagId of idList(n.tagIds, '笔记标签') ?? []) {
          q('INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)').run(id, tagId);
        }
      }

      for (const [i, h] of habits.entries()) {
        const id = mustId(h, 'habits', i);
        q(
          'INSERT INTO habits (id, name, icon, color, sort_order, archived, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(
          id,
          str(h.name, '习惯名称', { required: true, max: 60 }),
          str(h.icon, '习惯图标', { max: 8 }) ?? '✨',
          color(h.color, '习惯颜色', '#6366f1'),
          Number.isFinite(h.sortOrder) ? h.sortOrder : i,
          bool(h.archived),
          isoOr(h.createdAt, ts),
        );
      }
      for (const [i, l] of habitLogs.entries()) {
        if (!l || typeof l !== 'object') throw new HttpError(400, `habitLogs[${i}] 不是对象`);
        const d = optDate(l.date, '打卡日期');
        const habitId = nullableId(l.habitId);
        if (!d || !habitId) throw new HttpError(400, `habitLogs[${i}] 数据无效`);
        q('INSERT OR IGNORE INTO habit_logs (habit_id, date) VALUES (?, ?)').run(habitId, d);
      }
      for (const [i, l] of dailyLogs.entries()) {
        if (!l || typeof l !== 'object') throw new HttpError(400, `dailyLogs[${i}] 不是对象`);
        const d = optDate(l.date, '记录日期');
        if (!d) throw new HttpError(400, `dailyLogs[${i}] 日期无效`);
        q('INSERT INTO daily_logs (date, content, mood, energy, updated_at) VALUES (?, ?, ?, ?, ?)').run(
          d,
          str(l.content, '记录内容', { max: 500000 }) ?? '',
          optInt(l.mood, '心情', 1, 5),
          optInt(l.energy, '精力', 1, 5),
          isoOr(l.updatedAt, ts),
        );
      }
      for (const [i, f] of focusItems.entries()) {
        if (!f || typeof f !== 'object') throw new HttpError(400, `focusItems[${i}] 不是对象`);
        const d = optDate(f.date, '焦点日期');
        const slot = optInt(f.slot, '焦点位置', 0, 2);
        const taskId = nullableId(f.taskId);
        if (!d || slot === null || !taskId) throw new HttpError(400, `focusItems[${i}] 数据无效`);
        q('INSERT OR IGNORE INTO focus_items (date, slot, task_id) VALUES (?, ?, ?)').run(d, slot, taskId);
      }
      for (const [i, s] of focusSessions.entries()) {
        const id = mustId(s, 'focusSessions', i);
        q(
          'INSERT INTO focus_sessions (id, task_id, started_at, ended_at, minutes, kind, completed) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(
          id,
          nullableId(s.taskId),
          isoOr(s.startedAt, ts),
          isoOr(s.endedAt, ts),
          optInt(s.minutes, '专注时长', 1, 600) ?? 1,
          oneOf(s.kind, '类型', FOCUS_KINDS) ?? 'work',
          bool(s.completed),
        );
      }
      const upsertSetting = q(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      );
      for (const [key, value] of Object.entries(settings)) {
        if (/^[a-zA-Z][a-zA-Z0-9_]{0,60}$/.test(key)) upsertSetting.run(key, JSON.stringify(value ?? null));
      }
      q('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
        'seeded',
        '1',
      );
      return {
        projects: projects.length,
        tags: tags.length,
        tasks: tasks.length,
        notes: notes.length,
        habits: habits.length,
        focusSessions: focusSessions.length,
      };
      });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, `备份数据不完整或存在冲突：${err instanceof Error ? err.message : '未知错误'}`);
    }
    return counts;
  }

  // ---------- 元信息（供初始化种子使用） ----------

  function getMeta(key) {
    const row = q('SELECT value FROM meta WHERE key = ?').get(key);
    return row ? row.value : null;
  }

  function setMeta(key, value) {
    q('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  function checkpoint() {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      /* 内存库或只读库忽略 */
    }
  }

  return {
    bootstrap,
    getTask,
    listTasks,
    createTask,
    updateTask,
    deleteTask,
    restoreTask,
    bulkDeleteTasks,
    bulkRestoreTasks,
    duplicateTask,
    reorderTasks,
    bulkUpdateTasks,
    listProjects,
    getProject,
    createProject,
    updateProject,
    deleteProject,
    listTags,
    getTag,
    createTag,
    updateTag,
    deleteTag,
    listNotes,
    getNote,
    createNote,
    updateNote,
    deleteNote,
    restoreNote,
    listHabits,
    getHabit,
    createHabit,
    updateHabit,
    deleteHabit,
    toggleHabit,
    listHabitLogs,
    listDailyLogs,
    putDailyLog,
    listFocusItems,
    putFocusItems,
    listFocusSessions,
    createFocusSession,
    deleteFocusSession,
    getSettings,
    putSettings,
    emptyTrash,
    exportAll,
    importAll,
    getMeta,
    setMeta,
    checkpoint,
    /** 直接执行事务的内部入口（种子数据使用） */
    tx,
  };
}
