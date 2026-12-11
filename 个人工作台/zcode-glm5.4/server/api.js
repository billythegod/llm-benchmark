// 接口层：/api 的路由、字段校验与业务规则。
// 只处理"已解析好的请求"（方法、路径、查询串、JSON 请求体），返回 { status, body }，不碰 HTTP 细节。
import crypto from 'node:crypto';
import {
  COLLECTIONS, DB_VERSION, diffDays, isDateKey, isDbShape, isPlainObject, isValidClock,
  localDateKey, mergeSettings, weekdayOf,
} from './store.js';
import { buildSeed } from './seed.js';

export class ApiError extends Error {
  constructor(status, message, headers) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.headers = headers;
  }
}

const bad = (message) => new ApiError(400, message);
const uuid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

// 软删除的集合；其余集合的删除是硬删除
const SOFT_DELETE = new Set(['tasks', 'todos', 'notes']);
// 新建时排到最前的集合；其余有 order 的集合排到最后
const FRONT_FIRST = new Set(['tasks', 'notes']);
const ORDERED = new Set(['projects', 'tasks', 'routines', 'todos', 'notebooks', 'notes']);
// 这些集合任意一个非空，就算"库不为空"
const EMPTY_CHECK = ['tasks', 'notes', 'todos', 'projects', 'routines'];

const isDeleted = (item) => Boolean(item && item.deletedAt);
const requireObject = (body) => {
  if (!isPlainObject(body)) throw bad('请求体必须是 JSON 对象');
};

// ---------------------------------------------------------------- 字段校验
// 每个校验函数：合法时返回规范化后的值，不合法抛 400 + 中文信息

function text(label, { max, bytes, trim = true, nullable = false, required = false, tooLong } = {}) {
  return (value) => {
    if (value === null) {
      if (nullable) return null;
      if (required) throw bad(`${label}不能为空`);
      return '';
    }
    if (typeof value !== 'string') throw bad(`${label}必须是字符串`);
    const s = trim ? value.trim() : value;
    if (required && !s) throw bad(`${label}不能为空`);
    if (max !== undefined) {
      const size = bytes ? Buffer.byteLength(s, 'utf8') : s.length;
      if (size > max) throw bad(tooLong ?? `${label}不能超过 ${max} 个字符`);
    }
    return nullable && s === '' ? null : s;
  };
}

const bool = (label) => (value) => {
  if (typeof value !== 'boolean') throw bad(`${label}必须是布尔值`);
  return value;
};

const number = (label) => (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw bad(`${label}必须是数字`);
  return value;
};

const oneOf = (label, values) => (value) => {
  if (!values.includes(value)) throw bad(`${label}取值不合法`);
  return value;
};

const date = (label) => (value) => {
  if (value === null || value === '') return null;
  if (!isDateKey(value)) throw bad(`${label}必须是 YYYY-MM-DD 格式的合法日期`);
  return value;
};

const clock = (label) => (value) => {
  if (value === null || value === '') return null;
  if (!isValidClock(value)) throw bad(`${label}必须是 HH:mm 格式的时间`);
  return value;
};

// 指向其他条目的 id：字符串或 null
const ref = (label) => (value) => {
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw bad(`${label}必须是字符串`);
  return value;
};

const tags = () => (value) => {
  if (!Array.isArray(value)) throw bad('标签必须是字符串数组');
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw bad('标签必须是字符串数组');
    const tag = raw.trim().replace(/^#+/, '').trim();
    if (tag && !out.includes(tag)) out.push(tag);
  }
  if (out.length > 20) throw bad('标签最多 20 个');
  return out;
};

const subtasks = () => (value) => {
  if (!Array.isArray(value)) throw bad('子任务必须是数组');
  if (value.length > 200) throw bad('子任务最多 200 个');
  return value.map((raw) => {
    if (!isPlainObject(raw)) throw bad('子任务格式不正确');
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!title) throw bad('子任务标题不能为空');
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uuid(),
      title,
      done: raw.done === undefined ? false : bool('子任务完成状态')(raw.done),
    };
  });
};

const RULE_TYPES = ['daily', 'weekdays', 'weekly', 'interval'];

// 只校验与规则类型相关的字段，其余字段丢弃（比如"每天"不关心 interval）
const rule = () => (value) => {
  if (!isPlainObject(value)) throw bad('重复规则必须是对象');
  if (!RULE_TYPES.includes(value.type)) throw bad('重复规则的类型不合法');
  const out = { type: value.type };
  if (value.type === 'weekly') {
    if (!Array.isArray(value.days) || value.days.length === 0) throw bad('按周重复需要选择至少一个星期');
    const days = [];
    for (const d of value.days) {
      if (!Number.isInteger(d) || d < 1 || d > 7) throw bad('重复规则的星期取值不合法（1=周一 … 7=周日）');
      if (!days.includes(d)) days.push(d);
    }
    out.days = days.sort();
  }
  if (value.type === 'interval') {
    if (!Number.isInteger(value.interval) || value.interval < 1) throw bad('重复间隔必须是大于等于 1 的整数');
    out.interval = value.interval;
  }
  return out;
};

const isoDate = (label) => (value) => {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw bad(`${label}必须是合法的时间`);
  return new Date(value).toISOString();
};

// 每个集合：新建时的默认值、白名单字段校验器、整体检查
const SCHEMAS = {
  projects: {
    defaults: () => ({ name: '', color: 'indigo', emoji: null, desc: '', archived: false }),
    // 颜色是调色板键，空值回落到默认色
    check: (item) => {
      if (!item.name) throw bad('项目名称不能为空');
      if (!item.color) item.color = 'indigo';
    },
    fields: {
      name: text('项目名称', { max: 100, required: true }),
      color: text('颜色', { max: 50 }),
      emoji: text('图标', { max: 32, nullable: true }),
      desc: text('描述', { max: 2000, trim: false }),
      archived: bool('归档状态'),
      order: number('排序值'),
    },
  },
  tasks: {
    defaults: () => ({
      title: '', desc: '', projectId: null, tags: [], priority: 'none', status: 'todo',
      due: null, dueTime: null, subtasks: [], completedAt: null, deletedAt: null,
    }),
    check: (item) => { if (!item.title) throw bad('标题不能为空'); },
    fields: {
      title: text('标题', { max: 500, required: true }),
      desc: text('描述', { max: 200000, trim: false }),
      projectId: ref('所属项目'),
      tags: tags(),
      priority: oneOf('优先级', ['none', 'high', 'medium', 'low']),
      status: oneOf('状态', ['todo', 'doing', 'done']),
      due: date('截止日期'),
      dueTime: clock('截止时间'),
      subtasks: subtasks(),
      order: number('排序值'),
    },
  },
  routines: {
    defaults: () => ({
      title: '', rule: { type: 'daily' }, startDate: null, endDate: null, projectId: null, tags: [], archived: false,
    }),
    check: (item) => {
      if (!item.title) throw bad('标题不能为空');
      if (item.startDate && item.endDate && item.endDate < item.startDate) throw bad('结束日期不能早于开始日期');
    },
    fields: {
      title: text('标题', { required: true }),
      rule: rule(),
      startDate: date('开始日期'),
      endDate: date('结束日期'),
      projectId: ref('所属项目'),
      tags: tags(),
      archived: bool('归档状态'),
      order: number('排序值'),
    },
  },
  todos: {
    defaults: () => ({ title: '', date: null, done: false, routineId: null, taskId: null, doneAt: null, deletedAt: null }),
    check: (item) => { if (!item.title) throw bad('标题不能为空'); },
    fields: {
      title: text('标题', { required: true }),
      date: date('日期'),
      done: bool('完成状态'),
      routineId: ref('日常规则'),
      taskId: ref('关联任务'),
      order: number('排序值'),
    },
  },
  notebooks: {
    defaults: () => ({ name: '', emoji: null }),
    check: (item) => { if (!item.name) throw bad('名称不能为空'); },
    fields: {
      name: text('名称', { required: true }),
      emoji: text('图标', { max: 32, nullable: true }),
      order: number('排序值'),
    },
  },
  notes: {
    defaults: () => ({ title: '', body: '', notebookId: null, tags: [], pinned: false, deletedAt: null }),
    fields: {
      title: text('标题', { max: 200 }),
      body: text('笔记内容', { max: 5 * 1024 * 1024, bytes: true, trim: false, tooLong: '笔记内容不能超过 5MB' }),
      notebookId: ref('所属笔记本'),
      tags: tags(),
      pinned: bool('置顶状态'),
      order: number('排序值'),
    },
  },
  sessions: {
    defaults: () => ({ taskId: null, title: '', start: null, end: null, minutes: null, kind: 'focus' }),
    check: (item) => {
      if (!item.start || !item.end) throw bad('开始时间和结束时间不能为空');
      if (Date.parse(item.end) < Date.parse(item.start)) throw bad('结束时间不能早于开始时间');
      if (item.minutes !== null && item.minutes < 0) throw bad('时长不能是负数');
    },
    fields: {
      taskId: ref('关联任务'),
      title: text('标题', { max: 500 }),
      start: isoDate('开始时间'),
      end: isoDate('结束时间'),
      minutes: number('时长'),
      kind: oneOf('类型', ['focus', 'break']),
    },
  },
};

// 只取白名单里、且请求体确实带来的字段；未知字段直接忽略。全部校验通过后才返回，保证不会改一半
function pickFields(col, body) {
  const { fields } = SCHEMAS[col];
  const out = {};
  for (const key of Object.keys(fields)) {
    if (!Object.prototype.hasOwnProperty.call(body, key) || body[key] === undefined) continue;
    out[key] = fields[key](body[key]);
  }
  return out;
}

// 取正文第一条非空行并去掉常见 Markdown 标记，作为无标题笔记的标题
export function deriveTitle(markdown) {
  const first = String(markdown ?? '').split(/\r?\n/).map((line) => line.trim()).find(Boolean) || '';
  const plain = first
    .replace(/^(?:```+|~~~+)\S*\s*/, '') // 代码块围栏
    .replace(/^[>|\s]+/, '') // 引用、表格竖线
    .replace(/^#{1,6}\s*/, '') // 标题井号
    .replace(/^(?:[-*+]|\d+[.)])\s+/, '') // 列表符号
    .replace(/^\[(?: |x|X)\]\s*/, '') // 任务列表方框（在列表符号之后）
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // 图片
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // 链接
    .replace(/<[^>]+>/g, '') // HTML 标签
    .replace(/[*_~`|]/g, '') // 强调、行内代码
    .replace(/\s+#+\s*$/, '') // 结尾的闭合井号
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(plain || '无标题').slice(0, 200).join('');
}

const minutesBetween = (start, end) => Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 60000));

// ---------------------------------------------------------------- 设置校验

const THEMES = ['system', 'light', 'dark'];
const ACCENTS = ['indigo', 'green', 'orange', 'purple', 'rose', 'graphite'];
const CARRY_OVER = ['ask', 'auto', 'never'];
const intBetween = (label, min, max) => (value) => {
  if (!Number.isInteger(value) || value < min || value > max) throw bad(`${label}必须是 ${min}–${max} 的整数`);
  return value;
};
const mustBool = (label) => (value) => {
  if (typeof value !== 'boolean') throw bad(`${label}必须是布尔值`);
  return value;
};
const FOCUS_RULES = {
  work: intBetween('专注时长', 1, 120),
  shortBreak: intBetween('短休息时长', 1, 60),
  longBreak: intBetween('长休息时长', 1, 60),
  longBreakEvery: intBetween('长休息间隔', 1, 8),
  autoStartBreaks: mustBool('自动开始休息'),
  autoStartFocus: mustBool('自动开始专注'),
  sound: mustBool('提示音开关'),
};

// 固定名称的接口及其允许的方法；其余一级路径按集合名处理
const RESERVED = new Map([
  ['health', ['GET']],
  ['state', ['GET']],
  ['export', ['GET']],
  ['import', ['POST']],
  ['seed', ['POST']],
  ['settings', ['PATCH']],
]);

const ok = (data, cascade) => ({
  status: 200,
  body: cascade && Object.keys(cascade).length ? { ok: true, data, cascade } : { ok: true, data },
});

// order 越小越靠前；并列时按创建时间稳定排序
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0)
  || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))
  || String(a.id ?? '').localeCompare(String(b.id ?? ''));

// ---------------------------------------------------------------- createApi

export function createApi({ store }) {
  if (!store) throw new TypeError('createApi 需要传入 store');
  // 每次都经 store.data 取：导入会整体替换数据对象，不能在闭包里缓存引用
  const db = () => store.data;

  const findItem = (col, id) => db()[col].find((item) => item && item.id === id) || null;

  function pushEvent(kind, refId, title, at) {
    db().events.push({ id: uuid(), kind, refId, title: String(title ?? ''), at, createdAt: at, updatedAt: at });
  }

  function defaultOrder(col) {
    const orders = db()[col].map((item) => (
      item && typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : 0
    ));
    if (!orders.length) return 0;
    return FRONT_FIRST.has(col)
      ? orders.reduce((a, b) => Math.min(a, b), Infinity) - 1
      : orders.reduce((a, b) => Math.max(a, b), -Infinity) + 1;
  }

  const readList = (col) => (ORDERED.has(col) ? [...db()[col]].sort(byOrder) : db()[col]);

  // ---------------------------------------------------------------- 业务：完成与事件

  function onCreate(col, item, now) {
    if (col === 'tasks') {
      if (item.status === 'done') {
        item.completedAt = now;
        pushEvent('task', item.id, item.title, now);
      }
      for (const st of item.subtasks) if (st.done) pushEvent('subtask', item.id, st.title, now);
    } else if (col === 'todos') {
      if (item.done) {
        item.doneAt = now;
        pushEvent('todo', item.id, item.title, now);
      }
    } else if (col === 'notes') {
      if (!item.title) item.title = deriveTitle(item.body);
    } else if (col === 'sessions' && item.minutes === null) {
      item.minutes = minutesBetween(item.start, item.end);
    }
  }

  // fields 是已校验的改动；这里负责服务端维护的字段和完成事件
  function onUpdate(col, item, fields, now) {
    if (col === 'tasks') {
      const wasDone = item.status === 'done';
      const nextStatus = fields.status !== undefined ? fields.status : item.status;
      if (!wasDone && nextStatus === 'done') {
        fields.completedAt = now;
        pushEvent('task', item.id, fields.title !== undefined ? fields.title : item.title, now);
      } else if (wasDone && nextStatus !== 'done') {
        fields.completedAt = null;
      }
      if (fields.subtasks) {
        const before = new Map((Array.isArray(item.subtasks) ? item.subtasks : []).map((st) => [st.id, st]));
        for (const st of fields.subtasks) {
          if (st.done && before.get(st.id)?.done !== true) pushEvent('subtask', item.id, st.title, now);
        }
      }
    } else if (col === 'todos') {
      const wasDone = item.done === true;
      const nextDone = fields.done !== undefined ? fields.done : item.done;
      if (!wasDone && nextDone) {
        fields.doneAt = now;
        pushEvent('todo', item.id, fields.title !== undefined ? fields.title : item.title, now);
      } else if (wasDone && !nextDone) {
        fields.doneAt = null;
      }
    } else if (col === 'notes') {
      const nextTitle = fields.title !== undefined ? fields.title : item.title;
      if (!nextTitle) fields.title = deriveTitle(fields.body !== undefined ? fields.body : item.body);
    } else if (col === 'sessions' && fields.minutes === undefined
      && (fields.start !== undefined || fields.end !== undefined)) {
      fields.minutes = minutesBetween(
        fields.start !== undefined ? fields.start : item.start,
        fields.end !== undefined ? fields.end : item.end,
      );
    }
  }

  // 删除一个条目时连带修改其他条目；受影响的条目收进 cascade 返回给前端
  function cascadeFor(col, target, cascade, now) {
    const affect = (name, entry) => {
      entry.updatedAt = now;
      (cascade[name] ||= []).push(entry);
    };
    const data = db();
    if (col === 'projects') {
      for (const t of data.tasks) if (t && t.projectId === target.id) { t.projectId = null; affect('tasks', t); }
      for (const r of data.routines) if (r && r.projectId === target.id) { r.projectId = null; affect('routines', r); }
    } else if (col === 'routines') {
      // 只清掉今天及以后还没完成的；历史已完成记录和过去的未完成项都保留
      const today = localDateKey();
      for (const t of data.todos) {
        if (t && t.routineId === target.id && typeof t.date === 'string' && t.date >= today && t.done !== true) {
          t.deletedAt = now;
          affect('todos', t);
        }
      }
    } else if (col === 'tasks') {
      for (const t of data.todos) if (t && t.taskId === target.id) { t.taskId = null; affect('todos', t); }
    } else if (col === 'notebooks') {
      for (const n of data.notes) if (n && n.notebookId === target.id) { n.notebookId = null; affect('notes', n); }
    }
  }

  // ---------------------------------------------------------------- 业务：日常规则物化

  function routineHits(routine, dateKey) {
    const r = routine.rule && isPlainObject(routine.rule) ? routine.rule : {};
    if (r.type === 'daily') return true;
    if (r.type === 'weekdays') return weekdayOf(dateKey) <= 5;
    if (r.type === 'weekly') return Array.isArray(r.days) && r.days.includes(weekdayOf(dateKey));
    if (r.type === 'interval') {
      const created = Date.parse(routine.createdAt);
      const base = routine.startDate || (Number.isNaN(created) ? null : localDateKey(new Date(created)));
      return Boolean(base) && Number.isInteger(r.interval) && r.interval >= 1 && diffDays(base, dateKey) % r.interval === 0;
    }
    return false;
  }

  // 为某一天生成日常规则的待办。幂等：已有同 (routineId, date) 的待办（含回收站里的）就不再生成
  function ensureRoutines(dateKey) {
    const data = db();
    const existing = new Set(
      data.todos.filter((t) => t && t.date === dateKey && t.routineId).map((t) => t.routineId),
    );
    let nextOrder = defaultOrder('todos');
    let created = 0;
    const now = nowIso();
    for (const routine of data.routines) {
      if (!routine || routine.archived === true) continue;
      if (routine.startDate && dateKey < routine.startDate) continue;
      if (routine.endDate && dateKey > routine.endDate) continue;
      const createdTime = Date.parse(routine.createdAt);
      if (!Number.isNaN(createdTime) && dateKey < localDateKey(new Date(createdTime))) continue;
      if (existing.has(routine.id) || !routineHits(routine, dateKey)) continue;
      data.todos.push({
        id: uuid(),
        title: routine.title,
        date: dateKey,
        done: false,
        routineId: routine.id,
        taskId: null,
        order: nextOrder,
        createdAt: now,
        updatedAt: now,
        doneAt: null,
        deletedAt: null,
      });
      nextOrder += 1;
      existing.add(routine.id);
      created += 1;
    }
    if (created) store.touch(); // 只有真的生成了条目才安排落盘
    return created;
  }

  function getState() {
    const today = localDateKey();
    ensureRoutines(today);
    const data = db();
    return {
      meta: data.meta,
      settings: data.settings,
      projects: readList('projects'),
      tasks: readList('tasks'),
      routines: readList('routines'),
      todos: readList('todos'),
      notebooks: readList('notebooks'),
      notes: readList('notes'),
      sessions: readList('sessions'),
      events: readList('events'),
      today,
    };
  }

  // ---------------------------------------------------------------- 各接口

  function createItem(col, body) {
    requireObject(body);
    const now = nowIso();
    const item = { id: uuid(), ...SCHEMAS[col].defaults(), createdAt: now, updatedAt: now };
    const fields = pickFields(col, body);
    Object.assign(item, fields);
    if (col === 'todos' && item.date === null) item.date = localDateKey();
    SCHEMAS[col].check?.(item);
    onCreate(col, item, now);
    if (fields.order === undefined) item.order = defaultOrder(col);
    db()[col].push(item);
    store.touch();
    return ok(item);
  }

  function updateItem(col, id, body) {
    requireObject(body);
    const item = findItem(col, id);
    if (!item) throw new ApiError(404, '条目不存在');
    const now = nowIso();
    const fields = pickFields(col, body);
    SCHEMAS[col].check?.({ ...item, ...fields });
    onUpdate(col, item, fields, now);
    Object.assign(item, fields, { updatedAt: now });
    store.touch();
    return ok(item);
  }

  function deleteItem(col, id, purge) {
    const item = findItem(col, id);
    if (!item) throw new ApiError(404, '条目不存在');
    const now = nowIso();
    const cascade = {};
    const soft = !purge && SOFT_DELETE.has(col);
    if (soft) {
      item.deletedAt = now;
      item.updatedAt = now;
    } else {
      db()[col] = db()[col].filter((x) => x !== item);
    }
    cascadeFor(col, item, cascade, now);
    store.touch();
    return ok(soft ? item : null, cascade);
  }

  function restoreItem(col, id) {
    const item = findItem(col, id);
    if (!item) throw new ApiError(404, '条目不存在');
    item.deletedAt = null;
    item.updatedAt = nowIso();
    store.touch();
    return ok(item);
  }

  function reorder(col, body) {
    if (!ORDERED.has(col)) throw bad('该集合不支持排序');
    requireObject(body);
    const { ids } = body;
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw bad('ids 必须是字符串数组');
    const now = nowIso();
    const byId = new Map(db()[col].map((item) => [item && item.id, item]));
    const changed = [];
    ids.forEach((id, index) => {
      const item = byId.get(id);
      if (!item) return; // 已被删除的 id 直接跳过
      if (!changed.includes(item)) changed.push(item);
      item.order = index;
      item.updatedAt = now;
    });
    if (changed.length) store.touch();
    return ok(changed);
  }

  function patchSettings(body) {
    requireObject(body);
    const current = db().settings;
    const next = { ...current, focus: { ...current.focus }, todo: { ...current.todo } };
    // 先全部校验、再一次性写入：任何一项不合法都不能留下改了一半的设置
    if (body.theme !== undefined) {
      if (!THEMES.includes(body.theme)) throw bad('主题取值不合法');
      next.theme = body.theme;
    }
    if (body.accent !== undefined) {
      if (!ACCENTS.includes(body.accent)) throw bad('主题色取值不合法');
      next.accent = body.accent;
    }
    if (body.weekStart !== undefined) {
      if (body.weekStart !== 0 && body.weekStart !== 1) throw bad('一周开始日期只能是 0（周日）或 1（周一）');
      next.weekStart = body.weekStart;
    }
    if (body.onboarded !== undefined) next.onboarded = mustBool('引导完成状态')(body.onboarded);
    if (body.focus !== undefined) {
      if (!isPlainObject(body.focus)) throw bad('专注设置必须是对象');
      for (const [key, validate] of Object.entries(FOCUS_RULES)) {
        if (body.focus[key] !== undefined) next.focus[key] = validate(body.focus[key]);
      }
    }
    if (body.todo !== undefined) {
      if (!isPlainObject(body.todo)) throw bad('待办设置必须是对象');
      if (body.todo.carryOver !== undefined) {
        if (!CARRY_OVER.includes(body.todo.carryOver)) throw bad('待办顺延方式取值不合法');
        next.todo.carryOver = body.todo.carryOver;
      }
    }
    db().settings = next;
    store.touch();
    return ok(next);
  }

  async function importData(body) {
    if (!isDbShape(body, { strict: true })) {
      throw bad('导入数据结构不正确：需要包含 meta，且 projects、tasks、todos、notes 必须是数组');
    }
    // 先备份当前库，再整体替换；替换前的任何失败都不会动到现有数据
    await store.backup('import');
    if (!(await store.replaceAll(body))) throw new ApiError(500, '数据已替换，但写入磁盘失败');
    return ok(getState());
  }

  async function seedData() {
    if (EMPTY_CHECK.some((col) => db()[col].length > 0)) throw new ApiError(409, '库不是空的，不能载入示例数据');
    const seed = buildSeed(new Date());
    seed.settings = db().settings; // 用户已经改过的设置保留
    if (!(await store.replaceAll(seed))) throw new ApiError(500, '示例数据已载入内存，但写入磁盘失败');
    return ok(getState());
  }

  function listItems(col, query) {
    if (col === 'todos' && query.has('date')) {
      const date = query.get('date');
      if (!isDateKey(date)) throw bad('date 必须是 YYYY-MM-DD 格式的合法日期');
      ensureRoutines(date);
      return ok(readList('todos').filter((t) => t.date === date && !isDeleted(t)));
    }
    return ok(readList(col));
  }

  const purgeOn = (query) => {
    const value = query.get('purge');
    return value === '1' || value === 'true';
  };

  async function dispatch({ method, pathname, query, body }) {
    const seg = pathname.split('/').filter(Boolean).slice(1); // 去掉开头的 api
    const col = COLLECTIONS.includes(seg[0]) ? seg[0] : null;
    let route = null;
    if (seg.length === 1 && RESERVED.has(seg[0])) {
      route = { kind: seg[0], methods: RESERVED.get(seg[0]) };
    } else if (seg.length === 1 && col) {
      route = { kind: 'list', col, methods: ['GET', 'POST'] };
    } else if (col && seg.length === 2 && seg[1] === 'reorder') {
      route = { kind: 'reorder', col, methods: ['POST'] };
    } else if (col && seg.length === 2) {
      route = { kind: 'item', col, id: seg[1], methods: ['PATCH', 'DELETE'] };
    } else if (col && seg.length === 3 && seg[2] === 'restore') {
      route = { kind: 'restore', col, id: seg[1], methods: ['POST'] };
    }
    if (!route) throw new ApiError(404, '接口不存在');
    if (!route.methods.includes(method)) {
      throw new ApiError(405, `该接口不支持 ${method} 方法`, { Allow: route.methods.join(', ') });
    }
    if (col === 'events' && method !== 'GET') throw new ApiError(405, '完成记录为只读集合', { Allow: 'GET' });

    switch (route.kind) {
      case 'health': {
        const now = nowIso();
        return ok({ name: 'anto', version: DB_VERSION, now, today: localDateKey() });
      }
      case 'state': return ok(getState());
      case 'export':
        return {
          status: 200,
          text: JSON.stringify(db(), null, 2),
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="anto-export-${localDateKey()}.json"`,
          },
        };
      case 'import': return importData(body);
      case 'seed': return seedData();
      case 'settings': return patchSettings(body);
      case 'list': return method === 'GET' ? listItems(col, query) : createItem(col, body);
      case 'reorder': return reorder(col, body);
      case 'item': return method === 'PATCH' ? updateItem(col, route.id, body) : deleteItem(col, route.id, purgeOn(query));
      case 'restore': return restoreItem(col, route.id);
      default: throw new ApiError(404, '接口不存在');
    }
  }

  return {
    // 把已知错误转成应答；其余异常继续抛给 HTTP 层按 500 处理
    async handle(request) {
      try {
        return await dispatch(request);
      } catch (err) {
        if (err instanceof ApiError) return { status: err.status, body: { ok: false, error: err.message }, headers: err.headers };
        throw err;
      }
    },
  };
}
