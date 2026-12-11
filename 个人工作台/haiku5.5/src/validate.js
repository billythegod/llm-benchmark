import { HttpError } from './http.js';

export const TASK_STATUSES = ['todo', 'doing', 'done'];
export const TASK_PRIORITIES = ['high', 'medium', 'low', 'none'];

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function invalid(message) {
  return new HttpError(400, message, 'validation_error');
}

export function requireObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid('请求内容必须是 JSON 对象。');
  }
  return value;
}

export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function dateField(value, label, { nullable = false } = {}) {
  if (nullable && (value === null || value === undefined || value === '')) return null;
  if (!isValidDate(value)) throw invalid(`${label}需要是有效日期，格式为 YYYY-MM-DD。`);
  return value;
}

function textField(value, label, { max, required = false, trim = true }) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw invalid(`${label}必须是文本。`);
  let out = value.replace(/\r\n?/g, '\n');
  if (trim) out = out.trim();
  if (required && out.trim() === '') throw invalid(`${label}不能为空。`);
  if (out.length > max) throw invalid(`${label}不能超过 ${max} 个字符。`);
  return out;
}

function choiceField(value, label, allowed) {
  if (!allowed.includes(value)) throw invalid(`${label}的取值无效。`);
  return value;
}

function booleanField(value, label) {
  if (typeof value !== 'boolean') throw invalid(`${label}必须是 true 或 false。`);
  return value;
}

/** Trims tags, drops empty ones, removes leading # and duplicates (case-insensitive). */
function tagsField(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid('标签必须是列表。');
  const seen = new Set();
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw invalid('标签必须是文本。');
    const tag = raw.trim().replace(/^#+/, '').trim();
    if (!tag) continue;
    if (tag.length > 24) throw invalid('单个标签不能超过 24 个字符。');
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  if (out.length > 20) throw invalid('每条内容最多 20 个标签。');
  return out;
}

export function idField(value, label = 'ID') {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) throw invalid(`${label}格式不正确。`);
  return value;
}

export function idListField(value, label) {
  if (!Array.isArray(value)) throw invalid(`${label}必须是列表。`);
  if (value.length > 5000) throw invalid(`${label}数量过多。`);
  const ids = value.map((id) => idField(id, label));
  if (new Set(ids).size !== ids.length) throw invalid(`${label}中存在重复项。`);
  return ids;
}

function timestampField(value, fallback = new Date().toISOString()) {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return fallback;
}

/**
 * Field reader for create (partial = false: missing fields take defaults)
 * and patch (partial = true: only fields present in the body are validated).
 */
function fieldReader(body, partial) {
  return {
    has: (key) => !partial || Object.prototype.hasOwnProperty.call(body, key),
    get: (key, fallback) => (partial ? body[key] : (body[key] ?? fallback)),
  };
}

export function normalizeTaskInput(body, { partial = false } = {}) {
  requireObject(body);
  const f = fieldReader(body, partial);
  const out = {};
  if (f.has('title')) out.title = textField(f.get('title', ''), '标题', { max: 200, required: true });
  if (f.has('description')) out.description = textField(f.get('description', ''), '描述', { max: 20000, trim: false });
  if (f.has('status')) out.status = choiceField(f.get('status', 'todo'), '状态', TASK_STATUSES);
  if (f.has('priority')) out.priority = choiceField(f.get('priority', 'none'), '优先级', TASK_PRIORITIES);
  if (f.has('project')) out.project = textField(f.get('project', ''), '项目', { max: 40 });
  if (f.has('tags')) out.tags = tagsField(f.get('tags', []));
  if (f.has('dueDate')) out.dueDate = dateField(f.get('dueDate', null), '截止日期', { nullable: true });
  return out;
}

export function normalizeItemInput(body, { partial = false } = {}) {
  requireObject(body);
  const f = fieldReader(body, partial);
  const out = {};
  if (f.has('text')) out.text = textField(f.get('text', ''), '检查项内容', { max: 300, required: true });
  if (f.has('done')) out.done = booleanField(f.get('done', false), '完成状态');
  return out;
}

export function normalizeTodoInput(body, { partial = false } = {}) {
  requireObject(body);
  const f = fieldReader(body, partial);
  const out = {};
  if (f.has('text')) out.text = textField(f.get('text', ''), '待办内容', { max: 300, required: true });
  if (f.has('date')) out.date = dateField(f.get('date'), '日期');
  if (f.has('done')) out.done = booleanField(f.get('done', false), '完成状态');
  return out;
}

export function normalizeNoteInput(body, { partial = false } = {}) {
  requireObject(body);
  const f = fieldReader(body, partial);
  const out = {};
  if (f.has('title')) out.title = textField(f.get('title', ''), '标题', { max: 200 });
  if (f.has('body')) out.body = textField(f.get('body', ''), '正文', { max: 1_000_000, trim: false });
  if (f.has('project')) out.project = textField(f.get('project', ''), '项目', { max: 40 });
  if (f.has('tags')) out.tags = tagsField(f.get('tags', []));
  if (f.has('pinned')) out.pinned = booleanField(f.get('pinned', false), '置顶状态');
  return out;
}

/** Validates a full backup file (the format produced by GET /api/export). */
export function normalizeImport(payload) {
  requireObject(payload);
  if (payload.format !== 1) throw invalid('备份文件格式不正确（需要 format 为 1）。');
  for (const key of ['tasks', 'todos', 'notes']) {
    if (!Array.isArray(payload[key])) throw invalid(`备份文件缺少 ${key} 列表。`);
  }

  const seen = { tasks: new Set(), items: new Set(), todos: new Set(), notes: new Set() };
  const claim = (bucket, raw, label) => {
    const id = idField(requireObject(raw).id, `${label} ID`);
    if (seen[bucket].has(id)) throw invalid(`备份中存在重复的${label} ID。`);
    seen[bucket].add(id);
    return id;
  };

  const tasks = payload.tasks.map((raw, index) => {
    const id = claim('tasks', raw, '任务');
    const fields = normalizeTaskInput(raw);
    const createdAt = timestampField(raw.createdAt);
    const updatedAt = timestampField(raw.updatedAt, createdAt);
    const items = Array.isArray(raw.items) ? raw.items : [];
    return {
      id,
      ...fields,
      position: Number.isInteger(raw.position) ? raw.position : index,
      createdAt,
      updatedAt,
      completedAt: fields.status === 'done' ? timestampField(raw.completedAt, updatedAt) : null,
      items: items.map((item, itemIndex) => {
        const itemId = claim('items', item, '检查项');
        return {
          id: itemId,
          ...normalizeItemInput(item),
          position: Number.isInteger(item.position) ? item.position : itemIndex,
          createdAt: timestampField(item.createdAt),
          updatedAt: timestampField(item.updatedAt, timestampField(item.createdAt)),
        };
      }),
    };
  });

  const todos = payload.todos.map((raw, index) => {
    const id = claim('todos', raw, '待办');
    const fields = normalizeTodoInput(raw);
    const createdAt = timestampField(raw.createdAt);
    const updatedAt = timestampField(raw.updatedAt, createdAt);
    return {
      id,
      text: fields.text,
      date: fields.date,
      done: fields.done,
      position: Number.isInteger(raw.position) ? raw.position : index,
      createdAt,
      updatedAt,
      completedAt: fields.done ? timestampField(raw.completedAt, updatedAt) : null,
    };
  });

  const notes = payload.notes.map((raw) => {
    const id = claim('notes', raw, '笔记');
    const fields = normalizeNoteInput(raw);
    const createdAt = timestampField(raw.createdAt);
    const updatedAt = timestampField(raw.updatedAt, createdAt);
    return {
      id,
      title: fields.title ?? '',
      body: fields.body ?? '',
      project: fields.project ?? '',
      tags: fields.tags ?? [],
      pinned: fields.pinned ?? false,
      createdAt,
      updatedAt,
    };
  });

  return { tasks, todos, notes };
}
