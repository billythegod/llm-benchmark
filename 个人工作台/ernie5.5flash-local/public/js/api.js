/* 与本地服务的通信层 */

async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = text;
    }
  }
  if (!res.ok) {
    const message = (data && data.error) || `请求失败（${res.status}）`;
    throw new Error(message);
  }
  return data;
}

export const api = {
  state: () => request('GET', '/api/state'),
  create: (col, body) => request('POST', `/api/${col}`, body),
  update: (col, id, body) => request('PATCH', `/api/${col}/${id}`, body),
  remove: (col, id) => request('DELETE', `/api/${col}/${id}`),
  toggleTask: (id) => request('POST', `/api/tasks/${id}/toggle`),
  toggleTodo: (id) => request('POST', `/api/todos/${id}/toggle`),
  toggleHabit: (id, date) => request('POST', `/api/habits/${id}/toggle`, { date }),
  settings: (body) => request('PATCH', '/api/settings', body),
  import: (state) => request('POST', '/api/import', { state }),
  reset: () => request('POST', '/api/reset'),
};