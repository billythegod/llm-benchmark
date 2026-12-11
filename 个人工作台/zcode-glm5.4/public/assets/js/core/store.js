// 全局状态。启动时从服务端拉取全量数据；之后的每次修改都是：
//   先在本地乐观更新 → 等服务端返回 → 用返回值校正，失败则回滚并弹出提示。
// 视图通过 subscribe() 订阅自己关心的集合，集合引用变了才重新渲染。
import { api } from './api.js';
import { addDays, diffDays, toKey } from './dates.js';
import { uid } from './util.js';

export const COLS = ['projects', 'tasks', 'routines', 'todos', 'notebooks', 'notes', 'sessions', 'events'];
const SOFT_DELETE = new Set(['tasks', 'todos', 'notes']);
const NEW_FIRST = new Set(['tasks', 'notes']);

export const DEFAULT_SETTINGS = {
  theme: 'system',
  accent: 'indigo',
  weekStart: 1,
  focus: { work: 25, shortBreak: 5, longBreak: 15, longBreakEvery: 4, autoStartBreaks: false, autoStartFocus: false, sound: true },
  todo: { carryOver: 'ask' },
  onboarded: false,
};

const emptyData = () => ({
  projects: [], tasks: [], routines: [], todos: [], notebooks: [], notes: [], sessions: [], events: [],
});

let state = {
  loaded: false,
  today: '',
  meta: {},
  settings: mergeSettings({}),
  ...emptyData(),
};

const subs = new Set();
// 进行中的修改：`${集合}/${id}` → { base: 最近一次服务端确认的条目, queue: [待确认的补丁] }
const tracked = new Map();
let reporter = (error) => console.error(error);

const isoNow = () => new Date().toISOString();

export function mergeSettings(saved) {
  const source = saved && typeof saved === 'object' ? saved : {};
  return {
    ...DEFAULT_SETTINGS,
    ...source,
    focus: { ...DEFAULT_SETTINGS.focus, ...(source.focus || {}) },
    todo: { ...DEFAULT_SETTINGS.todo, ...(source.todo || {}) },
  };
}

/** 设置错误提示函数（app 启动时接到 toast 上） */
export function setReporter(fn) {
  reporter = fn;
}

export function getState() {
  return state;
}

export function setState(patch) {
  state = { ...state, ...patch };
  for (const sub of [...subs]) sub.check();
}

/**
 * 订阅状态。selector 返回状态里的引用（数组 / 对象），引用变了才会触发 listener。
 * 需要同时盯多个集合时传数组：subscribe([s => s.tasks, s => s.projects], (tasks, projects) => {})
 */
export function subscribe(selector, listener) {
  const selectors = Array.isArray(selector) ? selector : [selector];
  const read = (source) => selectors.map((fn) => fn(source));
  const same = (a, b) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const sub = {
    value: read(state),
    check() {
      const next = read(state);
      if (same(next, sub.value)) return;
      sub.value = next;
      listener(next.length === 1 ? next[0] : next, state);
    },
  };
  subs.add(sub);
  return () => subs.delete(sub);
}

function find(col, id) {
  return state[col]?.find((item) => item.id === id) ?? null;
}

function paint(col, id, item) {
  setState({ [col]: state[col].map((other) => (other.id === id ? item : other)) });
}

function mergePatches(base, queue) {
  let out = base;
  for (const entry of queue) out = { ...out, ...entry.patch };
  return out;
}

/** 级联更新：服务端连带改动的条目，按 id 覆盖本地 */
function applyCascade(cascade) {
  if (!cascade) return;
  for (const [col, items] of Object.entries(cascade)) {
    if (!Array.isArray(items) || !state[col]) continue;
    setState({ [col]: state[col].map((item) => items.find((changed) => changed.id === item.id) ?? item) });
  }
}

function report(error, silent) {
  if (!silent) reporter(error);
}

const EMPTY_ITEM = {
  projects: { name: '', color: 'blue', emoji: '', desc: '', archived: false },
  tasks: { title: '', desc: '', projectId: null, tags: [], priority: 'none', status: 'todo', due: null, dueTime: null, subtasks: [] },
  routines: { title: '', rule: { type: 'daily' }, startDate: null, endDate: null, projectId: null, tags: [], archived: false },
  todos: { title: '', done: false, routineId: null, taskId: null },
  notebooks: { name: '', emoji: '' },
  notes: { title: '', body: '', notebookId: null, tags: [], pinned: false },
  sessions: {},
  events: {},
};

/** 新建条目：返回 Promise<服务端条目>。本地会先放一个临时条目顶上 */
export async function add(col, data, { silent = false } = {}) {
  const temp = {
    ...EMPTY_ITEM[col],
    ...data,
    id: uid(),
    createdAt: isoNow(),
    updatedAt: isoNow(),
    _pending: true,
  };
  const ready = api
    .call('POST', `/api/${col}`, data)
    .then((envelope) => {
      const item = envelope.data;
      setState({ [col]: state[col].map((other) => (other.id === temp.id ? item : other)) });
      applyCascade(envelope.cascade);
      return item;
    })
    .catch((error) => {
      setState({ [col]: state[col].filter((other) => other.id !== temp.id) });
      report(error, silent);
      throw error;
    });
  temp._ready = ready;
  setState({ [col]: NEW_FIRST.has(col) ? [temp, ...state[col]] : [...state[col], temp] });
  return ready;
}

/** 部分更新：本地立即生效，服务端确认后校正；连续修改会排队，不会互相覆盖 */
export async function update(col, id, patch, { silent = false } = {}) {
  const key = `${col}/${id}`;
  let track = tracked.get(key);
  if (!track) {
    let current = find(col, id);
    if (current?._ready) {
      await current._ready.catch(() => {});
      current = find(col, id);
    }
    if (!current) throw new ApiNotFound(col, id);
    track = { base: current, queue: [] };
    tracked.set(key, track);
  }
  const entry = { patch };
  track.queue.push(entry);
  paint(col, id, mergePatches(track.base, track.queue));
  try {
    const envelope = await api.call('PATCH', `/api/${col}/${encodeURIComponent(id)}`, patch);
    track.queue = track.queue.filter((other) => other !== entry);
    track.base = envelope.data;
    applyCascade(envelope.cascade);
    paint(col, id, mergePatches(track.base, track.queue));
    return track.base;
  } catch (error) {
    track.queue = track.queue.filter((other) => other !== entry);
    paint(col, id, mergePatches(track.base, track.queue));
    report(error, silent);
    throw error;
  } finally {
    if (track.queue.length === 0) tracked.delete(key);
  }
}

class ApiNotFound extends Error {
  constructor(col, id) {
    super(`条目不存在：${col}/${id}`);
    this.name = 'ApiNotFound';
  }
}

/** 删除：任务 / 待办 / 笔记进回收站（软删除），其它集合直接删除；purge 表示彻底删除 */
export async function remove(col, id, { purge = false, silent = false } = {}) {
  const current = find(col, id);
  if (!current) return null;
  const previous = state[col];
  if (SOFT_DELETE.has(col) && !purge) {
    const snapshot = current;
    setState({
      [col]: previous.map((item) => (item.id === id ? { ...item, deletedAt: isoNow() } : item)),
    });
    try {
      const item = await api.remove(col, id);
      setState({ [col]: state[col].map((other) => (other.id === id ? item : other)) });
      return item;
    } catch (error) {
      setState({ [col]: state[col].map((item) => (item.id === id ? snapshot : item)) });
      report(error, silent);
      throw error;
    }
  }
  tracked.delete(`${col}/${id}`);
  setState({ [col]: previous.filter((item) => item.id !== id) });
  try {
    const envelope = await api.call('DELETE', `/api/${col}/${encodeURIComponent(id)}${purge ? '?purge=1' : ''}`);
    applyCascade(envelope.cascade);
    return null;
  } catch (error) {
    // 级联规则在服务端，失败时直接重新同步最稳妥
    try {
      await refresh();
    } catch {
      setState({ [col]: previous });
    }
    report(error, silent);
    throw error;
  }
}

/** 从回收站恢复 */
export async function restore(col, id, { silent = false } = {}) {
  const current = find(col, id);
  if (!current) return null;
  const snapshot = current;
  setState({ [col]: state[col].map((item) => (item.id === id ? { ...item, deletedAt: null } : item)) });
  try {
    const item = await api.restore(col, id);
    setState({ [col]: state[col].map((other) => (other.id === id ? item : other)) });
    return item;
  } catch (error) {
    setState({ [col]: state[col].map((item) => (item.id === id ? snapshot : item)) });
    report(error, silent);
    throw error;
  }
}

/** 手动排序：ids 的顺序就是新的 order */
export async function reorder(col, ids, { silent = false } = {}) {
  const positions = new Map(ids.map((id, index) => [id, index]));
  const previous = state[col];
  setState({
    [col]: previous.map((item) => (positions.has(item.id) ? { ...item, order: positions.get(item.id) } : item)),
  });
  try {
    const items = await api.reorder(col, ids);
    const changed = new Map(items.map((item) => [item.id, item]));
    setState({ [col]: state[col].map((item) => changed.get(item.id) ?? item) });
    return items;
  } catch (error) {
    setState({ [col]: previous });
    report(error, silent);
    throw error;
  }
}

/** 更新设置（focus / todo 会做一层深合并） */
export async function saveSettings(patch, { silent = false } = {}) {
  const previous = state.settings;
  setState({ settings: mergeSettings({ ...previous, ...patch, focus: { ...previous.focus, ...patch.focus }, todo: { ...previous.todo, ...patch.todo } }) });
  try {
    const settings = await api.saveSettings(patch);
    setState({ settings: mergeSettings(settings) });
    return state.settings;
  } catch (error) {
    setState({ settings: previous });
    report(error, silent);
    throw error;
  }
}

function absorb(data) {
  setState({
    meta: data.meta ?? {},
    settings: mergeSettings(data.settings),
    today: data.today ?? state.today,
    projects: data.projects ?? [],
    tasks: data.tasks ?? [],
    routines: data.routines ?? [],
    todos: data.todos ?? [],
    notebooks: data.notebooks ?? [],
    notes: data.notes ?? [],
    sessions: data.sessions ?? [],
    events: data.events ?? [],
  });
}

/** 首次加载 */
export async function init() {
  absorb(await api.state());
  setState({ loaded: true });
  return state;
}

/** 重新拉取全量数据（跨窗口同步、跨天刷新用） */
export async function refresh() {
  const data = await api.state();
  absorb(data);
  return data;
}

/** 只在服务端数据确实变过（别的窗口改过、或者跨天了）时才替换本地状态 */
export async function refreshIfStale() {
  const data = await api.state();
  if (data.meta?.updatedAt !== state.meta?.updatedAt || data.today !== state.today) absorb(data);
  return state;
}

/** 让服务端为某一天物化重复待办，并把该日的待办同步到本地 */
export async function ensureTodos(dateKey) {
  const items = await api.list('todos', { date: dateKey });
  setState({
    todos: [...state.todos.filter((item) => item.date !== dateKey || item.deletedAt), ...items],
  });
  return items;
}

/** 载入示例数据（仅空库可用），成功后替换整个状态 */
export async function loadSeed() {
  absorb(await api.seed());
  return state;
}

/* ---------- 常用筛选 ---------- */
const alive = (item) => !item.deletedAt;

export const sel = {
  alive,
  openTasks: (s) => s.tasks.filter((t) => !t.deletedAt && t.status !== 'done'),
  doneTasks: (s) => s.tasks.filter((t) => !t.deletedAt && t.status === 'done'),
  trashed: (s, col) => s[col].filter((item) => item.deletedAt),
  activeProjects: (s) => s.projects.filter((p) => !p.archived),
  archivedProjects: (s) => s.projects.filter((p) => p.archived),
  project: (s, id) => s.projects.find((p) => p.id === id) ?? null,
  todosOn: (s, dateKey) => s.todos.filter((t) => t.date === dateKey && !t.deletedAt),
  /** 过去几天里没完成、也没删除的待办（用于"顺延"） */
  staleTodos: (s, today) => s.todos.filter((t) => !t.deletedAt && !t.done && t.date < today),
  notesOf: (s, notebookId) => s.notes.filter((n) => !n.deletedAt && (notebookId ? n.notebookId === notebookId : true)),
  /** 统计所有任务和笔记里出现过的标签及次数，按次数降序 */
  tagCounts: (s) => {
    const counts = new Map();
    for (const item of [...s.tasks, ...s.notes, ...s.routines]) {
      if (item.deletedAt || !Array.isArray(item.tags)) continue;
      for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));
  },
  /** 最近 7 天（含今天）每天完成的任务 / 待办数量，按日期升序 */
  weeklyDone: (s, today) => {
    const counts = new Map();
    for (const event of s.events) {
      if (event.kind === 'subtask') continue;
      const key = toKey(new Date(event.at));
      if (diffDays(key, today) < -6 || key > today) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const days = [];
    for (let offset = -6; offset <= 0; offset += 1) {
      const key = addDays(today, offset);
      days.push({ key, count: counts.get(key) ?? 0 });
    }
    return days;
  },
};
