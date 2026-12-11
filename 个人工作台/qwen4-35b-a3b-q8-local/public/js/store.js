/**
 * 全局状态：内存缓存 + 服务端持久化（SQLite）
 * 所有写操作都先落库再更新内存，随后广播 'change' 事件驱动视图刷新。
 */
import { api } from './api.js';
import { today, parseTags } from './util.js';

const listeners = new Set();

export const state = {
  loaded: false,
  tasks: [],
  todos: [],
  notes: [],
  settings: {},
  today: today(),
  /** 界面偏好（也持久化到服务端 settings） */
  ui: {
    view: 'today',
    theme: 'light',
    collapsed: false,
    search: '',
    taskFilter: 'open',     // open | all | done
    taskSort: 'manual',     // manual | due | priority | created
    taskProject: '',
    taskTag: '',
    taskDetailId: null,
    todoDate: today(),
    noteId: null,
    noteTag: '',
    lastCreate: 'todo',
  },
};

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit(reason = 'update') {
  for (const fn of listeners) {
    try { fn(reason); } catch (e) { console.error(e); }
  }
}

export async function load() {
  const data = await api.state();
  state.tasks = data.tasks;
  state.todos = data.todos;
  state.notes = data.notes;
  state.settings = data.settings || {};
  state.today = data.server_today || today();
  Object.assign(state.ui, {
    theme: state.settings.theme || (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
    collapsed: state.settings.sidebarCollapsed === '1',
    lastCreate: state.settings.lastCreate || 'todo',
  });
  state.ui.todoDate = today();
  state.loaded = true;
  return data;
}

/* -------------------------------- 派生数据 -------------------------------- */

export const projects = () => {
  const map = new Map();
  for (const t of state.tasks) {
    if (t.deleted_at || !t.project) continue;
    if (t.status === 'done') continue;
    map.set(t.project, (map.get(t.project) || 0) + 1);
  }
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

export const allProjects = () => {
  const set = new Set(state.tasks.filter((t) => t.project).map((t) => t.project));
  const saved = (state.settings.projects || '').split('|').filter(Boolean);
  for (const p of saved) set.add(p);
  return [...set].sort((a, b) => a.localeCompare(b, 'zh'));
};

export const tags = () => {
  const map = new Map();
  const bump = (arr) => { for (const t of parseTags(arr)) map.set(t, (map.get(t) || 0) + 1); };
  for (const t of state.tasks) if (!t.deleted_at && t.status !== 'done') bump(t.tags);
  for (const n of state.notes) if (!n.deleted_at) bump(n.tags);
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

export const openTasks = () => state.tasks.filter((t) => !t.deleted_at && t.status !== 'done');
export const doneTasks = () => state.tasks.filter((t) => !t.deleted_at && t.status === 'done');
export const todosOf = (date) => state.todos.filter((t) => !t.deleted_at && t.todo_date === date);
export const notesAlive = () => state.notes.filter((n) => !n.deleted_at);

export const overdueTasks = () => openTasks().filter((t) => t.due && t.due < state.today);
export const dueTodayTasks = () => openTasks().filter((t) => t.due === state.today);
export const todoStats = (date) => {
  const list = todosOf(date);
  return { total: list.length, done: list.filter((t) => t.done).length, list };
};

export function nextTodoDue() {
  const pending = state.todos.filter((t) => !t.deleted_at && !t.done);
  const dates = [...new Set(pending.map((t) => t.todo_date))].sort();
  return dates[0] || null;
}

/* -------------------------------- 写操作 -------------------------------- */

async function guard(fn, reason) {
  try {
    const r = await fn();
    emit(reason);
    return r;
  } catch (err) {
    console.error(err);
    throw err;
  }
}

export const actions = {
  async addTask(data) {
    return guard(async () => {
      const t = await api.createTask({
        title: data.title || '未命名任务',
        notes: data.notes || '',
        project: data.project || '',
        priority: data.priority | 0,
        due: data.due || null,
        tags: data.tags || '',
        status: data.status || 'todo',
      });
      state.tasks.push(t);
      return t;
    }, 'task:add');
  },

  async patchTask(id, patch, { quiet = false } = {}) {
    return guard(async () => {
      const t = await api.updateTask(id, patch);
      const idx = state.tasks.findIndex((x) => x.id === id);
      if (idx >= 0 && t) state.tasks[idx] = t;
      return t;
    }, quiet ? 'quiet' : 'task:patch');
  },

  async toggleTask(id) {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return null;
    return actions.patchTask(id, { status: t.status === 'done' ? 'todo' : 'done' });
  },

  async removeTask(id, permanent = false) {
    return guard(async () => {
      await api.deleteTask(id, permanent);
      if (permanent) state.tasks = state.tasks.filter((t) => t.id !== id);
      else {
        const t = state.tasks.find((x) => x.id === id);
        if (t) t.deleted_at = new Date().toISOString();
      }
      if (state.ui.taskDetailId === id) state.ui.taskDetailId = null;
    }, 'task:remove');
  },

  async reorderTasks(ids) {
    return guard(async () => {
      await api.reorderTasks(ids);
      const order = new Map(ids.map((id, i) => [id, i]));
      for (const t of state.tasks) if (order.has(t.id)) t.sort_order = (order.get(t.id) + 1) * 1000;
    }, 'task:reorder');
  },

  async addItem(taskId, title) {
    return guard(async () => {
      const r = await api.addItem(taskId, title);
      const idx = state.tasks.findIndex((t) => t.id === taskId);
      if (idx >= 0 && r.task) state.tasks[idx] = r.task;
      return r.item;
    }, 'taskitem:add');
  },

  async patchItem(id, patch) {
    return guard(async () => {
      const r = await api.updateItem(id, patch);
      const idx = state.tasks.findIndex((t) => t.id === (r.item?.task_id ?? r.task?.id));
      const tid = r.task?.id ?? r.item?.task_id;
      const j = state.tasks.findIndex((t) => t.id === tid);
      if (j >= 0 && r.task) state.tasks[j] = r.task;
      return r.item;
    }, 'taskitem:patch');
  },

  async removeItem(id) {
    return guard(async () => {
      await api.deleteItem(id);
      for (const t of state.tasks) t.items = (t.items || []).filter((i) => i.id !== id);
    }, 'taskitem:remove');
  },

  async addTodo(data) {
    return guard(async () => {
      const t = await api.createTodo({
        title: data.title,
        note: data.note || '',
        todo_date: data.todo_date || state.today,
        repeat_rule: data.repeat_rule || '',
      });
      state.todos.push(t);
      return t;
    }, 'todo:add');
  },

  async patchTodo(id, patch) {
    return guard(async () => {
      const r = await api.updateTodo(id, patch);
      const idx = state.todos.findIndex((x) => x.id === id);
      if (idx >= 0 && r.todo) state.todos[idx] = r.todo;
      if (r.spawned) state.todos.push(r.spawned);
      return r;
    }, 'todo:patch');
  },

  async toggleTodo(id) {
    const t = state.todos.find((x) => x.id === id);
    if (!t) return null;
    return actions.patchTodo(id, { done: t.done ? 0 : 1 });
  },

  async removeTodo(id, permanent = false) {
    return guard(async () => {
      await api.deleteTodo(id, permanent);
      if (permanent) state.todos = state.todos.filter((t) => t.id !== id);
      else {
        const t = state.todos.find((x) => x.id === id);
        if (t) t.deleted_at = new Date().toISOString();
      }
    }, 'todo:remove');
  },

  async reorderTodos(ids) {
    return guard(async () => {
      await api.reorderTodos(ids);
      const order = new Map(ids.map((id, i) => [id, i]));
      for (const t of state.todos) if (order.has(t.id)) t.sort_order = (order.get(t.id) + 1) * 1000;
    }, 'todo:reorder');
  },

  async addNote(data = {}) {
    return guard(async () => {
      const n = await api.createNote({ title: '', body: '', tags: '', ...data });
      state.notes.unshift(n);
      return n;
    }, 'note:add');
  },

  async patchNote(id, patch, { silent = false, quiet = false } = {}) {
    return guard(async () => {
      const n = await api.updateNote(id, patch);
      const idx = state.notes.findIndex((x) => x.id === id);
      if (idx >= 0 && n) {
        state.notes[idx] = n;
        // quiet：编辑器自动保存时保持列表原顺序，避免正在编辑的内容跳动
        if (!silent && !quiet) state.notes = [n, ...state.notes.filter((x) => x.id !== id)];
      }
      return n;
    }, quiet ? 'quiet' : 'note:patch');
  },

  async removeNote(id, permanent = false) {
    return guard(async () => {
      await api.deleteNote(id, permanent);
      if (permanent) state.notes = state.notes.filter((n) => n.id !== id);
      else {
        const n = state.notes.find((x) => x.id === id);
        if (n) n.deleted_at = new Date().toISOString();
      }
      if (state.ui.noteId === id) state.ui.noteId = null;
    }, 'note:remove');
  },

  async purge() {
    return guard(() => api.purge(), 'trash:purge');
  },

  async saveSettings(patch) {
    Object.assign(state.settings, patch);
    try { await api.saveSettings(patch); } catch (e) { console.warn(e); }
    emit('settings');
  },

  async setUi(patch) {
    Object.assign(state.ui, patch);
    const persisted = {};
    if ('theme' in patch) persisted.theme = state.ui.theme;
    if ('collapsed' in patch) persisted.sidebarCollapsed = state.ui.collapsed ? '1' : '0';
    if ('lastCreate' in patch) persisted.lastCreate = state.ui.lastCreate;
    if (Object.keys(persisted).length) await actions.saveSettings(persisted);
    else emit('ui');
  },
};

/* -------------------------------- 主题 -------------------------------- */

export function applyTheme() {
  document.documentElement.dataset.theme = state.ui.theme;
}