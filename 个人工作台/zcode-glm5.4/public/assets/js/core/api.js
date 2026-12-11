// 与后端 REST 接口通信。失败时抛出 ApiError（带中文信息），成功返回响应里的 data。

export class ApiError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request(method, url, body) {
  let response;
  // 除了读取，一律带 JSON 头和请求体：服务端对写操作要求 Content-Type 是 application/json
  const writes = method !== 'GET' && method !== 'HEAD';
  try {
    response = await fetch(url, {
      method,
      headers: writes ? { 'Content-Type': 'application/json' } : {},
      body: writes ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw new ApiError('无法连接到本地服务，请确认工作台仍在运行');
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok || !payload || payload.ok === false) {
    throw new ApiError(payload?.error || `请求失败（${response.status}）`, response.status, payload);
  }
  return payload;
}

const collectionUrl = (col) => `/api/${encodeURIComponent(col)}`;
const itemUrl = (col, id) => `${collectionUrl(col)}/${encodeURIComponent(id)}`;

export const api = {
  /** 底层调用：返回完整响应 { ok, data, cascade? } */
  call: request,

  /** 全量状态：{ meta, settings, 各集合, today } */
  async state() {
    return (await request('GET', '/api/state')).data;
  },

  async list(col, params = {}) {
    const query = new URLSearchParams(params).toString();
    return (await request('GET', `${collectionUrl(col)}${query ? `?${query}` : ''}`)).data;
  },

  async create(col, data) {
    return (await request('POST', collectionUrl(col), data)).data;
  },

  async update(col, id, patch) {
    return (await request('PATCH', itemUrl(col, id), patch)).data;
  },

  async remove(col, id, { purge = false } = {}) {
    return (await request('DELETE', `${itemUrl(col, id)}${purge ? '?purge=1' : ''}`)).data;
  },

  async restore(col, id) {
    return (await request('POST', itemUrl(col, id) + '/restore')).data;
  },

  async reorder(col, ids) {
    return (await request('POST', `${collectionUrl(col)}/reorder`, { ids })).data;
  },

  async saveSettings(patch) {
    return (await request('PATCH', '/api/settings', patch)).data;
  },

  async seed() {
    return (await request('POST', '/api/seed')).data;
  },

  async importData(data) {
    return (await request('POST', '/api/import', data)).data;
  },

  exportUrl: '/api/export',
};
