/* 客户端状态：内存数据 + 变更广播 */

import { api } from './api.js';
import { todayKey, parseKey } from './util.js';

const listeners = new Set();

export const store = {
  data: null,

  async init() {
    this.data = await api.state();
    return this.data;
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  emit() {
    for (const fn of listeners) fn(this.data);
  },

  /* ------------------------------ 查询 ------------------------------ */

  get settings() {
    return this.data.settings;
  },
  get tasks() {
    return this.data.tasks;
  },
  get projects() {
    return this.data.projects.filter((p) => !p.archived);
  },
  get habits() {
    return this.data.habits.filter((h) => !h.archived);
  },
  get notes() {
    return this.data.notes;
  },

  project(id) {
    return this.data.projects.find((p) => p.id === id) || null;
  },

  todosOn(date) {
    return this.data.todos.filter((t) => t.date === date);
  },

  /* ------------------------------ 任务 ------------------------------ */

  async createTask(input) {
    const task = await api.create('tasks', input);
    this.data.tasks.push(task);
    // 不在此广播：调用方弹窗关闭后再统一刷新，避免视图被重建两次
    return task;
  },

  async updateTask(id, patch) {
    const task = await api.update('tasks', id, patch);
    this.replace('tasks', task);
    this.emit();
    return task;
  },

  async toggleTask(id) {
    const task = await api.toggleTask(id);
    this.replace('tasks', task);
    this.emit();
    return task;
  },

  async deleteTask(id) {
    await api.remove('tasks', id);
    this.data.tasks = this.data.tasks.filter((t) => t.id !== id);
    this.emit();
  },

  /* ------------------------------ 项目 ------------------------------ */

  async createProject(input) {
    const project = await api.create('projects', input);
    this.data.projects.push(project);
    this.emit();
    return project;
  },

  async updateProject(id, patch) {
    const project = await api.update('projects', id, patch);
    this.replace('projects', project);
    this.emit();
    return project;
  },

  async deleteProject(id) {
    await api.remove('projects', id);
    this.data.projects = this.data.projects.filter((p) => p.id !== id);
    for (const t of this.data.tasks) if (t.projectId === id) t.projectId = null;
    this.emit();
  },

  /* ------------------------------ 习惯 ------------------------------ */

  async createHabit(input) {
    const habit = await api.create('habits', input);
    this.data.habits.push(habit);
    this.emit();
    return habit;
  },

  async updateHabit(id, patch) {
    const habit = await api.update('habits', id, patch);
    this.replace('habits', habit);
    this.emit();
    return habit;
  },

  async toggleHabit(id, date = todayKey()) {
    const habit = await api.toggleHabit(id, date);
    this.replace('habits', habit);
    this.emit();
    return habit;
  },

  async deleteHabit(id) {
    await api.remove('habits', id);
    this.data.habits = this.data.habits.filter((h) => h.id !== id);
    this.emit();
  },

  /* ------------------------------ 待办 ------------------------------ */

  async createTodo(text, date = todayKey()) {
    const todo = await api.create('todos', { text, date, done: false });
    this.data.todos.push(todo);
    this.emit();
    return todo;
  },

  async updateTodo(id, patch) {
    const todo = await api.update('todos', id, patch);
    this.replace('todos', todo);
    this.emit();
    return todo;
  },

  async toggleTodo(id) {
    const todo = await api.toggleTodo(id);
    this.replace('todos', todo);
    this.emit();
    return todo;
  },

  async deleteTodo(id) {
    await api.remove('todos', id);
    this.data.todos = this.data.todos.filter((t) => t.id !== id);
    this.emit();
  },

  /* ------------------------------ 笔记 ------------------------------ */

  async createNote(input = {}) {
    const note = await api.create('notes', { title: '', body: '', ...input });
    this.data.notes.unshift(note);
    return note;
  },

  /** silent = true 时不广播（编辑器输入过程中使用，避免重渲染打断输入） */
  async updateNote(id, patch, silent = false) {
    const note = await api.update('notes', id, patch);
    this.replace('notes', note);
    if (!silent) this.emit();
    return note;
  },

  async deleteNote(id) {
    await api.remove('notes', id);
    this.data.notes = this.data.notes.filter((n) => n.id !== id);
    this.emit();
  },

  /* ------------------------------ 专注 ------------------------------ */

  async logFocus(minutes, taskId = null) {
    const session = await api.create('focus', {
      minutes,
      taskId,
      startedAt: new Date().toISOString(),
    });
    this.data.focus.push(session);
    this.emit();
    return session;
  },

  /* ------------------------------ 设置 ------------------------------ */

  async updateSettings(patch) {
    const state = await api.settings(patch);
    this.data = state;
    this.emit();
    return state;
  },

  async replaceAll(state) {
    this.data = state;
    this.emit();
  },

  async resetAll() {
    this.data = await api.reset();
    this.emit();
    return this.data;
  },

  /* ------------------------------ 内部 ------------------------------ */

  replace(col, entity) {
    const list = this.data[col];
    if (!Array.isArray(list)) return;
    const idx = list.findIndex((x) => x.id === entity.id);
    if (idx === -1) list.push(entity);
    else list[idx] = entity;
  },
};

/* ------------------------------ 派生数据 ------------------------------ */

export function isOverdue(task) {
  return task.status !== 'done' && task.due && task.due < todayKey();
}

export function isToday(task) {
  return task.status !== 'done' && task.due === todayKey();
}

export function activeTasks() {
  return store.tasks.filter((t) => t.status !== 'done');
}

export function doneTodayTasks() {
  const today = todayKey();
  return store.tasks.filter((t) => t.status === 'done' && t.completedAt && t.completedAt.slice(0, 10) === today);
}

export function focusTodayMinutes() {
  const today = todayKey();
  return store.data.focus
    .filter((f) => (f.startedAt || '').slice(0, 10) === today)
    .reduce((sum, f) => sum + (Number(f.minutes) || 0), 0);
}

export function notesSorted() {
  return [...store.notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export function habitDoneOn(habit, date) {
  return (Number(habit.log?.[date]) || 0) >= habit.target;
}

export function habitStreak(habit) {
  let streak = 0;
  let cursor = todayKey();
  // 今天还没打卡时，从昨天开始计算，避免白天显示 0
  if (!habitDoneOn(habit, cursor)) {
    const d = parseKey(cursor);
    d.setDate(d.getDate() - 1);
    cursor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  while (habitDoneOn(habit, cursor)) {
    streak++;
    const d = parseKey(cursor);
    d.setDate(d.getDate() - 1);
    cursor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (streak > 3650) break;
  }
  return streak;
}

export function habitRate(habit, days = 28) {
  let done = 0;
  const base = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(base);
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (habitDoneOn(habit, key)) done++;
  }
  return Math.round((done / days) * 100);
}

/** 习惯最近一次打卡日期（用于排序：刚打卡的排前面） */
export function habitLastLog(habit) {
  const keys = Object.keys(habit.log || {}).sort();
  return keys.length ? keys[keys.length - 1] : '';
}