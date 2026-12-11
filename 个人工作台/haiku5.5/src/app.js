import {
  HttpError,
  isAllowedHost,
  isAllowedOrigin,
  readJsonBody,
  sendError,
  sendJson,
  sendNoContent,
  sendText,
  serveStatic,
} from './http.js';

function handleError(res, err) {
  if (err instanceof HttpError) {
    sendError(res, err.status, err.code, err.message);
    return;
  }
  console.error(err);
  sendError(res, 500, 'internal_error', '服务器出错了，请查看终端里的日志。');
}

/** Builds the request handler: host and origin checks, API dispatch, static files. */
export function createHandler({ router, publicDir }) {
  return async function handle(req, res) {
    // DNS-rebinding and cross-site protection. Anything not addressed to this machine is refused.
    if (!isAllowedHost(req.headers.host)) {
      sendText(res, 403, 'Forbidden');
      return;
    }

    let url;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      sendText(res, 400, 'Bad Request');
      return;
    }

    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(res, 405, 'Method Not Allowed');
        return;
      }
      serveStatic(req, res, publicDir, url.pathname);
      return;
    }

    if (!isAllowedOrigin(req.headers.origin)) {
      sendError(res, 403, 'forbidden_origin', '拒绝来自其他网站的请求。');
      return;
    }

    const method = req.method ?? 'GET';
    const match = router.match(method, url.pathname);
    if (!match.route) {
      if (match.pathFound) sendError(res, 405, 'method_not_allowed', '这个接口不支持该请求方式。');
      else sendError(res, 404, 'not_found', '接口不存在。');
      return;
    }

    try {
      const hasBody = method === 'POST' || method === 'PATCH' || method === 'PUT';
      const body = hasBody ? await readJsonBody(req, match.route.limit) : undefined;
      const result = await match.route.handler({ params: match.params, body, query: url.searchParams });
      const status = result.status ?? 200;
      if (status === 204) {
        sendNoContent(res);
        return;
      }
      sendJson(res, status, result.body ?? null, result.headers ?? {});
    } catch (err) {
      handleError(res, err);
    }
  };
}
