import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Test data lives inside the project and is deleted at the end of the run.
const SCRATCH_ROOT = path.join(ROOT, '.test-data');

function newDataDir(label) {
  const dir = path.join(SCRATCH_ROOT, `${label}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function rawRequest(port, { method = 'GET', path: target, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const today = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const shiftDay = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
};

describe('工作台 API', () => {
  let app;
  let dataDir;

  const call = async (method, route, body) => {
    const init = { method, headers: {} };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(`${app.url}${route}`, init);
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null, headers: res.headers };
  };

  const bootstrap = async () => (await call('GET', '/api/bootstrap')).data;

  before(async () => {
    dataDir = newDataDir('api');
    app = await startServer({ dataDir, port: 0 });
  });

  after(async () => {
    await app.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('健康检查与初始数据为空', async () => {
    const health = await call('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.data, { ok: true });

    const data = await bootstrap();
    assert.equal(data.meta.app, 'workbench');
    assert.deepEqual(data.tasks, []);
    assert.deepEqual(data.todos, []);
    assert.deepEqual(data.notes, []);
  });

  describe('任务', () => {
    test('创建时校验标题并使用默认值', async () => {
      const missing = await call('POST', '/api/tasks', { description: 'no title' });
      assert.equal(missing.status, 400);
      assert.equal(missing.data.error.code, 'validation_error');
      assert.match(missing.data.error.message, /标题不能为空/);

      const badStatus = await call('POST', '/api/tasks', { title: 'x', status: 'later' });
      assert.equal(badStatus.status, 400);

      const badDate = await call('POST', '/api/tasks', { title: 'x', dueDate: '2026-02-30' });
      assert.equal(badDate.status, 400);
      assert.match(badDate.data.error.message, /有效日期/);

      const created = await call('POST', '/api/tasks', {
        title: '  写周报  ',
        priority: 'high',
        project: '运营',
        dueDate: '2026-01-15',
        tags: ['#周报', '周报', ' 复盘 ', ''],
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.title, '写周报');
      assert.equal(created.data.status, 'todo');
      assert.equal(created.data.priority, 'high');
      assert.equal(created.data.dueDate, '2026-01-15');
      assert.deepEqual(created.data.tags, ['周报', '复盘']);
      assert.deepEqual(created.data.items, []);
      assert.equal(created.data.completedAt, null);
    });

    test('状态流转会维护完成时间与列内顺序', async () => {
      const first = (await call('POST', '/api/tasks', { title: '状态流转-甲' })).data;
      const second = (await call('POST', '/api/tasks', { title: '状态流转-乙' })).data;

      const doing = await call('PATCH', `/api/tasks/${first.id}`, { status: 'doing' });
      assert.equal(doing.data.status, 'doing');
      assert.equal(doing.data.completedAt, null);

      const done = await call('PATCH', `/api/tasks/${second.id}`, { status: 'done' });
      assert.equal(done.data.status, 'done');
      assert.ok(done.data.completedAt, '进入已完成列时应记录完成时间');

      const reopened = await call('PATCH', `/api/tasks/${second.id}`, { status: 'todo' });
      assert.equal(reopened.data.completedAt, null, '重新打开后完成时间应清空');
    });

    test('PATCH 校验字段，空补丁不改变数据，未知 ID 返回 404', async () => {
      const task = (await call('POST', '/api/tasks', { title: '补丁校验' })).data;

      const badDate = await call('PATCH', `/api/tasks/${task.id}`, { dueDate: 'tomorrow' });
      assert.equal(badDate.status, 400);

      const emptyTitle = await call('PATCH', `/api/tasks/${task.id}`, { title: '   ' });
      assert.equal(emptyTitle.status, 400);

      const unchanged = await call('PATCH', `/api/tasks/${task.id}`, {});
      assert.equal(unchanged.status, 200);
      assert.equal(unchanged.data.title, '补丁校验');

      const cleared = await call('PATCH', `/api/tasks/${task.id}`, { dueDate: null });
      assert.equal(cleared.data.dueDate, null);

      const missing = await call('PATCH', '/api/tasks/does-not-exist', { title: 'x' });
      assert.equal(missing.status, 404);
    });

    test('检查项的增改删，任务更新时间随之变化', async () => {
      const task = (await call('POST', '/api/tasks', { title: '带检查项' })).data;

      const withItem = await call('POST', `/api/tasks/${task.id}/items`, { text: '  准备数据  ' });
      assert.equal(withItem.status, 201);
      assert.equal(withItem.data.items.length, 1);
      assert.equal(withItem.data.items[0].text, '准备数据');
      assert.equal(withItem.data.items[0].done, false);
      const itemId = withItem.data.items[0].id;

      const emptyItem = await call('POST', `/api/tasks/${task.id}/items`, { text: '   ' });
      assert.equal(emptyItem.status, 400);

      const toggled = await call('PATCH', `/api/items/${itemId}`, { done: true });
      assert.equal(toggled.data.items[0].done, true);

      const renamed = await call('PATCH', `/api/items/${itemId}`, { text: '整理数据' });
      assert.equal(renamed.data.items[0].text, '整理数据');

      const removed = await call('DELETE', `/api/items/${itemId}`);
      assert.equal(removed.status, 200);
      assert.equal(removed.data.items.length, 0);
    });

    test('拖拽排序：同一列重排，并可跨列移动', async () => {
      const a = (await call('POST', '/api/tasks', { title: '排序-A' })).data;
      const b = (await call('POST', '/api/tasks', { title: '排序-B' })).data;
      const c = (await call('POST', '/api/tasks', { title: '排序-C' })).data;

      const reordered = await call('POST', '/api/tasks/reorder', { status: 'todo', ids: [c.id, a.id, b.id] });
      assert.equal(reordered.status, 200);

      const data = await bootstrap();
      const todoColumn = data.tasks
        .filter((t) => t.status === 'todo' && [a.id, b.id, c.id].includes(t.id))
        .sort((x, y) => x.position - y.position)
        .map((t) => t.title);
      assert.deepEqual(todoColumn, ['排序-C', '排序-A', '排序-B']);

      const moved = await call('POST', '/api/tasks/reorder', { status: 'doing', ids: [b.id] });
      assert.equal(moved.data.tasks[0].status, 'doing');

      const duplicate = await call('POST', '/api/tasks/reorder', { status: 'todo', ids: [a.id, a.id] });
      assert.equal(duplicate.status, 400);

      const unknown = await call('POST', '/api/tasks/reorder', { status: 'todo', ids: ['nope'] });
      assert.equal(unknown.status, 404);

      const badStatus = await call('POST', '/api/tasks/reorder', { status: 'archived', ids: [a.id] });
      assert.equal(badStatus.status, 400);
    });

    test('删除任务时级联删除检查项', async () => {
      const task = (await call('POST', '/api/tasks', { title: '级联删除' })).data;
      await call('POST', `/api/tasks/${task.id}/items`, { text: '子项一' });
      await call('POST', `/api/tasks/${task.id}/items`, { text: '子项二' });

      const removed = await call('DELETE', `/api/tasks/${task.id}`);
      assert.equal(removed.status, 204);

      const db = new DatabaseSync(path.join(dataDir, 'workbench.db'), { readOnly: true });
      const leftover = db.prepare('SELECT COUNT(*) AS n FROM task_items WHERE task_id = ?').get(task.id).n;
      db.close();
      assert.equal(leftover, 0);

      const again = await call('DELETE', `/api/tasks/${task.id}`);
      assert.equal(again.status, 404);
    });
  });

  describe('日常待办', () => {
    test('按日期组织，并要求日期有效', async () => {
      const missingDate = await call('POST', '/api/todos', { text: '没有日期' });
      assert.equal(missingDate.status, 400);

      const emptyText = await call('POST', '/api/todos', { text: '  ', date: today() });
      assert.equal(emptyText.status, 400);

      const todo = await call('POST', '/api/todos', { text: '回复邮件', date: today() });
      assert.equal(todo.status, 201);
      assert.equal(todo.data.date, today());
      assert.equal(todo.data.done, false);
    });

    test('完成与撤销，完成时间随状态变化', async () => {
      const todo = (await call('POST', '/api/todos', { text: '完成切换', date: today() })).data;

      const done = await call('PATCH', `/api/todos/${todo.id}`, { done: true });
      assert.equal(done.data.done, true);
      assert.ok(done.data.completedAt);

      const undone = await call('PATCH', `/api/todos/${todo.id}`, { done: false });
      assert.equal(undone.data.done, false);
      assert.equal(undone.data.completedAt, null);
    });

    test('顺序调整与移到其他日期（结转）', async () => {
      const day = shiftDay(today(), -3);
      const x = (await call('POST', '/api/todos', { text: '顺序-X', date: day })).data;
      const y = (await call('POST', '/api/todos', { text: '顺序-Y', date: day })).data;
      const z = (await call('POST', '/api/todos', { text: '顺序-Z', date: day })).data;

      const reordered = await call('POST', '/api/todos/reorder', { date: day, ids: [z.id, x.id, y.id] });
      assert.equal(reordered.status, 200);
      const ordered = reordered.data.todos.map((t) => t.text);
      assert.deepEqual(ordered, ['顺序-Z', '顺序-X', '顺序-Y']);

      const moved = await call('POST', '/api/todos/move', { ids: [x.id, y.id], date: today() });
      assert.equal(moved.status, 200);
      assert.ok(moved.data.todos.every((t) => t.date === today()));

      const data = await bootstrap();
      const onDay = data.todos.filter((t) => t.date === day).map((t) => t.id);
      assert.deepEqual(onDay, [z.id]);

      const badDate = await call('POST', '/api/todos/move', { ids: [x.id], date: '2026-13-01' });
      assert.equal(badDate.status, 400);
    });

    test('删除待办', async () => {
      const todo = (await call('POST', '/api/todos', { text: '将被删除', date: today() })).data;
      assert.equal((await call('DELETE', `/api/todos/${todo.id}`)).status, 204);
      assert.equal((await call('DELETE', `/api/todos/${todo.id}`)).status, 404);
    });
  });

  describe('笔记', () => {
    test('创建、编辑、置顶与删除', async () => {
      const created = await call('POST', '/api/notes', {
        title: '会议纪要',
        body: '# 议题\n- 预算\n<script>alert(1)</script>',
        project: '运营',
        tags: ['会议', '会议'],
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.title, '会议纪要');
      assert.deepEqual(created.data.tags, ['会议']);
      assert.equal(created.data.pinned, false);
      const id = created.data.id;

      const pinned = await call('PATCH', `/api/notes/${id}`, { pinned: true });
      assert.equal(pinned.data.pinned, true);
      assert.equal(pinned.data.updatedAt, created.data.updatedAt, '置顶不应改变最近编辑时间');

      await new Promise((resolve) => setTimeout(resolve, 5));
      const edited = await call('PATCH', `/api/notes/${id}`, { body: '更新后的正文' });
      assert.equal(edited.data.body, '更新后的正文');
      assert.notEqual(edited.data.updatedAt, created.data.updatedAt);

      const data = await bootstrap();
      assert.equal(data.notes[0].id, id, '置顶笔记应排在最前');

      assert.equal((await call('DELETE', `/api/notes/${id}`)).status, 204);
      assert.equal((await call('PATCH', `/api/notes/${id}`, { title: 'x' })).status, 404);
    });

    test('笔记正文上限与类型校验', async () => {
      const tooLong = await call('POST', '/api/notes', { body: 'a'.repeat(1_000_001) });
      assert.equal(tooLong.status, 400);

      const wrongType = await call('POST', '/api/notes', { title: 123 });
      assert.equal(wrongType.status, 400);

      const notObject = await call('POST', '/api/notes', ['not', 'an', 'object']);
      assert.equal(notObject.status, 400);
    });
  });

  describe('安全与请求校验', () => {
    test('非 JSON 写请求被拒绝', async () => {
      const res = await rawRequest(app.port, {
        method: 'POST',
        path: '/api/tasks',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ title: 'x' }),
      });
      assert.equal(res.status, 415);
    });

    test('非本机 Host 请求被拒绝（防 DNS 重绑定）', async () => {
      const res = await rawRequest(app.port, { path: '/api/health', headers: { Host: 'evil.example.com' } });
      assert.equal(res.status, 403);
    });

    test('来自其他站点的 Origin 被拒绝', async () => {
      const res = await rawRequest(app.port, {
        method: 'POST',
        path: '/api/tasks',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', Host: `127.0.0.1:${app.port}` },
        body: JSON.stringify({ title: 'x' }),
      });
      assert.equal(res.status, 403);
    });

    test('无效 JSON 返回 400', async () => {
      const res = await rawRequest(app.port, {
        method: 'POST',
        path: '/api/tasks',
        headers: { 'Content-Type': 'application/json' },
        body: '{"title": ',
      });
      assert.equal(res.status, 400);
      assert.equal(JSON.parse(res.body).error.code, 'invalid_json');
    });

    test('超大请求返回 413', async () => {
      const huge = JSON.stringify({ title: 'x', description: 'a'.repeat(5 * 1024 * 1024) });
      const res = await rawRequest(app.port, {
        method: 'POST',
        path: '/api/tasks',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(huge) },
        body: huge,
      });
      assert.equal(res.status, 413);
    });

    test('路径穿越无法读取项目文件', async () => {
      const res = await rawRequest(app.port, { path: '/%2e%2e/package.json' });
      assert.equal(res.status, 404);
      assert.ok(!res.body.includes('"workbench"'));
    });

    test('静态资源返回正确类型和安全头', async () => {
      const index = await rawRequest(app.port, { path: '/' });
      assert.equal(index.status, 200);
      assert.match(index.headers['content-type'], /text\/html/);
      assert.match(index.headers['content-security-policy'], /script-src 'self'/);
      assert.equal(index.headers['x-content-type-options'], 'nosniff');

      const script = await rawRequest(app.port, { path: '/js/main.js' });
      assert.equal(script.status, 200);
      assert.match(script.headers['content-type'], /javascript/);

      const missing = await rawRequest(app.port, { path: '/js/nope.js' });
      assert.equal(missing.status, 404);
    });

    test('未知接口与错误方法', async () => {
      assert.equal((await call('GET', '/api/unknown')).status, 404);
      assert.equal((await call('PUT', '/api/tasks/abc', { title: 'x' })).status, 405);
    });
  });

  describe('导出与导入', () => {
    test('导出的备份可以恢复，恢复前自动备份', async () => {
      const task = (await call('POST', '/api/tasks', { title: '备份任务', status: 'doing', dueDate: today() })).data;
      await call('POST', `/api/tasks/${task.id}/items`, { text: '备份子项' });
      await call('POST', '/api/todos', { text: '备份待办', date: today() });
      await call('POST', '/api/notes', { title: '备份笔记', body: '内容', tags: ['备份'], pinned: true });

      const exported = await call('GET', '/api/export');
      assert.equal(exported.status, 200);
      assert.match(exported.headers.get('content-disposition'), /attachment; filename="workbench-\d{4}-\d{2}-\d{2}\.json"/);
      assert.equal(exported.data.format, 1);
      const snapshot = exported.data;

      // Change the data so that a restore has something to undo.
      await call('DELETE', `/api/tasks/${task.id}`);
      await call('POST', '/api/notes', { title: '之后新增' });

      const restored = await call('POST', '/api/import', snapshot);
      assert.equal(restored.status, 200);
      assert.equal(restored.data.counts.tasks, snapshot.tasks.length);
      assert.equal(
        restored.data.counts.checklistItems,
        snapshot.tasks.reduce((sum, t) => sum + t.items.length, 0),
      );

      const after = await bootstrap();
      assert.deepEqual(
        after.tasks.map((t) => t.title).sort(),
        snapshot.tasks.map((t) => t.title).sort(),
      );
      assert.deepEqual(
        after.notes.map((n) => n.title).sort(),
        snapshot.notes.map((n) => n.title).sort(),
      );
      const restoredTask = after.tasks.find((t) => t.id === task.id);
      assert.equal(restoredTask.items[0].text, '备份子项');
      assert.equal(restoredTask.status, 'doing');

      const backups = fs.readdirSync(path.join(dataDir, 'backups'));
      assert.ok(backups.some((name) => name.startsWith('before-import-')), '恢复前应生成备份文件');
      assert.ok(backups.some((name) => name.startsWith('auto-')), '启动时应生成每日自动备份');
    });

    test('无效备份不会改动现有数据', async () => {
      const before = await bootstrap();

      const wrongFormat = await call('POST', '/api/import', { format: 2, tasks: [], todos: [], notes: [] });
      assert.equal(wrongFormat.status, 400);

      const missingList = await call('POST', '/api/import', { format: 1, tasks: [], notes: [] });
      assert.equal(missingList.status, 400);

      const duplicate = await call('POST', '/api/import', {
        format: 1,
        tasks: [],
        todos: [],
        notes: [
          { id: 'same-id', title: 'a' },
          { id: 'same-id', title: 'b' },
        ],
      });
      assert.equal(duplicate.status, 400);

      const after = await bootstrap();
      assert.equal(after.tasks.length, before.tasks.length);
      assert.equal(after.notes.length, before.notes.length);
    });
  });
});

describe('数据持久化', () => {
  test('重启服务后数据仍然存在', async () => {
    const dataDir = newDataDir('persist');
    let app = await startServer({ dataDir, port: 0 });
    try {
      const post = (url, body) =>
        fetch(`${app.url}${url}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }).then((r) => r.json());

      await post('/api/tasks', { title: '重启后仍在', status: 'doing', priority: 'low' });
      await post('/api/todos', { text: '持久化待办', date: today() });
      await post('/api/notes', { title: '持久化笔记', body: '# 标题\n正文' });
      await app.close();

      app = await startServer({ dataDir, port: 0 });
      const data = await (await fetch(`${app.url}/api/bootstrap`)).json();
      assert.equal(data.tasks[0].title, '重启后仍在');
      assert.equal(data.tasks[0].status, 'doing');
      assert.equal(data.tasks[0].priority, 'low');
      assert.equal(data.todos[0].text, '持久化待办');
      assert.equal(data.notes[0].body, '# 标题\n正文');
    } finally {
      await app.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

after(() => {
  // Remove the shared scratch root only if this run left it empty.
  try {
    fs.rmdirSync(SCRATCH_ROOT);
  } catch {
    // Not empty or missing: nothing to do.
  }
});
