/* 极简 API 客户端 */

async function req(method, url, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opt);
  } catch {
    throw new Error('无法连接本地服务，请确认服务仍在运行');
  }
  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(`服务端返回了非 JSON 响应 (HTTP ${res.status})`);
  }
  if (!res.ok || json.ok === false) throw new Error(json.error || `请求失败 (HTTP ${res.status})`);
  return json.data;
}

export const api = {
  state: () => req('GET', '/api/state'),
  health: () => req('GET', '/api/health'),

  createTask: (d) => req('POST', '/api/tasks', d),
  updateTask: (id, d) => req('PATCH', `/api/tasks/${id}`, d),
  deleteTask: (id, permanent = false) => req('DELETE', `/api/tasks/${id}`, { permanent }),
  addItem: (taskId, title) => req('POST', `/api/tasks/${taskId}/items`, { title }),
  updateItem: (id, d) => req('PATCH', `/api/task-items/${id}`, d),
  deleteItem: (id) => req('DELETE', `/api/task-items/${id}`),
  reorderTasks: (ids) => req('POST', '/api/tasks-reorder', { ids }),

  createTodo: (d) => req('POST', '/api/todos', d),
  updateTodo: (id, d) => req('PATCH', `/api/todos/${id}`, d),
  deleteTodo: (id, permanent = false) => req('DELETE', `/api/todos/${id}`, { permanent }),
  reorderTodos: (ids) => req('POST', '/api/todos-reorder', { ids }),

  createNote: (d) => req('POST', '/api/notes', d),
  updateNote: (id, d) => req('PATCH', `/api/notes/${id}`, d),
  deleteNote: (id, permanent = false) => req('DELETE', `/api/notes/${id}`, { permanent }),

  trash: () => req('GET', '/api/trash'),
  purge: () => req('DELETE', '/api/trash'),
  saveSettings: (settings) => req('POST', '/api/settings', { settings }),
  importData: (payload) => req('POST', '/api/import', payload),
};

export const exportURL = '/api/export';