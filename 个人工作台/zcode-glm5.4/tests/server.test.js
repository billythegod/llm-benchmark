// 后端测试：用随机端口 + tests/.tmp/<随机名> 下的临时目录启动真实服务，通过全局 fetch 访问。
// 临时目录只清理本文件创建的那些（别人也可能在 tests/.tmp 下建目录），结束时把 tests/.tmp 清空。
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/main.js';
import {
  COLLECTIONS, DB_VERSION, DEFAULT_SETTINGS, addDays, localDateKey, migrate, openStore, weekdayOf,
} from '../server/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP_ROOT = path.join(ROOT, 'tests', '.tmp');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f-]{36}$/;
const today = () => localDateKey();
const SECRET = 'TOP_SECRET_MARKER_不应被读到';
const INDEX_MARKER = 'INDEX_HTML_MARKER';

const DEFAULT_PUBLIC = {
  'index.html': `<!doctype html><html><head><title>测试页</title><link rel="stylesheet" href="/style.css"></head><body><div id="root">${INDEX_MARKER}</div><script type="module" src="/app.js"></script></body></html>`,
  'app.js': 'console.log("APP_JS_MARKER")',
  'style.css': 'body{margin:0}',
  'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>',
  '.hidden': 'HIDDEN_FILE_MARKER',
};

// ---------------------------------------------------------------- 启动与清理

const instances = [];

async function boot(instance) {
  const service = await startServer({ port: 0, host: '127.0.0.1', dataDir: instance.dataDir, publicDir: instance.publicDir });
  Object.assign(instance, { service, url: service.url, port: service.port, closed: false });
}

async function startTmp({ publicFiles = DEFAULT_PUBLIC, init, tag = 'srv' } = {}) {
  const dir = path.join(TMP_ROOT, `${tag}-${crypto.randomBytes(6).toString('hex')}`);
  const instance = { dir, dataDir: path.join(dir, 'data'), publicDir: path.join(dir, 'public'), closed: true };
  instances.push(instance);
  await fs.mkdir(dir, { recursive: true });
  if (init) await init(instance);
  if (publicFiles) {
    for (const [rel, content] of Object.entries(publicFiles)) {
      await fs.mkdir(path.dirname(path.join(instance.publicDir, rel)), { recursive: true });
      await fs.writeFile(path.join(instance.publicDir, rel), content);
    }
  }
  await boot(instance);
  return instance;
}

after(async () => {
  for (const instance of instances) await instance.service?.close().catch(() => {});
  for (const instance of instances) await fs.rm(instance.dir, { recursive: true, force: true });
  // 只在空了的时候才删 tests/.tmp 本身，避免误删别人正在用的目录
  await fs.rmdir(TMP_ROOT).catch(() => {});
});

// ---------------------------------------------------------------- 请求工具

// 发 JSON 请求并解析应答；headers 会覆盖默认的 Content-Type
async function call(svc, method, pathname, body, headers = {}) {
  const res = await fetch(svc.url + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* 非 JSON 应答 */ }
  return { status: res.status, headers: res.headers, text, json };
}

// 原样发送请求行里的路径（fetch 会把 ../ 折叠掉，测路径穿越必须用它）
function rawRequest(port, rawPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: rawPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

const create = async (svc, col, body) => {
  const r = await call(svc, 'POST', `/api/${col}`, body);
  assert.equal(r.status, 200, `创建 ${col} 失败：${r.text}`);
  assert.equal(r.json.ok, true);
  return r.json.data;
};
const list = async (svc, col) => {
  const r = await call(svc, 'GET', `/api/${col}`);
  assert.equal(r.status, 200, r.text);
  return r.json.data;
};

// ---------------------------------------------------------------- 基础接口

describe('基础接口', () => {
  let svc;
  before(async () => { svc = await startTmp({ tag: 'shared' }); });

  test('health：返回名称、版本、当前时间与今天的日期', async () => {
    const before2 = Date.now();
    const r = await call(svc, 'GET', '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.deepEqual(Object.keys(r.json.data).sort(), ['name', 'now', 'today', 'version']);
    assert.equal(r.json.data.name, 'anto');
    assert.equal(r.json.data.version, 1);
    assert.equal(r.json.data.today, today());
    assert.ok(Date.parse(r.json.data.now) >= before2 - 1000);
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('access-control-allow-origin'), null, '不能输出 CORS 头');
  });

  test('默认空库：集合都是空数组，设置是默认值', async () => {
    const fresh = await startTmp({ tag: 'empty' });
    const r = await call(fresh, 'GET', '/api/state');
    assert.equal(r.status, 200);
    const d = r.json.data;
    assert.deepEqual(Object.keys(d).sort(), [
      'meta', 'settings', 'today', ...COLLECTIONS,
    ].sort());
    assert.equal(d.meta.version, DB_VERSION);
    assert.equal(typeof d.meta.createdAt, 'string');
    assert.equal(typeof d.meta.updatedAt, 'string');
    assert.deepEqual(d.settings, JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
    for (const col of COLLECTIONS) assert.deepEqual(d[col], [], col);
    assert.equal(d.today, today());
    for (const col of COLLECTIONS) assert.deepEqual(await list(fresh, col), [], col);
    // 空库也会立刻生成一份可读的主文件
    const onDisk = JSON.parse(await fs.readFile(path.join(fresh.dataDir, 'db.json'), 'utf8'));
    assert.equal(onDisk.meta.version, DB_VERSION);
    assert.deepEqual(onDisk.tasks, []);
  });

  test('每个集合都能创建，服务端补 id / 时间戳 / 默认值', async () => {
    const minimal = {
      projects: { name: '项目' },
      tasks: { title: '任务' },
      routines: { title: '日常', rule: { type: 'daily' } },
      todos: { title: '待办' },
      notebooks: { name: '笔记本' },
      notes: { body: '# 只有正文' },
      sessions: { title: '专注', start: '2026-01-01T01:00:00.000Z', end: '2026-01-01T01:25:00.000Z' },
    };
    for (const [col, body] of Object.entries(minimal)) {
      const item = await create(svc, col, body);
      assert.match(item.id, UUID_RE, col);
      assert.ok(Date.parse(item.createdAt), col);
      assert.ok(Date.parse(item.updatedAt), col);
      assert.equal(item.updatedAt, item.createdAt, col);
      if (col !== 'sessions') assert.equal(typeof item.order, 'number', `${col} 应有 order`);
    }
  });

  test('未知集合 404，条目不存在 404', async () => {
    for (const [method, pathname] of [
      ['GET', '/api/nope'], ['POST', '/api/nope'], ['GET', '/api/nope/x'], ['GET', '/api'], ['GET', '/api/'],
      ['PATCH', `/api/tasks/${crypto.randomUUID()}`], ['DELETE', `/api/tasks/${crypto.randomUUID()}`],
      ['POST', `/api/tasks/${crypto.randomUUID()}/restore`], ['GET', '/api/tasks/nope/reorder'],
    ]) {
      const r = await call(svc, method, pathname, method === 'GET' ? undefined : {});
      assert.equal(r.status, 404, `${method} ${pathname}`);
      assert.equal(r.json.ok, false);
      assert.equal(typeof r.json.error, 'string');
    }
  });

  test('方法不支持时 405 并带 Allow', async () => {
    const r1 = await call(svc, 'PUT', '/api/tasks/x', { title: 'x' });
    assert.equal(r1.status, 405);
    assert.equal(r1.headers.get('allow'), 'PATCH, DELETE');
    const r2 = await call(svc, 'DELETE', '/api/state');
    assert.equal(r2.status, 405);
    assert.equal(r2.headers.get('allow'), 'GET');
    assert.equal((await call(svc, 'POST', '/api/health')).status, 405);
    assert.equal((await call(svc, 'GET', '/api/settings')).status, 405);
    assert.equal((await call(svc, 'GET', '/api/tasks/reorder')).status, 405);
  });

  test('events 只读：POST / PATCH / DELETE 一律 405', async () => {
    const events = await list(svc, 'events');
    const id = events[0]?.id ?? crypto.randomUUID();
    for (const [method, pathname] of [
      ['POST', '/api/events'], ['PATCH', `/api/events/${id}`], ['DELETE', `/api/events/${id}`],
      ['POST', `/api/events/${id}/restore`], ['POST', '/api/events/reorder'],
    ]) {
      const r = await call(svc, method, pathname, method === 'PATCH' ? { title: 'x' } : {});
      assert.equal(r.status, 405, `${method} ${pathname}`);
      assert.equal(r.json.ok, false);
    }
    assert.equal((await call(svc, 'GET', '/api/events')).status, 200);
  });

  test('非法 JSON 400；请求体不是对象 400；超过 10MB 413', async () => {
    // 必须绕过 call()：它会先把内容 JSON.stringify，那样发出去的就是合法 JSON 了
    const bad = await fetch(`${svc.url}/api/tasks`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json',
    });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).ok, false);
    for (const body of [[1, 2], 'text', 7]) {
      assert.equal((await call(svc, 'POST', '/api/tasks', body)).status, 400);
    }
    const count = (await list(svc, 'tasks')).length;
    const big = await call(svc, 'POST', '/api/notes', { body: 'a'.repeat(11 * 1024 * 1024) });
    assert.equal(big.status, 413);
    assert.equal(big.json.ok, false);
    assert.equal((await list(svc, 'tasks')).length, count);
  });
});

// ---------------------------------------------------------------- 安防

describe('安全限制', () => {
  let svc;
  before(async () => { svc = await startTmp({ tag: 'secure' }); });

  test('Origin 不是本服务的回环地址时 403', async () => {
    const port = svc.port;
    for (const origin of [
      'https://evil.example', `http://127.0.0.1:${port + 1}`, `http://localhost:${port + 1}`,
      'http://127.0.0.1', 'null', 'not a url', `https://127.0.0.1:${port}`, `http://evil.example:${port}`,
    ]) {
      const get = await call(svc, 'GET', '/api/state', undefined, { Origin: origin });
      assert.equal(get.status, 403, `GET Origin=${origin}`);
      assert.equal(get.json.ok, false);
      const post = await call(svc, 'POST', '/api/tasks', { title: '不该被创建' }, { Origin: origin });
      assert.equal(post.status, 403, `POST Origin=${origin}`);
    }
    assert.deepEqual(await list(svc, 'tasks'), [], '被拒绝的请求不能产生数据');
  });

  test('Origin 是本服务的回环地址时放行', async () => {
    for (const origin of [`http://127.0.0.1:${svc.port}`, `http://localhost:${svc.port}`, `http://[::1]:${svc.port}`]) {
      const r = await call(svc, 'GET', '/api/health', undefined, { Origin: origin });
      assert.equal(r.status, 200, origin);
      const p = await call(svc, 'POST', '/api/projects', { name: '来源合法' }, { Origin: origin });
      assert.equal(p.status, 200, origin);
    }
  });

  test('写请求的 Content-Type 不是 application/json 时 415', async () => {
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const pathname = method === 'POST' ? '/api/tasks' : `/api/tasks/${crypto.randomUUID()}`;
      const r = await call(svc, method, pathname, { title: 'x' }, { 'Content-Type': 'text/plain' });
      assert.equal(r.status, 415, method);
      assert.equal(r.json.ok, false);
      assert.equal((await rawRequest(svc.port, pathname, { method, headers: {} })).status, 415, `${method} 不带 Content-Type`);
    }
    // 带上 charset 也算 JSON
    const ok = await call(svc, 'POST', '/api/tasks', { title: '带 charset' }, { 'Content-Type': 'application/json; charset=utf-8' });
    assert.equal(ok.status, 200);
    assert.equal((await list(svc, 'tasks')).length, 1);
  });
});

// ---------------------------------------------------------------- 任务与校验

describe('任务、待办、笔记', () => {
  let svc;
  before(async () => { svc = await startTmp({ tag: 'items' }); });

  test('创建任务：规范化字段，忽略客户端的 id / 时间戳 / 未知字段', async () => {
    const before2 = Date.now();
    const r = await call(svc, 'POST', '/api/tasks', {
      title: '  写周报  ',
      id: 'client-id',
      createdAt: '2000-01-01T00:00:00.000Z',
      updatedAt: '2000-01-01T00:00:00.000Z',
      deletedAt: '2020-01-01T00:00:00.000Z',
      completedAt: '2020-01-01T00:00:00.000Z',
      tags: ['#工作', '周报', '工作', '#工作', '  '],
      priority: 'high',
      due: '2026-12-31',
      dueTime: '09:30',
      subtasks: [{ title: ' 收集数据 ', done: true }, { title: '写初稿' }],
      unknownField: 'ignored',
    });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.ok, true);
    const t = r.json.data;
    assert.match(t.id, UUID_RE);
    assert.notEqual(t.id, 'client-id');
    assert.equal(t.title, '写周报');
    assert.deepEqual(t.tags, ['工作', '周报']);
    assert.equal(t.status, 'todo');
    assert.equal(t.priority, 'high');
    assert.equal(t.due, '2026-12-31');
    assert.equal(t.dueTime, '09:30');
    assert.equal(t.desc, '');
    assert.equal(t.projectId, null);
    assert.equal(t.subtasks.length, 2);
    assert.equal(t.subtasks[0].title, '收集数据');
    assert.equal(t.subtasks[0].done, true);
    assert.equal(t.subtasks[1].done, false);
    assert.match(t.subtasks[0].id, UUID_RE);
    assert.equal(t.completedAt, null);
    assert.equal(t.deletedAt, null, 'deletedAt 由服务端维护');
    assert.ok(Date.parse(t.createdAt) >= before2 - 1000);
    assert.equal(t.unknownField, undefined);
    assert.equal(r.json.cascade, undefined);
  });

  test('校验失败统一 400 + 中文信息，且不产生数据', async () => {
    const count = (await list(svc, 'tasks')).length;
    const cases = [
      {}, { title: '' }, { title: '   ' }, { title: 123 }, { title: null }, { title: 'x'.repeat(501) },
      { title: 'ok', priority: 'urgent' }, { title: 'ok', status: 'finished' },
      { title: 'ok', due: '2026-13-01' }, { title: 'ok', due: '2026-02-30' }, { title: 'ok', due: '23/11/2026' },
      { title: 'ok', dueTime: '25:00' }, { title: 'ok', dueTime: '9:00' }, { title: 'ok', dueTime: '0930' },
      { title: 'ok', tags: 'a' }, { title: 'ok', tags: [1] },
      { title: 'ok', tags: Array.from({ length: 21 }, (_, i) => `标签${i}`) },
      { title: 'ok', subtasks: 'x' }, { title: 'ok', subtasks: [{ title: '' }] }, { title: 'ok', subtasks: [{}] },
      { title: 'ok', subtasks: [{ title: 'a', done: 'yes' }] },
      { title: 'ok', subtasks: Array.from({ length: 201 }, (_, i) => ({ title: `子${i}` })) },
      { title: 'ok', desc: 'x'.repeat(200001) }, { title: 'ok', projectId: 5 },
      { title: 'ok', order: '1' },
    ];
    for (const body of cases) {
      const r = await call(svc, 'POST', '/api/tasks', body);
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
      assert.equal(r.json.ok, false);
      assert.match(r.json.error, /[\u4e00-\u9fa5]/, '错误信息应为中文');
    }
    assert.equal((await list(svc, 'tasks')).length, count);

    // 未知字段一律忽略，不算错误
    for (const body of [
      { title: '未知字段', done: true, archived: 'yes', whatever: { a: 1 } }, { title: '空标签', tags: ['', '  ', '#'] },
    ]) {
      assert.equal((await call(svc, 'POST', '/api/tasks', body)).status, 200, JSON.stringify(body));
    }
    const emptyTags = (await list(svc, 'tasks')).find((x) => x.title === '空标签');
    assert.deepEqual(emptyTags.tags, []);
    assert.equal((await list(svc, 'tasks')).find((x) => x.title === '未知字段').whatever, undefined);
    assert.equal((await list(svc, 'tasks')).length, count + 2);

    // PATCH 同样校验，且失败时不留下改了一半的数据
    const t = await create(svc, 'tasks', { title: '原标题', priority: 'low' });
    const bad = await call(svc, 'PATCH', `/api/tasks/${t.id}`, { title: '新标题', priority: 'urgent' });
    assert.equal(bad.status, 400);
    const after = (await list(svc, 'tasks')).find((x) => x.id === t.id);
    assert.equal(after.title, '原标题');
    assert.equal(after.priority, 'low');
    const emptyTitle = await call(svc, 'PATCH', `/api/tasks/${t.id}`, { title: '   ' });
    assert.equal(emptyTitle.status, 400);
  });

  test('其他集合的校验', async () => {
    const bad = [
      ['projects', {}], ['projects', { name: ' ' }], ['projects', { name: 'x'.repeat(101) }], ['projects', { name: 'ok', archived: 1 }],
      ['notebooks', {}], ['notebooks', { name: '' }],
      ['todos', {}], ['todos', { title: 'ok', date: '2026-02-30' }], ['todos', { title: 'ok', done: 'yes' }],
      ['routines', {}], ['routines', { title: 'r', rule: 'daily' }], ['routines', { title: 'r', rule: { type: 'monthly' } }],
      ['routines', { title: 'r', rule: { type: 'weekly' } }], ['routines', { title: 'r', rule: { type: 'weekly', days: [] } }],
      ['routines', { title: 'r', rule: { type: 'weekly', days: [0] } }], ['routines', { title: 'r', rule: { type: 'weekly', days: [8] } }],
      ['routines', { title: 'r', rule: { type: 'weekly', days: ['1'] } }],
      ['routines', { title: 'r', rule: { type: 'interval' } }], ['routines', { title: 'r', rule: { type: 'interval', interval: 0 } }],
      ['routines', { title: 'r', rule: { type: 'interval', interval: 1.5 } }], ['routines', { title: 'r', rule: { type: 'interval', interval: -3 } }],
      ['routines', { title: 'r', startDate: '2026-05-10', endDate: '2026-05-01' }],
      ['notes', { body: 1 }], ['notes', { title: 'x'.repeat(201) }],
      ['sessions', {}], ['sessions', { start: '不是时间' }], ['sessions', { start: '2026-01-01T01:00:00Z' }],
      ['sessions', { start: '2026-01-01T02:00:00Z', end: '2026-01-01T01:00:00Z' }],
      ['sessions', { start: '2026-01-01T01:00:00Z', end: '2026-01-01T01:25:00Z', kind: 'nap' }],
      ['sessions', { start: '2026-01-01T01:00:00Z', end: '2026-01-01T01:25:00Z', minutes: -5 }],
    ];
    for (const [col, body] of bad) {
      const r = await call(svc, 'POST', `/api/${col}`, body);
      assert.equal(r.status, 400, `${col} ${JSON.stringify(body)}`);
      assert.equal(r.json.ok, false);
      assert.match(r.json.error, /[\u4e00-\u9fa5]/, `${col} ${JSON.stringify(body)} 的错误信息应为中文`);
    }
    // 笔记正文上限 5MB（按字节）
    const tooBig = await call(svc, 'POST', '/api/notes', { body: 'x'.repeat(5 * 1024 * 1024 + 1) });
    assert.equal(tooBig.status, 400);
    const fits = await call(svc, 'POST', '/api/notes', { body: 'x'.repeat(5 * 1024 * 1024) });
    assert.equal(fits.status, 200, '正好 5MB 应当允许');
    await call(svc, 'DELETE', `/api/notes/${fits.json.data.id}?purge=1`);

    // 规则只保留与类型相关的字段
    const weekly = await create(svc, 'routines', { title: '每周一', rule: { type: 'weekly', days: [1, 1, 3], interval: 'x' } });
    assert.deepEqual(weekly.rule, { type: 'weekly', days: [1, 3] });
    const plain = await create(svc, 'routines', { title: '每天', rule: { type: 'daily', days: [], interval: null } });
    assert.deepEqual(plain.rule, { type: 'daily' });
  });

  test('部分更新：只合并白名单字段，并刷新 updatedAt', async () => {
    const created = await create(svc, 'tasks', { title: '初始标题', priority: 'low' });
    await new Promise((r) => setTimeout(r, 5));
    const r = await call(svc, 'PATCH', `/api/tasks/${created.id}`, {
      title: '新标题', desc: '# 内容', status: 'doing', unknownField: 1,
      deletedAt: '2020-01-01T00:00:00.000Z', completedAt: '2020-01-01T00:00:00.000Z', id: 'hack',
    });
    assert.equal(r.status, 200);
    const t = r.json.data;
    assert.equal(t.id, created.id);
    assert.equal(t.title, '新标题');
    assert.equal(t.desc, '# 内容');
    assert.equal(t.status, 'doing');
    assert.equal(t.priority, 'low', '没传的字段保持不变');
    assert.equal(t.createdAt, created.createdAt);
    assert.ok(t.updatedAt > created.updatedAt);
    assert.equal(t.deletedAt, null);
    assert.equal(t.completedAt, null);
    assert.equal(t.unknownField, undefined);

    // 空请求体是合法的部分更新
    const noop = await call(svc, 'PATCH', `/api/tasks/${created.id}`, {});
    assert.equal(noop.status, 200);
    assert.equal(noop.json.data.title, '新标题');
  });

  test('任务完成：写 completedAt 并追加 event；重复 done 不重复记；重开清空', async () => {
    const t = await create(svc, 'tasks', { title: '要完成的任务' });
    const count = async () => (await list(svc, 'events')).filter((e) => e.refId === t.id).length;
    assert.equal(await count(), 0);
    const before2 = Date.now();
    const done = await call(svc, 'PATCH', `/api/tasks/${t.id}`, { status: 'done' });
    assert.equal(done.json.data.status, 'done');
    assert.ok(Date.parse(done.json.data.completedAt) >= before2 - 1000);
    assert.equal(await count(), 1);
    const event = (await list(svc, 'events')).find((e) => e.refId === t.id);
    assert.equal(event.kind, 'task');
    assert.equal(event.title, '要完成的任务');
    assert.ok(Date.parse(event.at));
    assert.equal(event.id !== t.id, true);

    await call(svc, 'PATCH', `/api/tasks/${t.id}`, { status: 'done' });
    await call(svc, 'PATCH', `/api/tasks/${t.id}`, { status: 'done', title: '改名' });
    assert.equal(await count(), 1, '已经是 done 再提交不应重复记事件');

    const reopened = await call(svc, 'PATCH', `/api/tasks/${t.id}`, { status: 'doing' });
    assert.equal(reopened.json.data.completedAt, null);
    assert.equal(await count(), 1);
    await call(svc, 'PATCH', `/api/tasks/${t.id}`, { status: 'done' });
    assert.equal(await count(), 2, '重开后再次完成应再记一次');
  });

  test('创建时就是 done：同样写 completedAt 和 event', async () => {
    const t = await create(svc, 'tasks', { title: '直接完成', status: 'done' });
    assert.ok(Date.parse(t.completedAt));
    const events = (await list(svc, 'events')).filter((e) => e.refId === t.id);
    assert.deepEqual(events.map((e) => e.kind), ['task']);
  });

  test('子任务变为 done 时各追加一条 subtask event', async () => {
    const t = await create(svc, 'tasks', { title: '带子任务', subtasks: [{ title: '甲' }, { title: '乙' }] });
    const [a, b] = t.subtasks;
    const events = async () => (await list(svc, 'events')).filter((e) => e.refId === t.id).map((e) => `${e.kind}:${e.title}`);
    assert.deepEqual(await events(), []);

    const r1 = await call(svc, 'PATCH', `/api/tasks/${t.id}`, { subtasks: [{ ...a, done: true }, { ...b, done: false }] });
    assert.equal(r1.status, 200);
    assert.deepEqual(await events(), ['subtask:甲']);

    await call(svc, 'PATCH', `/api/tasks/${t.id}`, { subtasks: [{ ...a, done: true }, { ...b, done: false }] });
    assert.deepEqual(await events(), ['subtask:甲'], '保持 done 不重复记');

    // 取消后再次完成，再记一次；新增且直接完成的子任务也记
    const r2 = await call(svc, 'PATCH', `/api/tasks/${t.id}`, { subtasks: [{ ...a, done: false }, { ...b, done: true }, { title: '丙', done: true }] });
    assert.equal(r2.json.data.subtasks.length, 3);
    assert.deepEqual(await events(), ['subtask:甲', 'subtask:乙', 'subtask:丙']);
  });

  test('软删除 / 恢复 / 彻底删除', async () => {
    const t = await create(svc, 'tasks', { title: '待删除任务' });
    const soft = await call(svc, 'DELETE', `/api/tasks/${t.id}`);
    assert.equal(soft.status, 200);
    assert.equal(soft.json.ok, true);
    assert.equal(soft.json.data.id, t.id);
    assert.ok(Date.parse(soft.json.data.deletedAt));
    assert.ok((await list(svc, 'tasks')).some((x) => x.id === t.id), '软删除的条目仍要返回');

    const restored = await call(svc, 'POST', `/api/tasks/${t.id}/restore`);
    assert.equal(restored.status, 200);
    assert.equal(restored.json.data.deletedAt, null);

    await call(svc, 'DELETE', `/api/tasks/${t.id}`);
    const purge = await call(svc, 'DELETE', `/api/tasks/${t.id}?purge=1`);
    assert.equal(purge.status, 200);
    assert.equal(purge.json.data, null);
    assert.ok(!(await list(svc, 'tasks')).some((x) => x.id === t.id));
    for (const [method, suffix] of [['PATCH', ''], ['DELETE', ''], ['DELETE', '?purge=1'], ['POST', '/restore']]) {
      const r = await call(svc, method, `/api/tasks/${t.id}${suffix}`, method === 'PATCH' ? { title: 'x' } : {});
      assert.equal(r.status, 404, `${method} 已彻底删除的条目`);
    }
    // notes / todos 也是软删除
    const note = await create(svc, 'notes', { body: '正文' });
    assert.ok(Date.parse((await call(svc, 'DELETE', `/api/notes/${note.id}`)).json.data.deletedAt));
    const todo = await create(svc, 'todos', { title: '待删待办' });
    assert.ok(Date.parse((await call(svc, 'DELETE', `/api/todos/${todo.id}`)).json.data.deletedAt));
    // projects / notebooks / routines / sessions 是硬删除
    const project = await create(svc, 'projects', { name: '硬删项目' });
    const gone = await call(svc, 'DELETE', `/api/projects/${project.id}`);
    assert.equal(gone.json.data, null);
    assert.ok(!(await list(svc, 'projects')).some((x) => x.id === project.id));
  });

  test('待办完成：写 doneAt 并追加 event；取消后清空；默认日期是今天', async () => {
    const t = await create(svc, 'todos', { title: '喝水' });
    assert.equal(t.date, today());
    assert.equal(t.done, false);
    assert.equal(t.doneAt, null);
    assert.equal(t.routineId, null);
    assert.equal(t.taskId, null);
    const done = await call(svc, 'PATCH', `/api/todos/${t.id}`, { done: true });
    assert.ok(Date.parse(done.json.data.doneAt));
    let events = (await list(svc, 'events')).filter((e) => e.refId === t.id);
    assert.deepEqual(events.map((e) => e.kind), ['todo']);
    const undone = await call(svc, 'PATCH', `/api/todos/${t.id}`, { done: false });
    assert.equal(undone.json.data.doneAt, null);
    const direct = await create(svc, 'todos', { title: '直接完成', done: true, date: '2026-01-02' });
    assert.equal(direct.date, '2026-01-02');
    assert.ok(Date.parse(direct.doneAt));
    events = (await list(svc, 'events')).filter((e) => e.refId === direct.id);
    assert.deepEqual(events.map((e) => e.kind), ['todo']);
  });

  test('笔记：标题为空时取正文第一条非空行并去掉 Markdown 标记', async () => {
    assert.equal((await create(svc, 'notes', { body: '## 第一行标题\n\n正文' })).title, '第一行标题');
    assert.equal((await create(svc, 'notes', { body: '\n\n- [ ] **买牛奶** 和 `鸡蛋`\n后面' })).title, '买牛奶 和 鸡蛋');
    assert.equal((await create(svc, 'notes', { body: '> 引用开头的一行' })).title, '引用开头的一行');
    assert.equal((await create(svc, 'notes', { body: '1. 有序列表 [链接文字](https://example.com)' })).title, '有序列表 链接文字');
    assert.equal((await create(svc, 'notes', { body: '' })).title, '无标题');
    assert.equal((await create(svc, 'notes', { body: 'x'.repeat(500) })).title.length, 200, '推导出的标题最长 200');

    const custom = await create(svc, 'notes', { title: '自定义标题', body: '# 另一个第一行' });
    assert.equal(custom.title, '自定义标题');
    const bodyOnly = await call(svc, 'PATCH', `/api/notes/${custom.id}`, { body: '## 新的第一行' });
    assert.equal(bodyOnly.json.data.title, '自定义标题', '只改正文时保留已有标题');
    const cleared = await call(svc, 'PATCH', `/api/notes/${custom.id}`, { title: '' });
    assert.equal(cleared.json.data.title, '新的第一行', '清空标题后重新推导');
    assert.equal(cleared.json.data.pinned, false);
    const pinned = await call(svc, 'PATCH', `/api/notes/${custom.id}`, { pinned: true });
    assert.equal(pinned.json.data.pinned, true);
  });

  test('专注记录：按需补时长，删除是硬删除', async () => {
    const s = await create(svc, 'sessions', { title: '专注', start: '2026-01-01T01:00:00.000Z', end: '2026-01-01T01:50:00.000Z' });
    assert.equal(s.minutes, 50);
    assert.equal(s.kind, 'focus');
    assert.equal(s.taskId, null);
    const moved = await call(svc, 'PATCH', `/api/sessions/${s.id}`, { end: '2026-01-01T01:25:00.000Z' });
    assert.equal(moved.json.data.minutes, 25);
    const explicit = await create(svc, 'sessions', {
      start: '2026-01-01T02:00:00.000Z', end: '2026-01-01T02:05:00.000Z', minutes: 5, kind: 'break',
    });
    assert.equal(explicit.kind, 'break');
    const gone = await call(svc, 'DELETE', `/api/sessions/${explicit.id}`);
    assert.equal(gone.json.data, null);
    assert.ok(!(await list(svc, 'sessions')).some((x) => x.id === explicit.id));
  });
});

// ---------------------------------------------------------------- 排序

describe('排序', () => {
  test('新建时的默认 order：tasks / notes 排最前，其余排最后', async () => {
    const svc = await startTmp({ tag: 'order' });
    const orders = async (col, n) => {
      const out = [];
      for (let i = 0; i < n; i += 1) {
        const body = col === 'projects' || col === 'notebooks' ? { name: `${col}${i}` } : { title: `${col}${i}` };
        out.push((await create(svc, col, body)).order);
      }
      return out;
    };
    assert.deepEqual(await orders('tasks', 3), [0, -1, -2], 'tasks：最小 order − 1');
    assert.deepEqual(await orders('notes', 2), [0, -1], 'notes：最小 order − 1');
    assert.deepEqual(await orders('todos', 3), [0, 1, 2], 'todos：最大 order + 1');
    assert.deepEqual(await orders('projects', 2), [0, 1]);
    assert.deepEqual(await orders('notebooks', 2), [0, 1]);
    assert.deepEqual(await orders('routines', 2), [0, 1]);
    // 客户端显式给了 order 就照用
    assert.equal((await create(svc, 'tasks', { title: '指定排序', order: 42 })).order, 42);
    assert.equal((await create(svc, 'todos', { title: '指定排序' })).order, 3);
    // 列表按 order 升序返回（越小越靠前）
    const tasks = await list(svc, 'tasks');
    assert.deepEqual(tasks.map((t) => t.order), [-2, -1, 0, 42]);
    assert.deepEqual((await list(svc, 'todos')).map((t) => t.order), [0, 1, 2, 3]);
  });

  test('reorder：按数组顺序写 order = 下标，并返回更新后的条目', async () => {
    const svc = await startTmp({ tag: 'reorder' });
    const [a, b, c] = [
      await create(svc, 'tasks', { title: 'A' }),
      await create(svc, 'tasks', { title: 'B' }),
      await create(svc, 'tasks', { title: 'C' }),
    ];
    const r = await call(svc, 'POST', '/api/tasks/reorder', { ids: [c.id, a.id, b.id] });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.data.map((t) => t.id), [c.id, a.id, b.id]);
    assert.deepEqual(r.json.data.map((t) => t.order), [0, 1, 2]);
    assert.deepEqual((await list(svc, 'tasks')).map((t) => t.id), [c.id, a.id, b.id]);

    // 未知 id 跳过
    const partial = await call(svc, 'POST', '/api/tasks/reorder', { ids: [b.id, crypto.randomUUID()] });
    assert.equal(partial.status, 200);
    assert.deepEqual(partial.json.data.map((t) => t.id), [b.id]);
    assert.equal(partial.json.data[0].order, 0);
    assert.equal((await list(svc, 'tasks')).find((t) => t.id === a.id).order, 1, '没参与排序的保持原值');

    for (const col of ['todos', 'projects', 'notebooks', 'notes', 'routines']) {
      const item = await create(svc, col, col === 'projects' ? { name: 'X' } : col === 'notebooks' ? { name: 'X' } : { title: 'X' });
      const rr = await call(svc, 'POST', `/api/${col}/reorder`, { ids: [item.id] });
      assert.equal(rr.status, 200, col);
      assert.equal(rr.json.data[0].order, 0, col);
    }
    for (const body of [{}, { ids: 'x' }, { ids: [1] }]) {
      assert.equal((await call(svc, 'POST', '/api/tasks/reorder', body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await call(svc, 'POST', '/api/sessions/reorder', { ids: [] })).status, 400);
    assert.equal((await call(svc, 'POST', '/api/events/reorder', { ids: [] })).status, 405);
  });
});

// ---------------------------------------------------------------- 级联

describe('级联', () => {
  let svc;
  before(async () => { svc = await startTmp({ tag: 'cascade' }); });

  test('删除项目：其下 tasks、routines 的 projectId 置 null，并放进 cascade', async () => {
    const p = await create(svc, 'projects', { name: '要删的项目' });
    const t = await create(svc, 'tasks', { title: '项目下的任务', projectId: p.id });
    const r = await create(svc, 'routines', { title: '项目下的日常', projectId: p.id });
    const loose = await create(svc, 'tasks', { title: '无关任务' });

    const del = await call(svc, 'DELETE', `/api/projects/${p.id}`);
    assert.equal(del.status, 200);
    assert.equal(del.json.data, null);
    assert.deepEqual(Object.keys(del.json.cascade).sort(), ['routines', 'tasks']);
    assert.deepEqual(del.json.cascade.tasks.map((x) => x.id), [t.id]);
    assert.equal(del.json.cascade.tasks[0].projectId, null);
    assert.equal(del.json.cascade.tasks[0].title, '项目下的任务');
    assert.deepEqual(del.json.cascade.routines.map((x) => x.id), [r.id]);
    assert.equal(del.json.cascade.routines[0].projectId, null);
    assert.equal((await list(svc, 'tasks')).find((x) => x.id === t.id).projectId, null);
    assert.equal((await list(svc, 'routines')).find((x) => x.id === r.id).projectId, null);
    assert.equal((await list(svc, 'tasks')).find((x) => x.id === loose.id).projectId, null);
    assert.ok(!(await list(svc, 'projects')).some((x) => x.id === p.id));

    // 彻底删除项目（?purge=1）同样级联
    const p2 = await create(svc, 'projects', { name: '要彻底删的项目' });
    const t2 = await create(svc, 'tasks', { title: '项目2下的任务', projectId: p2.id });
    const purge = await call(svc, 'DELETE', `/api/projects/${p2.id}?purge=1`);
    assert.equal(purge.status, 200);
    assert.equal(purge.json.data, null);
    assert.equal(purge.json.cascade.tasks[0].id, t2.id);
    assert.equal((await list(svc, 'tasks')).find((x) => x.id === t2.id).projectId, null);
  });

  test('删除日常规则：今天及以后未完成的待办软删除，已完成与历史记录保留', async () => {
    const d = today();
    const tomorrow = addDays(d, 1);
    const routine = await create(svc, 'routines', { title: '待删除的日常', rule: { type: 'daily' } });
    await call(svc, 'GET', `/api/todos?date=${d}`);
    await call(svc, 'GET', `/api/todos?date=${tomorrow}`);
    const generated = (await list(svc, 'todos')).filter((t) => t.routineId === routine.id);
    assert.equal(generated.length, 2);
    const todayTodo = generated.find((t) => t.date === d);
    const futureTodo = generated.find((t) => t.date === tomorrow);
    await call(svc, 'PATCH', `/api/todos/${todayTodo.id}`, { done: true });
    const past = await create(svc, 'todos', { title: '昨天没做完的', date: addDays(d, -1), routineId: routine.id });

    const del = await call(svc, 'DELETE', `/api/routines/${routine.id}`);
    assert.equal(del.status, 200);
    assert.equal(del.json.data, null);
    assert.deepEqual(del.json.cascade.todos.map((t) => t.id), [futureTodo.id], '只有"今天及以后且未完成"的那条');
    assert.ok(Date.parse(del.json.cascade.todos[0].deletedAt));
    const after = await list(svc, 'todos');
    assert.equal(after.find((t) => t.id === todayTodo.id).deletedAt, null, '今天已完成的保留');
    assert.equal(after.find((t) => t.id === past.id).deletedAt, null, '过去的未完成项保留');
    assert.ok(after.find((t) => t.id === futureTodo.id).deletedAt);
    assert.ok(!(await list(svc, 'routines')).some((x) => x.id === routine.id));
    // 删除后不再生成
    await call(svc, 'GET', `/api/todos?date=${addDays(d, 5)}`);
    assert.equal((await list(svc, 'todos')).filter((t) => t.routineId === routine.id).length, 3);
  });

  test('删除任务：关联待办的 taskId 置 null；删除笔记本：其下笔记的 notebookId 置 null', async () => {
    const t = await create(svc, 'tasks', { title: '被引用的任务' });
    const todo = await create(svc, 'todos', { title: '关联待办', taskId: t.id });
    const other = await create(svc, 'todos', { title: '无关待办' });
    const del = await call(svc, 'DELETE', `/api/tasks/${t.id}`);
    assert.ok(Date.parse(del.json.data.deletedAt), '任务删除是软删除');
    assert.deepEqual(del.json.cascade.todos.map((x) => x.id), [todo.id]);
    assert.equal(del.json.cascade.todos[0].taskId, null);
    assert.equal((await list(svc, 'todos')).find((x) => x.id === todo.id).taskId, null);
    assert.equal((await list(svc, 'todos')).find((x) => x.id === other.id).taskId, null);

    const nb = await create(svc, 'notebooks', { name: '要删的笔记本' });
    const n1 = await create(svc, 'notes', { body: 'a', notebookId: nb.id });
    const n2 = await create(svc, 'notes', { body: 'b', notebookId: nb.id });
    const nbDel = await call(svc, 'DELETE', `/api/notebooks/${nb.id}`);
    assert.equal(nbDel.json.data, null);
    assert.deepEqual(nbDel.json.cascade.notes.map((x) => x.id).sort(), [n1.id, n2.id].sort());
    for (const n of nbDel.json.cascade.notes) assert.equal(n.notebookId, null);
    const notes = await list(svc, 'notes');
    assert.equal(notes.find((x) => x.id === n1.id).notebookId, null);
    assert.equal(notes.find((x) => x.id === n2.id).notebookId, null);

    // 没有连带影响时不带 cascade
    const lone = await create(svc, 'notebooks', { name: '空笔记本' });
    const loneDel = await call(svc, 'DELETE', `/api/notebooks/${lone.id}`);
    assert.equal(loneDel.json.data, null);
    assert.ok(!loneDel.json.cascade || Object.keys(loneDel.json.cascade).length === 0);
  });
});

// ---------------------------------------------------------------- 日常规则物化

describe('日常规则物化', () => {
  let svc;
  before(async () => { svc = await startTmp({ tag: 'routines' }); });

  const generatedOn = async (routineId, date) => (
    await call(svc, 'GET', `/api/todos?date=${date}`)
  ).json.data.filter((t) => t.routineId === routineId);

  test('命中就生成，幂等，回收站里的也算已存在', async () => {
    const d = today();
    const existing = await list(svc, 'todos');
    const maxOrder = existing.reduce((m, t) => Math.max(m, t.order ?? 0), -Infinity);
    const expectedOrder = existing.length ? maxOrder + 1 : 0;
    const routine = await create(svc, 'routines', { title: '每天喝水', rule: { type: 'daily' }, startDate: d });

    const r1 = await call(svc, 'GET', `/api/todos?date=${d}`);
    assert.equal(r1.status, 200);
    assert.ok(Array.isArray(r1.json.data));
    const mine = r1.json.data.filter((t) => t.routineId === routine.id);
    assert.equal(mine.length, 1);
    const todo = mine[0];
    assert.equal(todo.title, '每天喝水');
    assert.equal(todo.date, d);
    assert.equal(todo.done, false);
    assert.equal(todo.doneAt, null);
    assert.equal(todo.deletedAt, null);
    assert.equal(todo.taskId, null);
    assert.equal(todo.order, expectedOrder, '生成的待办排在最后');
    assert.match(todo.id, UUID_RE);
    // 该日接口只返回这一天的、未删除的
    assert.ok(r1.json.data.every((t) => t.date === d && !t.deletedAt));

    const mine2 = await generatedOn(routine.id, d);
    assert.deepEqual(mine2.map((t) => t.id), [todo.id], '重复调用不重复生成');
    await call(svc, 'GET', '/api/state');
    await call(svc, 'GET', '/api/todos');
    assert.equal((await list(svc, 'todos')).filter((t) => t.routineId === routine.id).length, 1);

    // 软删除后不再生成；恢复后仍是同一条
    await call(svc, 'DELETE', `/api/todos/${todo.id}`);
    assert.equal((await generatedOn(routine.id, d)).length, 0, '已删除的不出现在该日列表');
    assert.equal((await list(svc, 'todos')).filter((t) => t.routineId === routine.id).length, 1, '回收站里的也算存在');
    await call(svc, 'POST', `/api/todos/${todo.id}/restore`);
    assert.deepEqual((await generatedOn(routine.id, d)).map((t) => t.id), [todo.id]);
  });

  test('GET /api/state 会为今天物化', async () => {
    const routine = await create(svc, 'routines', { title: 'state 触发', rule: { type: 'daily' } });
    const d = today();
    const before2 = (await list(svc, 'todos')).filter((t) => t.routineId === routine.id).length;
    assert.equal(before2, 0);
    const r = await call(svc, 'GET', '/api/state');
    const mine = r.json.data.todos.filter((t) => t.routineId === routine.id);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].date, d);
    assert.equal((await list(svc, 'todos')).filter((t) => t.routineId === routine.id).length, 1, '再取 state 不重复');
  });

  test('日期范围、归档、创建日、非法日期', async () => {
    const d = today();
    const later = await create(svc, 'routines', { title: '后天开始', rule: { type: 'daily' }, startDate: addDays(d, 2) });
    assert.equal((await generatedOn(later.id, d)).length, 0, '早于开始日期不生成');
    assert.equal((await generatedOn(later.id, addDays(d, 1))).length, 0);
    assert.equal((await generatedOn(later.id, addDays(d, 2))).length, 1);

    const bounded = await create(svc, 'routines', {
      title: '只有明天', rule: { type: 'daily' }, startDate: addDays(d, 1), endDate: addDays(d, 1),
    });
    assert.equal((await generatedOn(bounded.id, d)).length, 0);
    assert.equal((await generatedOn(bounded.id, addDays(d, 1))).length, 1);
    assert.equal((await generatedOn(bounded.id, addDays(d, 2))).length, 0, '晚于结束日期不生成');

    const archived = await create(svc, 'routines', { title: '已归档', rule: { type: 'daily' }, archived: true });
    assert.equal((await generatedOn(archived.id, d)).length, 0, '已归档不生成');

    const fresh = await create(svc, 'routines', { title: '刚创建', rule: { type: 'daily' } });
    assert.equal((await generatedOn(fresh.id, addDays(d, -1))).length, 0, '早于创建当天不生成');
    assert.equal((await generatedOn(fresh.id, d)).length, 1);

    const badDate = await call(svc, 'GET', '/api/todos?date=2026-13-40');
    assert.equal(badDate.status, 400);
  });

  test('weekly / weekdays / interval 的命中规则', async () => {
    const d = today();
    const target = addDays(d, 3);
    const weekly = await create(svc, 'routines', { title: '每周', rule: { type: 'weekly', days: [weekdayOf(target)] } });
    assert.equal((await generatedOn(weekly.id, target)).length, 1);
    assert.equal((await generatedOn(weekly.id, addDays(d, 4))).length, 0);
    assert.equal((await generatedOn(weekly.id, addDays(target, 7))).length, 1, '隔周同一天也命中');

    const weekdays = await create(svc, 'routines', { title: '工作日', rule: { type: 'weekdays' } });
    for (let i = 0; i < 7; i += 1) {
      const date = addDays(d, i);
      assert.equal((await generatedOn(weekdays.id, date)).length, weekdayOf(date) <= 5 ? 1 : 0, date);
    }

    const interval = await create(svc, 'routines', {
      title: '每三天', rule: { type: 'interval', interval: 3 }, startDate: d,
    });
    for (const offset of [0, 3, 6, 9]) {
      assert.equal((await generatedOn(interval.id, addDays(d, offset))).length, 1, `+${offset}天`);
    }
    for (const offset of [1, 2, 4, 5, 7, 8]) {
      assert.equal((await generatedOn(interval.id, addDays(d, offset))).length, 0, `+${offset}天`);
    }
    // 没有开始日期时以创建日为基准
    const fromCreated = await create(svc, 'routines', { title: '隔天', rule: { type: 'interval', interval: 2 } });
    assert.equal((await generatedOn(fromCreated.id, addDays(d, 2))).length, 1);
    assert.equal((await generatedOn(fromCreated.id, addDays(d, 1))).length, 0);
  });
});

// ---------------------------------------------------------------- 设置

describe('设置', () => {
  let svc;
  before(async () => { svc = await startTmp({ tag: 'settings' }); });

  test('部分更新：focus / todo 深合并，返回完整设置', async () => {
    const r = await call(svc, 'PATCH', '/api/settings', { theme: 'dark', focus: { work: 50 }, unknown: 1 });
    assert.equal(r.status, 200, r.text);
    const s = r.json.data;
    assert.equal(s.theme, 'dark');
    assert.equal(s.focus.work, 50);
    assert.equal(s.focus.shortBreak, 5, '深合并：没传的保留');
    assert.equal(s.focus.longBreak, 15);
    assert.equal(s.accent, 'indigo');
    assert.equal(s.todo.carryOver, 'ask');
    assert.equal(s.unknown, undefined);
    assert.deepEqual(Object.keys(s).sort(), Object.keys(DEFAULT_SETTINGS).sort());

    const r2 = await call(svc, 'PATCH', '/api/settings', {
      accent: 'rose', weekStart: 0, onboarded: true,
      focus: { work: 120, shortBreak: 60, longBreak: 60, longBreakEvery: 8, autoStartBreaks: true, autoStartFocus: true, sound: false },
      todo: { carryOver: 'never' },
    });
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.json.data, {
      theme: 'dark', accent: 'rose', weekStart: 0, onboarded: true,
      focus: {
        work: 120, shortBreak: 60, longBreak: 60, longBreakEvery: 8, autoStartBreaks: true, autoStartFocus: true, sound: false,
      },
      todo: { carryOver: 'never' },
    });
    // 与 /api/state 里的设置一致
    assert.deepEqual((await call(svc, 'GET', '/api/state')).json.data.settings, r2.json.data);
    for (const carryOver of ['ask', 'auto']) {
      assert.equal((await call(svc, 'PATCH', '/api/settings', { todo: { carryOver } })).json.data.todo.carryOver, carryOver);
    }
    assert.equal((await call(svc, 'PATCH', '/api/settings', { theme: 'light' })).status, 200);
    assert.equal((await call(svc, 'PATCH', '/api/settings', {})).status, 200);
  });

  test('非法取值 400，且不留下改了一半的设置', async () => {
    const snapshot = (await call(svc, 'GET', '/api/state')).json.data.settings;
    const bad = [
      { theme: 'neon' }, { theme: null }, { accent: 'pink' }, { accent: 'INDIGO' }, { weekStart: 2 }, { weekStart: '1' },
      { onboarded: 'yes' }, { focus: { work: 0 } }, { focus: { work: 121 } }, { focus: { work: 25.5 } }, { focus: { work: '30' } },
      { focus: { shortBreak: 61 } }, { focus: { shortBreak: 0 } }, { focus: { longBreak: 0 } }, { focus: { longBreak: 61 } },
      { focus: { longBreakEvery: 0 } }, { focus: { longBreakEvery: 9 } }, { focus: { autoStartBreaks: 'true' } },
      { focus: { autoStartFocus: 1 } }, { focus: { sound: 0 } }, { focus: 25 }, { todo: { carryOver: 'sometimes' } }, { todo: [] },
      { theme: 'system', focus: { work: 999 } }, 'not-an-object',
    ];
    for (const body of bad) {
      const r = await call(svc, 'PATCH', '/api/settings', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.ok, false);
      assert.match(r.json.error, /[\u4e00-\u9fa5]/, JSON.stringify(body));
    }
    assert.deepEqual((await call(svc, 'GET', '/api/state')).json.data.settings, snapshot);
  });
});

// ---------------------------------------------------------------- 导入导出 / 持久化 / 备份

describe('导出、导入、持久化与备份', () => {
  test('导出是完整数据的文件本体，带附件响应头', async () => {
    const svc = await startTmp({ tag: 'export' });
    await create(svc, 'tasks', { title: '导出任务', subtasks: [{ title: '子任务', done: true }] });
    await call(svc, 'PATCH', `/api/tasks/${(await list(svc, 'tasks'))[0].id}`, { status: 'done' });
    await call(svc, 'PATCH', '/api/settings', { accent: 'rose' });
    const r = await call(svc, 'GET', '/api/export');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition'), /^attachment; filename="anto-export-\d{4}-\d{2}-\d{2}\.json"$/);
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
    const exported = JSON.parse(r.text);
    assert.equal(exported.ok, undefined, '不是 ok 包装');
    assert.equal(exported.today, undefined);
    assert.deepEqual(Object.keys(exported).sort(), ['meta', 'settings', ...COLLECTIONS].sort());
    assert.equal(exported.meta.version, DB_VERSION);
    assert.equal(exported.tasks[0].title, '导出任务');
    assert.equal(exported.events.length, 2);
    assert.equal(exported.settings.accent, 'rose');
  });

  test('导入：校验 → 备份 → 整体替换 → 返回新状态；非法数据不改动现有库', async () => {
    const svc = await startTmp({ tag: 'import' });
    const exported = JSON.parse((await call(svc, 'GET', '/api/export')).text);
    await create(svc, 'tasks', { title: '导出之前就有的' });
    const note = await create(svc, 'notes', { title: '旧笔记', body: '旧正文' });
    await call(svc, 'PATCH', '/api/settings', { accent: 'rose', focus: { work: 50 } });
    await call(svc, 'PATCH', `/api/notes/${note.id}`, { pinned: true });
    const snapshot = JSON.parse((await call(svc, 'GET', '/api/export')).text);
    await create(svc, 'tasks', { title: '导出之后新增的' });
    await call(svc, 'PATCH', '/api/settings', { accent: 'green' });

    const imp = await call(svc, 'POST', '/api/import', snapshot);
    assert.equal(imp.status, 200, imp.text);
    assert.equal(imp.json.ok, true);
    const st = imp.json.data;
    assert.deepEqual(Object.keys(st).sort(), ['meta', 'settings', 'today', ...COLLECTIONS].sort());
    assert.deepEqual(st.tasks.map((t) => t.title), ['导出之前就有的']);
    assert.equal(st.settings.accent, 'rose');
    assert.equal(st.settings.focus.work, 50);
    assert.equal(st.settings.focus.shortBreak, 5);
    assert.equal(st.meta.version, DB_VERSION);
    assert.equal(st.today, today());
    // 新状态与重新读取一致
    assert.deepEqual((await call(svc, 'GET', '/api/state')).json.data, st);
    // 导入前备份已生成
    const backups = await fs.readdir(path.join(svc.dataDir, 'backups'));
    const preImport = backups.find((n) => /-pre-import\.json$/.test(n));
    assert.ok(preImport, `应有导入前备份：${backups}`);
    const preImportData = JSON.parse(await fs.readFile(path.join(svc.dataDir, 'backups', preImport), 'utf8'));
    assert.deepEqual(preImportData.tasks.map((t) => t.title).sort(), ['导出之前就有的', '导出之后新增的'], '备份的是导入前的库');

    for (const bad of [null, [], 'x', 7, { foo: 1 }, { meta: 1 }, { meta: {} }, { meta: {}, tasks: 'x' }, { meta: {}, projects: [], tasks: [null], todos: [], notes: [] }]) {
      const r = await call(svc, 'POST', '/api/import', bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.equal(r.json.ok, false);
      assert.match(r.json.error, /[\u4e00-\u9fa5]/);
    }
    assert.deepEqual((await call(svc, 'GET', '/api/state')).json.data, st, '非法导入不能改动现有数据');

    // 导入缺省集合与设置时补默认值
    const minimal = { meta: { version: 99 }, projects: [], tasks: [], todos: [], notes: [] };
    const r2 = await call(svc, 'POST', '/api/import', minimal);
    assert.equal(r2.status, 200, r2.text);
    assert.equal(r2.json.data.meta.version, DB_VERSION);
    for (const col of COLLECTIONS) assert.deepEqual(r2.json.data[col], []);
    assert.deepEqual(r2.json.data.settings, JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));

    // 导入结果已落盘
    await svc.service.close();
    const onDisk = JSON.parse(await fs.readFile(path.join(svc.dataDir, 'db.json'), 'utf8'));
    assert.deepEqual(onDisk.tasks, []);
    assert.equal(onDisk.meta.version, DB_VERSION);
  });

  test('写操作更新 updatedAt 与 meta.updatedAt', async () => {
    const svc = await startTmp({ tag: 'touch' });
    const first = (await call(svc, 'GET', '/api/state')).json.data;
    await new Promise((r) => setTimeout(r, 5));
    const t = await create(svc, 'tasks', { title: 'A' });
    const second = (await call(svc, 'GET', '/api/state')).json.data;
    assert.ok(second.meta.updatedAt > first.meta.updatedAt, 'meta.updatedAt 应更新');
    assert.equal(second.meta.createdAt, first.meta.createdAt);
    assert.equal(t.updatedAt, second.tasks.find((x) => x.id === t.id).updatedAt);
    await new Promise((r) => setTimeout(r, 5));
    const p = await call(svc, 'PATCH', `/api/tasks/${t.id}`, { title: 'B' });
    const third = (await call(svc, 'GET', '/api/state')).json.data;
    assert.ok(third.meta.updatedAt > second.meta.updatedAt);
    assert.ok(p.json.data.updatedAt > t.updatedAt);
  });

  test('flush 后 db.json 可被重新打开且数据一致（2 空格缩进）', async () => {
    const svc = await startTmp({ tag: 'flush' });
    await create(svc, 'projects', { name: 'P' });
    await create(svc, 'tasks', { title: '持久化任务', subtasks: [{ title: '子任务', done: true }] });
    await create(svc, 'todos', { title: '待办' });
    await create(svc, 'notes', { body: '# 笔记' });
    await call(svc, 'PATCH', '/api/settings', { theme: 'dark', focus: { work: 50 } });
    const before2 = (await call(svc, 'GET', '/api/state')).json.data;

    const text = await fs.readFile(path.join(svc.dataDir, 'db.json'), 'utf8');
    const onDiskBeforeFlush = JSON.parse(text);
    assert.ok(text.startsWith('{\n  "meta"'), '应以 2 空格缩进保存');
    await svc.service.close(); // close 内部会 flush

    const final = JSON.parse(await fs.readFile(path.join(svc.dataDir, 'db.json'), 'utf8'));
    const reopened = await openStore(svc.dataDir);
    const byId = (arr) => Object.fromEntries(arr.map((x) => [x.id, x]));
    for (const col of COLLECTIONS) {
      assert.deepEqual(byId(reopened.data[col]), byId(final[col]), col);
      assert.deepEqual(byId(reopened.data[col]), byId(before2[col]), col);
    }
    assert.deepEqual(reopened.data.settings, before2.settings);
    assert.equal(reopened.data.meta.version, DB_VERSION);
    assert.equal(reopened.data.meta.updatedAt, before2.meta.updatedAt);
    assert.equal(reopened.recoveredFrom, null);
    // close() 之前若还有未落盘的修改，close 之后必须在磁盘上
    assert.ok(Date.parse(final.meta.updatedAt) >= Date.parse(onDiskBeforeFlush.meta.updatedAt));
    assert.equal(final.tasks.length, 1);
  });

  test('每日备份：每个本地日期第一次保存前备份现有 db.json，同一天覆盖，只留 30 个', async () => {
    const svc = await startTmp({ tag: 'backup' });
    await create(svc, 'tasks', { title: 'A' });
    await svc.service.close();
    const backupDir = path.join(svc.dataDir, 'backups');
    const dayFile = path.join(backupDir, `db-${today()}.json`);
    assert.ok((await fs.stat(dayFile)).isFile(), '应生成今天的备份文件');
    // 备份的是"这次保存之前"的主文件
    assert.deepEqual(JSON.parse(await fs.readFile(dayFile, 'utf8')).tasks, []);

    // 同一天重启：新实例的第一次保存会用当前主文件覆盖今天的备份
    await boot(svc);
    await create(svc, 'tasks', { title: 'B' });
    await svc.service.close();
    assert.deepEqual(JSON.parse(await fs.readFile(dayFile, 'utf8')).tasks.map((t) => t.title), ['A']);
    const main = JSON.parse(await fs.readFile(path.join(svc.dataDir, 'db.json'), 'utf8'));
    assert.deepEqual(main.tasks.map((t) => t.title), ['A', 'B']);

    // 备份列表
    const store = await openStore(svc.dataDir);
    const backups = await store.listBackups();
    assert.equal(backups.length, 1);
    assert.equal(backups[0].name, `db-${today()}.json`);
    assert.equal(backups[0].kind, 'daily');
    assert.ok(backups[0].size > 0);
    assert.deepEqual(await store.listBackups(), await store.listBackups());

    // 只保留最新 30 个：造 35 个更早的每日备份，再触发一次备份
    const old = Array.from({ length: 35 }, (_, i) => `db-2000-01-${String(i + 1).padStart(2, '0')}.json`);
    for (const name of old) await fs.writeFile(path.join(backupDir, name), '{"meta":{"version":1}}');
    await boot(svc);
    await create(svc, 'tasks', { title: 'C' });
    await svc.service.close();
    const names = (await fs.readdir(backupDir)).filter((n) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
    assert.equal(names.length, 30);
    assert.equal(names.at(-1), `db-${today()}.json`);
    assert.ok(!names.includes(old[0]) && names.includes(old.at(-1)), '删的是最旧的');
  });

  test('导入前的备份也可以通过 store.backup 手动生成', async () => {
    const dir = path.join(TMP_ROOT, `manual-${crypto.randomBytes(6).toString('hex')}`);
    instances.push({ dir, service: null });
    await fs.mkdir(dir, { recursive: true });
    const store = await openStore(dir);
    store.data.tasks.push({ id: 't1', title: '手动备份' });
    store.touch();
    const info = await store.backup('import');
    assert.match(info.name, /^db-\d{4}-\d{2}-\d{2}-\d{6}-pre-import\.json$/);
    assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'backups', info.name), 'utf8')).tasks[0].title, '手动备份');
    await store.flush();
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'db.json'), 'utf8')).tasks.map((t) => t.title), ['手动备份']);
  });
});

// ---------------------------------------------------------------- 存储引擎容错

describe('存储引擎', () => {
  const dirs = [];
  const tmpDir = async (tag) => {
    const dir = path.join(TMP_ROOT, `${tag}-${crypto.randomBytes(6).toString('hex')}`);
    dirs.push(dir);
    await fs.mkdir(dir, { recursive: true });
    return dir;
  };
  after(async () => {
    for (const dir of dirs) await fs.rm(dir, { recursive: true, force: true });
  });

  const captureLog = async (run) => {
    const lines = [];
    const original = console.log;
    console.log = (...args) => lines.push(args.join(' '));
    try { return { value: await run(), lines }; } finally { console.log = original; }
  };

  test('db.json 缺失时创建默认空库', async () => {
    const dir = await tmpDir('missing');
    const store = await openStore(dir);
    assert.deepEqual(store.data.settings, JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
    for (const col of COLLECTIONS) assert.deepEqual(store.data[col], []);
    assert.equal(store.recoveredFrom, null);
    assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'db.json'), 'utf8')).meta.version, DB_VERSION);
  });

  test('db.json 损坏时从最新备份恢复并打印醒目警告', async () => {
    const dir = await tmpDir('corrupt');
    const store = await openStore(dir);
    store.data.tasks.push({ id: 'keep', title: '备份里的任务' });
    store.touch();
    await store.flush();
    await store.backup('manual');
    await fs.writeFile(path.join(dir, 'db.json'), '{ 这不是合法的 JSON');

    const { value: recovered, lines } = await captureLog(() => openStore(dir));
    assert.deepEqual(recovered.data.tasks.map((t) => t.id), ['keep'], '应恢复到备份内容');
    assert.match(recovered.recoveredFrom, /^db-.*-manual\.json$/);
    const warning = lines.join('\n');
    assert.match(warning, /已损坏/);
    assert.match(warning, /已从备份/);
    assert.match(warning, /^!{20,}$/m, '应有醒目的分隔线');
    assert.match(warning, /案头.*警告/, '应有明确的警告标识');
    assert.ok(!warning.includes(ROOT), '警告里不能出现本机绝对路径');
    // 损坏文件被另存，主文件已恢复为有效 JSON
    const names = await fs.readdir(path.join(dir, 'backups'));
    assert.ok(names.some((n) => /-corrupt\.json$/.test(n)));
    assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'db.json'), 'utf8')).tasks[0].id, 'keep');
  });

  test('结构损坏视为损坏；没有任何备份时新建空库', async () => {
    const dir = await tmpDir('nobackup');
    await fs.writeFile(path.join(dir, 'db.json'), JSON.stringify({ meta: {}, tasks: 'not-an-array' }));
    const { value: store, lines } = await captureLog(() => openStore(dir));
    assert.deepEqual(store.data.tasks, []);
    assert.equal(store.recoveredFrom, null);
    assert.match(lines.join('\n'), /新建空库/);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'db.json'), 'utf8')).tasks, []);
  });

  test('坏备份会被跳过，改用更早的可用备份', async () => {
    const dir = await tmpDir('fallback');
    const store = await openStore(dir);
    await fs.mkdir(path.join(dir, 'backups'), { recursive: true });
    await fs.writeFile(path.join(dir, 'backups', 'db-2000-01-01-000000-manual.json'), '{broken');
    await fs.writeFile(path.join(dir, 'backups', 'db-2000-01-02-000000-manual.json'), JSON.stringify({ meta: { version: 1 }, notes: [{ id: 'n1', title: '更早的备份' }] }));
    await fs.writeFile(path.join(dir, 'db.json'), '[]');
    const { value: recovered } = await captureLog(() => openStore(dir));
    assert.equal(recovered.recoveredFrom, 'db-2000-01-02-000000-manual.json');
    assert.deepEqual(recovered.data.notes.map((n) => n.id), ['n1']);
  });

  test('migrate：保证集合是数组、设置与默认值合并、版本号正确', async () => {
    const data = migrate({
      meta: { version: 0, createdAt: 'not-a-date' },
      settings: { focus: { work: 50 }, theme: 123, extra: 1 },
      tasks: [{ title: '缺 id' }, null, 'x'],
      todos: 'x',
      extra: 'ignored',
    });
    assert.equal(data.meta.version, DB_VERSION);
    assert.ok(Date.parse(data.meta.createdAt));
    assert.deepEqual(data.settings, { ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), focus: { ...DEFAULT_SETTINGS.focus, work: 50 } });
    assert.deepEqual(data.tasks.map((t) => t.title), ['缺 id']);
    assert.match(data.tasks[0].id, UUID_RE);
    for (const col of COLLECTIONS) assert.ok(Array.isArray(data[col]), col);
    assert.equal(data.extra, undefined);
    assert.deepEqual(migrate(null).tasks, []);
  });
});

// ---------------------------------------------------------------- 示例数据

describe('示例数据', () => {
  test('仅空库可用：成功时返回与 /api/state 同形的数据，非空时 409', async () => {
    const svc = await startTmp({ tag: 'seed' });
    const r = await call(svc, 'POST', '/api/seed', {});
    assert.equal(r.status, 200, r.text);
    const s = r.json.data;
    assert.deepEqual(Object.keys(s).sort(), ['meta', 'settings', 'today', ...COLLECTIONS].sort());
    assert.equal(s.meta.version, DB_VERSION);
    assert.equal(s.today, today());
    assert.deepEqual(s, (await call(svc, 'GET', '/api/state')).json.data);

    // 结构要满足说明里的数量
    assert.equal(s.projects.length, 3);
    assert.equal(new Set(s.projects.map((p) => p.color)).size, 3, '项目颜色各不相同');
    assert.ok(s.tasks.length >= 13 && s.tasks.length <= 15, `任务数量 ${s.tasks.length}`);
    assert.deepEqual(new Set(s.tasks.map((t) => t.status)), new Set(['todo', 'doing', 'done']));
    assert.deepEqual(new Set(s.tasks.map((t) => t.priority)), new Set(['none', 'high', 'medium', 'low']));
    assert.ok(s.tasks.some((t) => t.tags.length === 0) && s.tasks.some((t) => t.tags.length === 1) && s.tasks.some((t) => t.tags.length > 1));
    assert.ok(s.tasks.filter((t) => t.subtasks.length > 0).length >= 3, '至少 3 条带子任务');
    assert.ok(s.tasks.filter((t) => t.desc.trim()).length >= 4, '至少 4 条带描述');
    assert.ok(s.tasks.some((t) => /^#{1,6} |\d\. |- \[/.test(t.desc.trim())), '描述应为 Markdown');
    const dueOffsets = s.tasks.map((t) => t.due);
    assert.ok(dueOffsets.includes(null), '应有无日期的任务');
    for (const due of dueOffsets.filter(Boolean)) assert.match(due, DATE_RE);
    assert.ok(dueOffsets.includes(today()) && dueOffsets.includes(addDays(today(), 1)), '应有今天、明天到期的任务');
    assert.ok(dueOffsets.some((d) => d < today()), '应有逾期任务');
    assert.ok(dueOffsets.some((d) => d > addDays(today(), 1) && d <= addDays(today(), 4)), '应有未来几天到期');
    assert.ok(dueOffsets.some((d) => d > addDays(today(), 7)), '应有更晚到期');
    for (const t of s.tasks) {
      assert.ok(t.title && t.id && Date.parse(t.createdAt));
      assert.equal(t.status === 'done', Boolean(t.completedAt), 'done 的任务要有 completedAt');
      if (t.dueTime) assert.match(t.dueTime, /^\d{2}:\d{2}$/);
    }
    assert.deepEqual(s.routines.map((x) => x.rule.type).sort(), ['daily', 'weekdays', 'weekly']);
    assert.ok(s.routines.every((x) => !x.archived && x.title));

    const active = s.todos.filter((t) => !t.deletedAt);
    const on = (date) => active.filter((t) => t.date === date);
    const todayTodos = on(today());
    assert.equal(todayTodos.length, 5, `今天应有 5 条待办，实际 ${todayTodos.length}`);
    assert.equal(todayTodos.filter((t) => t.done).length, 2);
    assert.ok(todayTodos.filter((t) => t.done).every((t) => Date.parse(t.doneAt)));
    assert.equal(on(addDays(today(), -1)).length, 3);
    assert.equal(on(addDays(today(), -1)).filter((t) => !t.done).length, 1, '昨天有 1 条未完成用来演示顺延');
    assert.equal(on(addDays(today(), -2)).length, 2);
    assert.ok(on(addDays(today(), -2)).every((t) => t.done));

    assert.equal(s.notebooks.length, 2);
    assert.ok(s.notes.length >= 7 && s.notes.length <= 9, `笔记数量 ${s.notes.length}`);
    assert.equal(s.notes.filter((n) => n.pinned).length, 1, '应有 1 篇置顶');
    assert.ok(s.notes.every((n) => n.title && n.body));
    const allBodies = s.notes.map((n) => n.body).join('\n');
    for (const [label, pattern] of [
      ['标题', /^#{1,6} /m], ['列表', /^[-*] /m], ['任务列表', /^- \[[ xX]\] /m], ['表格', /^\|.*\|$/m],
      ['代码块', /^```/m], ['引用', /^> /m], ['有序列表', /^\d+\. /m],
    ]) {
      assert.ok(pattern.test(allBodies), `笔记应包含 ${label}`);
    }

    assert.equal(s.sessions.length, 2);
    assert.ok(s.sessions.every((x) => ['focus', 'break'].includes(x.kind) && Date.parse(x.start) && Date.parse(x.end) && x.minutes > 0));
    assert.ok(s.events.length >= 12, `完成事件数量 ${s.events.length}`);
    assert.ok(s.events.every((e) => ['task', 'todo', 'subtask'].includes(e.kind) && e.refId && e.title && Date.parse(e.at)));
    const oldest = Math.min(...s.events.map((e) => Date.parse(e.at)));
    const newest = Math.max(...s.events.map((e) => Date.parse(e.at)));
    assert.ok(Date.now() - oldest <= 8 * 86400000, '事件分布在最近 7 天');
    assert.ok(newest <= Date.now() + 1000, '不能有未来的事件');
    const perDay = new Set(s.events.map((e) => localDateKey(new Date(e.at))));
    assert.ok(perDay.size >= 5, `事件应分布在多天（${perDay.size}）`);
    const refIds = new Set([...s.tasks, ...s.todos].map((x) => x.id));
    assert.ok(s.events.every((e) => refIds.has(e.refId)), '事件应引用存在的条目');

    // 再取 state 不会重复生成日常待办；再次 seed 返回 409
    const again = (await call(svc, 'GET', '/api/state')).json.data;
    assert.equal(again.todos.length, s.todos.length);
    const conflict = await call(svc, 'POST', '/api/seed', {});
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.ok, false);
    assert.match(conflict.json.error, /[\u4e00-\u9fa5]/);
    assert.equal((await call(svc, 'GET', '/api/state')).json.data.tasks.length, s.tasks.length, '409 不能改动数据');
  });

  test('任何一个集合非空就不能 seed', async () => {
    for (const [col, body] of [
      ['tasks', { title: 'x' }], ['notes', { body: 'x' }], ['todos', { title: 'x' }], ['projects', { name: 'x' }], ['routines', { title: 'x' }],
    ]) {
      const svc = await startTmp({ tag: `seed-${col}` });
      await create(svc, col, body);
      const r = await call(svc, 'POST', '/api/seed', {});
      assert.equal(r.status, 409, col);
      assert.equal((await list(svc, col)).length, 1, col);
    }
  });

  test('seed 保留用户已经改过的设置', async () => {
    const svc = await startTmp({ tag: 'seed-settings' });
    await call(svc, 'PATCH', '/api/settings', { theme: 'dark', onboarded: true });
    const r = await call(svc, 'POST', '/api/seed', {});
    assert.equal(r.json.data.settings.theme, 'dark');
    assert.equal(r.json.data.settings.onboarded, true);
  });
});

// ---------------------------------------------------------------- 静态文件

describe('静态文件', () => {
  let svc;
  before(async () => { svc = await startTmp({ tag: 'static' }); });

  test('/ 返回 index.html，并带安全响应头', async () => {
    const r = await rawRequest(svc.port, '/');
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /^text\/html/);
    assert.ok(r.text.includes(INDEX_MARKER));
    assert.equal(r.headers['cache-control'], 'no-cache');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(Number(r.headers['content-length']), Buffer.byteLength(r.text));
    assert.equal(r.headers['access-control-allow-origin'], undefined);
    const head = await rawRequest(svc.port, '/', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.text, '');
  });

  test('无扩展名的路径回退到 index.html；静态资源带正确的 MIME', async () => {
    for (const p of ['/tasks/abc', '/notes', '/some/deep/route/', '/index']) {
      const r = await rawRequest(svc.port, p);
      assert.equal(r.status, 200, p);
      assert.ok(r.text.includes(INDEX_MARKER), p);
      assert.match(r.headers['content-type'], /^text\/html/);
    }
    const js = await rawRequest(svc.port, '/app.js');
    assert.equal(js.status, 200);
    assert.match(js.headers['content-type'], /^text\/javascript/);
    assert.ok(js.text.includes('APP_JS_MARKER'));
    assert.match((await rawRequest(svc.port, '/style.css')).headers['content-type'], /^text\/css/);
    assert.match((await rawRequest(svc.port, '/assets/logo.svg')).headers['content-type'], /^image\/svg\+xml/);
    assert.equal((await rawRequest(svc.port, '/missing.js')).status, 404);
    // 名字像文件、实际是目录的路径不会当作页面路由回退，而是 404
    await fs.mkdir(path.join(svc.publicDir, 'bundle.js'));
    assert.equal((await rawRequest(svc.port, '/bundle.js')).status, 404, '目录不对外提供');
    assert.equal((await rawRequest(svc.port, '/', { method: 'POST', headers: { 'Content-Length': 0 } })).status, 405);
  });

  test('路径穿越被拦截，读不到 public 之外与隐藏文件', async () => {
    await fs.writeFile(path.join(svc.dir, 'secret.txt'), SECRET);
    for (const p of [
      '/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '/%5c..%5csecret.txt',
      '/..\\secret.txt', '/sub/../../secret.txt', '/%252e%252e/secret.txt', '/assets/../../secret.txt',
      '/./../secret.txt', '/%2e%2e%2fsecret.txt',
    ]) {
      const r = await rawRequest(svc.port, p);
      assert.ok([403, 404].includes(r.status), `${p} → ${r.status}`);
      assert.ok(!r.text.includes(SECRET), `${p} 泄露了目录外文件`);
    }
    assert.equal((await rawRequest(svc.port, '/%E0%A4%A')).status, 400, '非法编码');
    assert.equal((await rawRequest(svc.port, '/.hidden')).status, 403, '隐藏文件不对外提供');
    // 指向目录外的软链接同样挡住
    await fs.symlink(path.join(svc.dir, 'secret.txt'), path.join(svc.publicDir, 'link.txt'));
    const link = await rawRequest(svc.port, '/link.txt');
    assert.equal(link.status, 403);
    assert.ok(!link.text.includes(SECRET));
    // 正常文件不受影响
    assert.ok((await rawRequest(svc.port, '/app.js')).text.includes('APP_JS_MARKER'));
  });

  test('静态目录不存在时 / 返回 404，接口仍可用', async () => {
    const bare = await startTmp({ tag: 'nopublic', publicFiles: null });
    assert.equal((await rawRequest(bare.port, '/')).status, 404);
    assert.equal((await rawRequest(bare.port, '/anything')).status, 404);
    assert.equal((await call(bare, 'GET', '/api/health')).status, 200);
  });
});

// ---------------------------------------------------------------- 启动参数

describe('startServer', () => {
  test('返回的地址可访问，close 后端口释放且可重复调用', async () => {
    const svc = await startTmp({ tag: 'lifecycle' });
    assert.match(svc.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal(Number(svc.url.split(':').pop()), svc.port);
    assert.equal((await fetch(`${svc.url}/api/health`)).status, 200);
    await svc.service.close();
    await svc.service.close();
    await assert.rejects(fetch(`${svc.url}/api/health`));
    // startServer 的 url 与 "/api/.." 直接拼接可用（尾斜杠拼接也能用）
    const again = await startServer({ port: 0, dataDir: path.join(svc.dir, 'again'), publicDir: svc.publicDir });
    try {
      assert.equal((await fetch(`${again.url}/api/health`)).status, 200);
      assert.equal((await fetch(`${again.url}//api/health`)).status, 200);
    } finally {
      await again.close();
    }
    await fs.rm(path.join(svc.dir, 'again'), { recursive: true, force: true });
  });

  test('端口被占用时自动向后尝试', async () => {
    const blocker = http.createServer();
    await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const { port } = blocker.address();
    const dir = path.join(TMP_ROOT, `retry-${crypto.randomBytes(6).toString('hex')}`);
    try {
      const svc = await startServer({ port, dataDir: dir, publicDir: path.join(dir, 'none') });
      try {
        assert.equal(svc.port, port + 1);
        assert.equal(svc.portAttempts, 1);
        assert.equal((await fetch(`${svc.url}/api/health`)).status, 200);
      } finally {
        await svc.close();
      }
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
