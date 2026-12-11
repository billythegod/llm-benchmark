export class ApiError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(method, url, body, options = {}) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
    // keepalive lets a save finish while the page unloads. Browsers allow at most 64 KB for that.
    if (options.keepalive && new TextEncoder().encode(init.body).byteLength < 60_000) {
      init.keepalive = true;
    }
  }

  let response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(0, '无法连接到工作台服务。请确认 npm start 仍在运行。', 'network');
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error?.message ?? `请求失败（${response.status}）`,
      data?.error?.code,
    );
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  patch: (url, body = {}, options) => request('PATCH', url, body, options),
  del: (url) => request('DELETE', url),
};
