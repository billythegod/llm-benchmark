// 后端接口与持久化测试：node --test tests/api.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = mkdtempSync(path.join(tmpdir(), 'workbench-test-'));
const DB = path.join(TMP, 'test.db');
const PORT = 4900 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;

let child = null;

async function waitForHealth(base, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('服务未在超时时间内启动');
}

function startServer(dbPath, port) {
  const proc = spawn(process.execPath, ['server/index.js', `--port=${port}`, `--db=${dbPath}`, '--no-open'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WORKBENCH_NO_OPEN: '1' },
  });
  proc.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  return proc;
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function api(method, urlPath, body, headers = {}) {
  const init = { method, headers: { ...headers } };
  if (method !== 'GET' && method !== 'HEAD') {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body ?? {});
  }
  const res = await fetch(`${BASE}${urlPath}`, init);
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, data, res };
}

const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

before(async () => {
  child = startServer(DB, PORT);
  await waitForHealth(BASE);
});

after(async () => {
  await stopServer(child);
  rmSync(TMP, { recursive: true, force: true });
});

test('首次启动写入引导数据，且结构完整', async () => {
  const { status, data } = await api('GET', '/api/bootstrap');
  assert.equal(status, 200);
  assert.ok(data.projects.length >= 2);
  assert.ok(data.tasks.length >= 4);
  assert.equal(data.notes.length, 1);
  assert.equal(data.habits.length, 3);
  assert.ok(data.tasks.some((t) => t.parentId !== null), '应存在子任务');
  for (const task of data.tasks) {
    for (const key of ['id', 'title', 'status', 'priority', 'sortOrder', 'createdAt', 'updatedAt', 'tagIds']) {
      assert.ok(key in task, `任务缺少字段 ${key}`);
    }
  }
});

test('创建任务：完整字段与校验', async () => {
  const project = (await api('GET', '/api/projects')).data[0];
  const tag = (await api('GET', '/api/tags')).data[0];
  const created = await api('POST', '/api/tasks', {
    title: '  写测试  ',
    notes: '备注',
    priority: 3,
    dueDate: '2026-12-31',
    scheduledDate: today,
    startTime: '09:30',
    estimateMinutes: 45,
    projectId: project.id,
    recurrence: 'weekly',
    tagIds: [tag.id],
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.title, '写测试');
  assert.equal(created.data.priority, 3);
  assert.equal(created.data.startTime, '09:30');
  assert.equal(created.data.estimateMinutes, 45);
  assert.equal(created.data.projectId, project.id);
  assert.equal(created.data.recurrence, 'weekly');
  assert.deepEqual(created.data.tagIds, [tag.id]);
  assert.equal(created.data.status, 'todo');
  assert.equal(created.data.completedAt, null);

  const bad = [
    [{}, '缺少标题'],
    [{ title: '   ' }, '空标题'],
    [{ title: 'x', dueDate: '2026/1/1' }, '日期格式'],
    [{ title: 'x', startTime: '25:00' }, '时间格式'],
    [{ title: 'x', status: 'nope' }, '状态'],
    [{ title: 'x', priority: 9 }, '优先级'],
    [{ title: 'x', projectId: 'missing' }, '项目不存在'],
    [{ title: 'x', tagIds: ['missing'] }, '标签不存在'],
    [{ title: 'x', recurrence: 'hourly' }, '重复规则'],
    [{ title: 'x', estimateMinutes: -5 }, '时长'],
  ];
  for (const [payload, label] of bad) {
    const res = await api('POST', '/api/tasks', payload);
    assert.equal(res.status, 400, `${label} 应返回 400`);
    assert.ok(typeof res.data.error === 'string');
  }
});

test('更新任务：状态切换维护完成时间', async () => {
  const { data: task } = await api('POST', '/api/tasks', { title: '状态测试' });
  const done = await api('PATCH', `/api/tasks/${task.id}`, { status: 'done' });
  assert.equal(done.status, 200);
  assert.equal(done.data.status, 'done');
  assert.ok(done.data.completedAt);

  const reopened = await api('PATCH', `/api/tasks/${task.id}`, { status: 'doing' });
  assert.equal(reopened.data.completedAt, null);

  const patched = await api('PATCH', `/api/tasks/${task.id}`, { title: '改名', priority: 1, tagIds: [] });
  assert.equal(patched.data.title, '改名');
  assert.equal(patched.data.priority, 1);

  const missing = await api('PATCH', '/api/tasks/does-not-exist', { title: 'x' });
  assert.equal(missing.status, 404);
});

test('子任务：删除与恢复级联', async () => {
  const { data: parent } = await api('POST', '/api/tasks', { title: '父任务' });
  const { data: child } = await api('POST', '/api/tasks', { title: '子任务', parentId: parent.id });
  assert.equal(child.parentId, parent.id);

  const nested = await api('POST', '/api/tasks', { title: '孙任务', parentId: child.id });
  assert.equal(nested.status, 400, '不允许两层以上的子任务');

  await api('DELETE', `/api/tasks/${parent.id}`);
  let tasks = (await api('GET', '/api/tasks')).data;
  assert.ok(tasks.find((t) => t.id === parent.id).deletedAt);
  assert.ok(tasks.find((t) => t.id === child.id).deletedAt, '子任务应一并进入回收站');

  await api('POST', `/api/tasks/${parent.id}/restore`);
  tasks = (await api('GET', '/api/tasks')).data;
  assert.equal(tasks.find((t) => t.id === parent.id).deletedAt, null);
  assert.equal(tasks.find((t) => t.id === child.id).deletedAt, null);

  const copy = await api('POST', `/api/tasks/${parent.id}/duplicate`);
  assert.equal(copy.status, 201);
  assert.match(copy.data.title, /副本/);
  tasks = (await api('GET', '/api/tasks')).data;
  assert.ok(tasks.some((t) => t.parentId === copy.data.id), '副本应包含子任务');
});

test('排序与批量更新', async () => {
  const a = (await api('POST', '/api/tasks', { title: 'A', sortOrder: 10 })).data;
  const b = (await api('POST', '/api/tasks', { title: 'B', sortOrder: 20 })).data;
  const reorder = await api('POST', '/api/tasks/reorder', {
    items: [
      { id: a.id, sortOrder: 30, status: 'doing' },
      { id: b.id, sortOrder: 25 },
    ],
  });
  assert.equal(reorder.status, 200);
  const tasks = (await api('GET', '/api/tasks')).data;
  assert.equal(tasks.find((t) => t.id === a.id).sortOrder, 30);
  assert.equal(tasks.find((t) => t.id === a.id).status, 'doing');
  assert.equal(tasks.find((t) => t.id === b.id).sortOrder, 25);

  const bulk = await api('POST', '/api/tasks/bulk', { ids: [a.id, b.id], patch: { status: 'done', priority: 2 } });
  assert.equal(bulk.status, 200);
  assert.equal(bulk.data.length, 2);
  assert.ok(bulk.data.every((t) => t.status === 'done' && t.priority === 2 && t.completedAt));

  assert.equal((await api('POST', '/api/tasks/reorder', { items: [] })).status, 400);
  assert.equal((await api('POST', '/api/tasks/bulk', { ids: [], patch: {} })).status, 400);

  // 批量删除与恢复（含子任务）
  const c = (await api('POST', '/api/tasks', { title: '批量删除 C' })).data;
  const d = (await api('POST', '/api/tasks', { title: '批量删除 D' })).data;
  const child = (await api('POST', '/api/tasks', { title: '批量删除的子任务', parentId: c.id })).data;
  assert.equal((await api('POST', '/api/tasks/bulk-delete', { ids: [c.id, d.id] })).status, 200);
  let all = (await api('GET', '/api/tasks')).data;
  assert.ok(all.find((t) => t.id === c.id).deletedAt);
  assert.ok(all.find((t) => t.id === d.id).deletedAt);
  assert.ok(all.find((t) => t.id === child.id).deletedAt);
  assert.equal((await api('POST', '/api/tasks/bulk-restore', { ids: [c.id, d.id] })).status, 200);
  all = (await api('GET', '/api/tasks')).data;
  assert.equal(all.find((t) => t.id === c.id).deletedAt, null);
  assert.equal(all.find((t) => t.id === child.id).deletedAt, null);
  assert.equal((await api('POST', '/api/tasks/bulk-delete', { ids: [] })).status, 400);
});

test('项目与标签', async () => {
  const { data: project } = await api('POST', '/api/projects', { name: '新项目', color: '#ff0000' });
  assert.equal(project.color, '#ff0000');
  assert.equal(project.archived, false);
  assert.equal((await api('POST', '/api/projects', { name: '' })).status, 400);

  const { data: task } = await api('POST', '/api/tasks', { title: '属于项目', projectId: project.id });
  const archived = await api('PATCH', `/api/projects/${project.id}`, { archived: true, name: '改名项目' });
  assert.equal(archived.data.archived, true);
  assert.equal(archived.data.name, '改名项目');

  await api('DELETE', `/api/projects/${project.id}`);
  const tasks = (await api('GET', '/api/tasks')).data;
  assert.equal(tasks.find((t) => t.id === task.id).projectId, null, '删除项目后任务应保留');

  const { data: tag } = await api('POST', '/api/tags', { name: '#测试', color: '#123456' });
  assert.equal(tag.name, '测试');
  assert.equal((await api('POST', '/api/tags', { name: '测试' })).status, 409);
  const tagged = await api('PATCH', `/api/tasks/${task.id}`, { tagIds: [tag.id] });
  assert.deepEqual(tagged.data.tagIds, [tag.id]);
  await api('DELETE', `/api/tags/${tag.id}`);
  const after = (await api('GET', '/api/tasks')).data.find((t) => t.id === task.id);
  assert.deepEqual(after.tagIds, []);
});

test('笔记：增删改、置顶、回收站', async () => {
  const { data: note } = await api('POST', '/api/notes', { title: '测试笔记', content: '# 标题\n\n正文' });
  assert.equal(note.pinned, false);
  const updated = await api('PATCH', `/api/notes/${note.id}`, { content: '新内容', pinned: true });
  assert.equal(updated.data.content, '新内容');
  assert.equal(updated.data.pinned, true);

  await api('DELETE', `/api/notes/${note.id}`);
  let notes = (await api('GET', '/api/notes')).data;
  assert.ok(notes.find((n) => n.id === note.id).deletedAt);
  const restored = await api('POST', `/api/notes/${note.id}/restore`);
  assert.equal(restored.data.deletedAt, null);

  await api('DELETE', `/api/notes/${note.id}`);
  await api('DELETE', `/api/notes/${note.id}?permanent=1`);
  notes = (await api('GET', '/api/notes')).data;
  assert.ok(!notes.some((n) => n.id === note.id));
  assert.equal((await api('PATCH', `/api/notes/${note.id}`, { title: 'x' })).status, 404);
});

test('习惯打卡、每日记录与今日焦点', async () => {
  const { data: habit } = await api('POST', '/api/habits', { name: '喝水', icon: '💧' });
  const on = await api('POST', `/api/habits/${habit.id}/toggle`, { date: today });
  assert.deepEqual(on.data, { habitId: habit.id, date: today, done: true });
  const off = await api('POST', `/api/habits/${habit.id}/toggle`, { date: today });
  assert.equal(off.data.done, false);
  await api('POST', `/api/habits/${habit.id}/toggle`, { date: today });
  assert.equal((await api('POST', `/api/habits/${habit.id}/toggle`, { date: '2026-13-01' })).status, 400);

  const log = await api('PUT', `/api/daily/${today}`, { content: '今天不错', mood: 4 });
  assert.equal(log.data.content, '今天不错');
  assert.equal(log.data.mood, 4);
  assert.equal(log.data.energy, null);
  const merged = await api('PUT', `/api/daily/${today}`, { energy: 3 });
  assert.equal(merged.data.content, '今天不错', '未提供的字段应保留');
  assert.equal(merged.data.energy, 3);

  const t1 = (await api('POST', '/api/tasks', { title: '焦点一' })).data;
  const t2 = (await api('POST', '/api/tasks', { title: '焦点二' })).data;
  const focus = await api('PUT', `/api/focus/${today}`, { slots: [t1.id, null, t2.id] });
  assert.equal(focus.data.length, 2);
  assert.equal(focus.data[0].slot, 0);
  assert.equal(focus.data[1].slot, 2);
  assert.equal((await api('PUT', `/api/focus/${today}`, { slots: [t1.id, t1.id, null] })).status, 400);
  const cleared = await api('PUT', `/api/focus/${today}`, { slots: [t2.id] });
  assert.equal(cleared.data.length, 1);
});

test('专注记录与设置', async () => {
  const { data: task } = await api('POST', '/api/tasks', { title: '专注对象' });
  const session = await api('POST', '/api/focus-sessions', {
    taskId: task.id,
    startedAt: '2026-12-04T01:00:00.000Z',
    endedAt: '2026-12-04T01:25:00.000Z',
    minutes: 25,
    kind: 'work',
  });
  assert.equal(session.status, 201);
  assert.equal(session.data.minutes, 25);
  assert.equal((await api('POST', '/api/focus-sessions', { minutes: 0 })).status, 400);

  const settings = await api('PUT', '/api/settings', { theme: 'dark', pomodoroWork: 30 });
  assert.equal(settings.data.theme, 'dark');
  assert.equal(settings.data.pomodoroWork, 30);
  assert.equal((await api('PUT', '/api/settings', { 'bad key': 1 })).status, 400);
});

test('回收站清空', async () => {
  const a = (await api('POST', '/api/tasks', { title: '待删除', scheduledDate: today })).data;
  const b = (await api('POST', '/api/tasks', { title: '保留' })).data;
  await api('DELETE', `/api/tasks/${a.id}`);
  const result = await api('POST', '/api/trash/empty');
  assert.equal(result.status, 200);
  assert.ok(result.data.tasks >= 1);
  const tasks = (await api('GET', '/api/tasks')).data;
  assert.ok(!tasks.some((t) => t.id === a.id));
  assert.ok(tasks.some((t) => t.id === b.id));
});

test('写操作的安全限制', async () => {
  const noJson = await fetch(`${BASE}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: '{"title":"x"}',
  });
  assert.equal(noJson.status, 415);

  const foreign = await api('POST', '/api/tasks', { title: 'x' }, { Origin: 'http://evil.example' });
  assert.equal(foreign.status, 403);

  const badJson = await fetch(`${BASE}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{not json',
  });
  assert.equal(badJson.status, 400);

  assert.equal((await api('GET', '/api/nope')).status, 404);
  assert.equal((await api('DELETE', '/api/tasks')).status, 405);
});

test('导出备份并导入到新数据库', async () => {
  const exported = await api('GET', '/api/backup/export');
  assert.equal(exported.status, 200);
  assert.equal(exported.data.version, 1);
  const snapshot = exported.data.data;
  assert.ok(snapshot.tasks.length > 5);

  const db2 = path.join(TMP, 'restore.db');
  const port2 = PORT + 1;
  const proc = startServer(db2, port2);
  try {
    const base2 = `http://127.0.0.1:${port2}`;
    await waitForHealth(base2);
    const res = await fetch(`${base2}/api/backup/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(exported.data),
    });
    assert.equal(res.status, 200);
    const boot = await (await fetch(`${base2}/api/bootstrap`)).json();
    assert.equal(boot.tasks.length, snapshot.tasks.length);
    assert.equal(boot.notes.length, snapshot.notes.length);
    assert.equal(boot.projects.length, snapshot.projects.length);
    assert.equal(boot.habitLogs.length, snapshot.habitLogs.length);
    assert.equal(boot.focusItems.length, snapshot.focusItems.length);
    assert.deepEqual(boot.settings, snapshot.settings);
    assert.equal(boot.tasks.filter((t) => t.parentId).length, snapshot.tasks.filter((t) => t.parentId).length);
    assert.deepEqual(
      boot.tasks.find((t) => t.id === snapshot.tasks.find((x) => x.tagIds.length).id).tagIds,
      snapshot.tasks.find((x) => x.tagIds.length).tagIds,
    );

    const invalid = await fetch(`${base2}/api/backup/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { tasks: [{ title: '无 id' }] } }),
    });
    assert.equal(invalid.status, 400);

    // 引用了不存在的父任务：应返回 400 而不是 500，并且不破坏现有数据
    const dangling = await fetch(`${base2}/api/backup/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { tasks: [{ id: 'x', title: '孤儿', parentId: 'missing' }] } }),
    });
    assert.equal(dangling.status, 400);
    const stillThere = await (await fetch(`${base2}/api/bootstrap`)).json();
    assert.equal(stillThere.tasks.length, snapshot.tasks.length);
  } finally {
    await stopServer(proc);
  }
});

test('下载数据库文件', async () => {
  const res = await fetch(`${BASE}/api/backup/db`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition') || '', /attachment/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 15).toString('utf8'), 'SQLite format 3');
});

test('重启后数据仍在，且不会重复写入引导数据', async () => {
  const before = (await api('GET', '/api/bootstrap')).data;
  await stopServer(child);
  child = startServer(DB, PORT);
  await waitForHealth(BASE);
  const after = (await api('GET', '/api/bootstrap')).data;
  assert.equal(after.tasks.length, before.tasks.length);
  assert.equal(after.notes.length, before.notes.length);
  assert.equal(after.projects.length, before.projects.length);
  assert.equal(after.habits.length, before.habits.length);
  assert.equal(after.habitLogs.length, before.habitLogs.length);
  assert.deepEqual(after.settings, before.settings);
  const daily = after.dailyLogs.find((l) => l.date === today);
  assert.equal(daily.content, '今天不错');
  assert.ok(readFileSync(DB).length > 0);
});
