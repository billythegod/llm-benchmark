// Client state. The server is the source of truth: every action sends a request,
// and the state is updated with the record the server returns.

import { api } from './api.js';

const state = {
  ready: false,
  loadError: null,
  tasks: [],
  todos: [],
  notes: [],
  meta: null,
};

const listeners = new Set();

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit(patch) {
  Object.assign(state, patch);
  for (const listener of [...listeners]) {
    try {
      listener(state);
    } catch (err) {
      console.error(err);
    }
  }
}

const upsert = (list, item) => {
  const index = list.findIndex((entry) => entry.id === item.id);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
};
const upsertMany = (list, items) => items.reduce(upsert, list);
const removeById = (list, id) => list.filter((entry) => entry.id !== id);

/** Notifies every subscriber without changing data, for example when the calendar day changes. */
export function notifyAll() {
  commit({});
}

export async function loadAll() {
  try {
    const data = await api.get('/api/bootstrap');
    commit({
      ready: true,
      loadError: null,
      tasks: data.tasks,
      todos: data.todos,
      notes: data.notes,
      meta: data.meta,
    });
  } catch (err) {
    commit({ loadError: err });
    throw err;
  }
}

// ---- tasks ----------------------------------------------------------------

export async function createTask(input) {
  const task = await api.post('/api/tasks', input);
  commit({ tasks: upsert(state.tasks, task) });
  return task;
}

export async function updateTask(id, patch, options) {
  const task = await api.patch(`/api/tasks/${id}`, patch, options);
  commit({ tasks: upsert(state.tasks, task) });
  return task;
}

export async function deleteTask(id) {
  await api.del(`/api/tasks/${id}`);
  commit({ tasks: removeById(state.tasks, id) });
}

export async function reorderTasks(status, ids) {
  const { tasks } = await api.post('/api/tasks/reorder', { status, ids });
  commit({ tasks: upsertMany(state.tasks, tasks) });
}

export async function addTaskItem(taskId, text) {
  const task = await api.post(`/api/tasks/${taskId}/items`, { text });
  commit({ tasks: upsert(state.tasks, task) });
  return task;
}

export async function updateTaskItem(itemId, patch) {
  const task = await api.patch(`/api/items/${itemId}`, patch);
  commit({ tasks: upsert(state.tasks, task) });
  return task;
}

export async function deleteTaskItem(itemId) {
  const task = await api.del(`/api/items/${itemId}`);
  commit({ tasks: upsert(state.tasks, task) });
  return task;
}

// ---- daily to-dos ---------------------------------------------------------

export async function createTodo(input) {
  const todo = await api.post('/api/todos', input);
  commit({ todos: upsert(state.todos, todo) });
  return todo;
}

export async function updateTodo(id, patch) {
  const todo = await api.patch(`/api/todos/${id}`, patch);
  commit({ todos: upsert(state.todos, todo) });
  return todo;
}

export async function deleteTodo(id) {
  await api.del(`/api/todos/${id}`);
  commit({ todos: removeById(state.todos, id) });
}

export async function reorderTodos(date, ids) {
  const { todos } = await api.post('/api/todos/reorder', { date, ids });
  commit({ todos: upsertMany(state.todos, todos) });
}

export async function moveTodos(ids, date) {
  const { todos } = await api.post('/api/todos/move', { ids, date });
  commit({ todos: upsertMany(state.todos, todos) });
}

// ---- notes ----------------------------------------------------------------

export async function createNote(input = {}) {
  const note = await api.post('/api/notes', input);
  commit({ notes: upsert(state.notes, note) });
  return note;
}

export async function updateNote(id, patch, options) {
  const note = await api.patch(`/api/notes/${id}`, patch, options);
  commit({ notes: upsert(state.notes, note) });
  return note;
}

export async function deleteNote(id) {
  await api.del(`/api/notes/${id}`);
  commit({ notes: removeById(state.notes, id) });
}

// ---- backups --------------------------------------------------------------

/** Replaces all data with a backup file's contents, then reloads everything. */
export async function restoreBackup(payload) {
  const result = await api.post('/api/import', payload);
  await loadAll();
  return result;
}
