// 全站走查：用无头浏览器把每个页面走一遍，顺带验证跨模块的流程
//（今日录入 → 专注 → 日记 → 看板拖动 → 项目 → 设置 → 回收站 → 命令面板 → 重启后数据还在）。
// 最后另起一份空库，验证"空白开始"时的各页空状态。
// 收集控制台报错 / 页面异常 / 失败的请求，并截图到 tests/.shots/tour/ 与 tests/.shots/blank/。
//
// 用法：node tests/e2e/run.mjs            全部跑一遍
//       node tests/e2e/run.mjs --keep     跑完保留数据目录
import { createHarness } from './harness.mjs';

const stateOf = (app) => app.state();

/* ================= 一、带示例数据的全站走查 ================= */
const app = await createHarness({ name: 'tour' });
const { page } = app;
let code = 1;

/** 每一步开始前：关掉上一步可能留下的浮层，并把焦点从输入框里挪开，免得一步失败拖垮后面所有步骤 */
async function quiet(target) {
  for (let i = 0; i < 3; i += 1) await target.page.keyboard.press('Escape');
  await target.page.evaluate(() => {
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  });
  await target.page.waitForTimeout(120);
}
const tourStep = (label, fn) => app.step(label, async () => {
  await quiet(app);
  await fn();
});
try {
  await tourStep('打开应用，欢迎引导里载入示例数据', async () => {
    await app.open({ seed: true });
    await page.waitForSelector('.today-hero', { timeout: 6000 });
    const todos = await page.locator('.todo-row').count();
    if (todos < 3) throw new Error(`今日待办只有 ${todos} 条`);
    await app.shot('01-today');
  });

  await tourStep('今日：记一笔待办、勾选完成', async () => {
    await page.locator('.capture-input').fill('喝一杯水');
    await page.locator('.capture-input').press('Enter');
    await page.waitForSelector('.todo-row', { hasText: '喝一杯水', timeout: 4000 });
    await page.locator('.todo-row', { hasText: '喝一杯水' }).locator('.checkbox').click();
    await page.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => s.data.todos.some((t) => t.title === '喝一杯水' && t.done)), null, { timeout: 4000 });
    await page.locator('.todo-done-head').click();
    await page.waitForSelector('.todo-done-list .todo-row', { hasText: '喝一杯水', timeout: 3000 });
    await page.locator('.todo-done-head').click();
  });

  await tourStep('今日：快速记一个任务和一个笔记', async () => {
    await page.locator('.capture .segmented button', { hasText: '任务' }).click();
    await page.locator('.capture-input').fill('预约体检 #健康 ^周五');
    await page.locator('.capture-input').press('Enter');
    await page.locator('.capture .segmented button', { hasText: '笔记' }).click();
    await page.locator('.capture-input').fill('周六去菜市场');
    await page.locator('.capture-input').press('Enter');
    await page.waitForSelector('.toast', { timeout: 3000 });
    const state = await stateOf(app);
    const task = state.tasks.find((item) => item.title === '预约体检');
    const note = state.notes.find((item) => item.body.includes('周六去菜市场'));
    if (!task || !task.tags.includes('健康') || !task.due) throw new Error('任务没有按语法保存');
    if (!note) throw new Error('笔记没有保存');
    await page.locator('.capture .segmented button', { hasText: '待办' }).click();
  });

  await tourStep('今日：重复待办的设置对话框', async () => {
    await page.locator('.section-actions [aria-label="重复出现的待办"]').click();
    await page.waitForSelector('.dialog', { timeout: 3000 });
    await page.waitForSelector('.routine-item', { timeout: 3000 });
    await app.shot('02-routines');
    await page.locator('.routine-form > .input').fill('站起来活动一下');
    await page.locator('.dialog .routine-form .btn-primary').click();
    await page.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => s.data.routines.some((r) => r.title === '站起来活动一下')), null, { timeout: 4000 });
    await page.waitForSelector('.todo-row', { hasText: '站起来活动一下', timeout: 4000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dialog', { state: 'detached', timeout: 3000 });
  });

  await tourStep('专注计时：开始、全屏、放弃', async () => {
    await page.locator('.focus-card .focus-play').click();
    await page.waitForSelector('.focus-pill:not(.hidden)', { timeout: 3000 });
    await page.waitForTimeout(1300);
    const time = await page.locator('.focus-card .focus-time').textContent();
    if (time === '25:00') throw new Error('计时没有走动');
    if (!(await page.title()).includes('专注')) throw new Error('标题栏没有显示剩余时间');
    await page.locator('.focus-card [aria-label="全屏专注"]').click();
    await page.waitForSelector('.focus-overlay', { timeout: 3000 });
    await app.shot('03-focus-overlay');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.focus-overlay', { state: 'detached', timeout: 3000 });
    await page.locator('.focus-pill').click();
    await page.waitForSelector('.focus-overlay', { timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.locator('.focus-card [aria-label="放弃这一轮"]').click();
    // 迷你计时条重新隐藏（它是 display:none，所以不能等它"可见"）
    await page.waitForFunction(() => document.querySelector('.focus-pill')?.classList.contains('hidden'), null, { timeout: 3000 });
    if ((await page.title()).includes('专注')) throw new Error('放弃后标题栏没有还原');
  });

  await tourStep('今日 → 写日记：自动新建当天的日记并打开', async () => {
    await page.locator('.today-aside [aria-label], .today-aside .aside-link', { hasText: '写日记' }).click();
    await page.waitForSelector('.notes-editor-pane.has-note', { timeout: 5000 });
    const title = await page.locator('.note-title').inputValue();
    const state = await stateOf(app);
    if (!state.notes.some((note) => note.title === title && note.tags.includes('日记'))) throw new Error(`日记没有建出来：${title}`);
    await app.shot('04-daily-note');
    await app.goto('#/today');
  });

  await tourStep('看板：三列都有内容，把一张卡片从「待办」拖到「进行中」', async () => {
    await app.goto('#/tasks/board');
    await page.waitForSelector('.board-column', { timeout: 5000 });
    if ((await page.locator('.board-column').count()) !== 3) throw new Error('看板列数不对');
    await page.waitForTimeout(300);
    await app.shot('05-board');
    const source = page.locator('.board-column[data-status="todo"] .board-card').first();
    const id = await source.getAttribute('data-id');
    const from = await source.boundingBox();
    const target = await page.locator('.board-column[data-status="doing"] .board-list').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 8, from.y + 32, { steps: 4 });
    await page.mouse.move(target.x + target.width / 2, target.y + Math.min(60, target.height / 2), { steps: 16 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForFunction((taskId) => fetch('/api/state').then((r) => r.json()).then((s) => s.data.tasks.find((t) => t.id === taskId)?.status), id, { timeout: 5000 });
    const status = (await stateOf(app)).tasks.find((task) => task.id === id).status;
    if (status !== 'doing') throw new Error(`拖过去之后状态是 ${status}`);
    await page.waitForSelector(`.board-column[data-status="doing"] .board-card[data-id="${id}"]`, { timeout: 4000 });
    if (await page.locator('.task-drawer').count()) throw new Error('拖动结束后抽屉被打开了');
    await app.shot('06-board-after-drag');
  });

  await tourStep('项目总览与项目详情', async () => {
    await app.goto('#/projects');
    await page.waitForSelector('.projects-page', { timeout: 5000 });
    await app.shot('07-projects');
    await page.locator('.sidebar .nav-project').first().click();
    await page.waitForSelector('.project-detail-name', { timeout: 5000 });
    const rows = await page.locator('.task-row').count();
    if (rows < 1) throw new Error('项目详情里没有任务');
    await app.shot('08-project-detail');
  });

  await tourStep('命令面板：⌘K 搜索，回车打开第一条', async () => {
    const before = await page.evaluate(() => location.hash);
    await page.keyboard.press('Meta+k');
    await page.waitForSelector('.palette', { timeout: 3000 });
    await page.locator('.palette input').fill('读书');
    await page.waitForTimeout(300);
    const items = await page.locator('.palette-item').count();
    if (items < 1) throw new Error('搜索没有结果');
    await app.shot('09-palette');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.palette', { state: 'detached', timeout: 3000 });
    const after = await page.evaluate(() => location.hash);
    if (after === before && !(await page.locator('.task-drawer').count())) throw new Error('回车之后什么都没打开');
    await page.waitForTimeout(300);
    await app.shot('09b-palette-opened');
  });

  await tourStep('快捷键帮助：?', async () => {
    await page.keyboard.press('Shift+/');
    await page.waitForSelector('.dialog', { timeout: 3000 });
    const rows = await page.locator('.hotkey-row').count();
    if (rows < 5) throw new Error(`快捷键只有 ${rows} 条`);
    await app.shot('10-shortcuts');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dialog', { state: 'detached', timeout: 3000 });
  });

  let trashedId = '';
  await tourStep('删除一个任务 → 回收站里能看到并恢复', async () => {
    await app.goto('#/tasks');
    await page.waitForSelector('.task-row', { timeout: 5000 });
    const row = page.locator('.task-row', { hasText: '预约体检' });
    trashedId = await row.getAttribute('data-id');
    await row.hover();
    await row.locator('.task-more').click();
    await page.locator('.menu-item', { hasText: '删除' }).click();
    await page.waitForFunction((id) => fetch('/api/state').then((r) => r.json()).then((s) => s.data.tasks.find((t) => t.id === id)?.deletedAt), trashedId, { timeout: 4000 });
    await app.goto('#/trash');
    await page.waitForSelector('.trash-row', { timeout: 5000 });
    await app.shot('11-trash');
    await page.locator('.trash-row', { hasText: '预约体检' }).hover();
    await page.locator('.trash-row', { hasText: '预约体检' }).getByRole('button', { name: '恢复' }).click();
    await page.waitForFunction((id) => fetch('/api/state').then((r) => r.json()).then((s) => !s.data.tasks.find((t) => t.id === id)?.deletedAt), trashedId, { timeout: 4000 });
  });

  await tourStep('设置：切换主题色、深色模式、专注时长，并保存', async () => {
    await app.goto('#/settings');
    await page.waitForSelector('.settings-card', { timeout: 5000 });
    await app.shot('12-settings');
    await page.locator('.settings-card', { hasText: '外观' }).locator('.settings-accent[data-value="green"]').click();
    await page.waitForFunction(() => document.documentElement.dataset.accent === 'green', null, { timeout: 3000 });
    await page.locator('.settings-card', { hasText: '外观' }).getByText('深色', { exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 3000 });
    const work = page.locator('.settings-card input[type="number"]').first();
    await work.fill('50');
    await work.press('Enter');
    await page.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => s.data.settings.focus.work === 50), null, { timeout: 4000 });
    const settings = (await stateOf(app)).settings;
    if (settings.accent !== 'green' || settings.theme !== 'dark' || settings.focus.work !== 50) throw new Error(`设置没有保存：${JSON.stringify(settings)}`);
    await page.locator('.settings-card', { hasText: '外观' }).getByText('跟随系统', { exact: true }).click();
    await page.locator('.settings-card', { hasText: '外观' }).locator('.settings-accent[data-value="indigo"]').click();
    await page.waitForTimeout(500);
  });

  await tourStep('深色主题下的主要页面', async () => {
    await app.api.patch('/api/settings', { theme: 'dark' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.sidebar', { timeout: 8000 });
    for (const [name, hash, selector] of [
      ['13-today-dark', '#/today', '.today-hero'],
      ['14-tasks-dark', '#/tasks', '.task-row'],
      ['15-board-dark', '#/tasks/board', '.board-column'],
      ['16-projects-dark', '#/projects', '.projects-page'],
      ['17-notes-dark', '#/notes', '.notes-editor-pane'],
      ['18-settings-dark', '#/settings', '.settings-card'],
    ]) {
      await app.goto(hash);
      await page.waitForSelector(selector, { timeout: 5000 });
      await page.waitForTimeout(350);
      await app.shot(name);
    }
    await app.api.patch('/api/settings', { theme: 'system' });
  });

  await tourStep('窄窗口：侧栏收起、笔记切到单栏', async () => {
    await page.setViewportSize({ width: 980, height: 760 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.sidebar', { timeout: 8000 });
    await page.waitForTimeout(500);
    if (!(await page.locator('.sidebar[data-collapsed]').count())) throw new Error('窄窗口下侧栏没有收起');
    await app.shot('19-today-narrow');
    await page.setViewportSize({ width: 820, height: 720 });
    await app.goto('#/notes');
    // 这个宽度下一次只显示一栏：先看列表，点一篇进入编辑器，左上角有返回按钮
    await page.waitForSelector('.note-item', { timeout: 5000 });
    await page.waitForTimeout(400);
    await app.shot('20-notes-narrow-list');
    await page.locator('.note-item').first().click();
    await page.waitForSelector('.notes-editor-pane.has-note', { timeout: 5000 });
    await page.waitForTimeout(400);
    if (await page.locator('.note-item').first().isVisible()) throw new Error('打开笔记后列表应该收起来');
    await app.shot('20b-notes-narrow');
    const layout = await page.evaluate(() => ({
      view: document.querySelector('.notes-editor')?.dataset.view,
      width: window.innerWidth,
      preview: [...document.querySelectorAll('.note-preview')].map((node) => `${getComputedStyle(node).display} ${node.getBoundingClientRect().width | 0}px`),
      textarea: [...document.querySelectorAll('.note-textarea')].map((node) => `${getComputedStyle(node).display} ${node.getBoundingClientRect().width | 0}px`),
    }));
    if (layout.preview.some((text) => text.startsWith('block'))) throw new Error(`窄窗口下分栏应该只留编辑框：${JSON.stringify(layout)}`);
    await page.locator('.notes-editor-head .notes-back').click();
    await page.waitForSelector('.note-item', { timeout: 4000 });
    await page.waitForTimeout(300);
    if (await page.locator('.notes-editor-pane.has-note').count()) throw new Error('返回后还在显示编辑器');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.sidebar', { timeout: 8000 });
  });

  const before = await stateOf(app);
  await tourStep('重启服务后数据还在（真的落盘了）', async () => {
    const base = await app.restartServer();
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForSelector('.today-hero', { timeout: 8000 });
    const after = await stateOf(app);
    const same = (key) => JSON.stringify(after[key].map((item) => item.id)) === JSON.stringify(before[key].map((item) => item.id));
    for (const key of ['tasks', 'notes', 'todos', 'projects', 'routines', 'notebooks']) {
      if (!same(key)) throw new Error(`重启后 ${key} 不一样了`);
    }
    if (after.settings.focus.work !== 50) throw new Error('重启后设置丢了');
    await app.shot('21-after-restart');
  });

  code = await app.finish();
} finally {
  await app.page.context().browser()?.close().catch(() => {});
}

/* ================= 二、空白开始 ================= */
const blank = await createHarness({ name: 'blank' });
try {
  await blank.step('欢迎引导里选「空白开始」', async () => {
    await blank.open({ seed: false });
    await blank.page.waitForSelector('.today-hero', { timeout: 6000 });
    if ((await blank.state()).tasks.length) throw new Error('空白开始却有数据');
    await blank.shot('01-today-empty');
  });
  await blank.step('空白状态：各页都能正常打开', async () => {
    for (const [name, hash, selector] of [
      ['02-tasks-empty', '#/tasks', '.tasks-page'],
      ['03-board-empty', '#/tasks/board', '.board-column'],
      ['04-projects-empty', '#/projects', '.projects-page'],
      ['05-notes-empty', '#/notes', '.notes-page'],
      ['06-settings-empty', '#/settings', '.settings-card'],
      ['07-trash-empty', '#/trash', '.empty'],
    ]) {
      await blank.goto(hash);
      await blank.page.waitForSelector(selector, { timeout: 5000 });
      await blank.page.waitForTimeout(350);
      await blank.shot(name);
    }
  });
  await blank.step('空库时可以在设置里补载示例数据', async () => {
    await blank.goto('#/settings');
    await blank.page.waitForSelector('.settings-card', { timeout: 4000 });
    await blank.page.locator('.settings-card', { hasText: '数据' }).getByRole('button', { name: /载入示例数据/ }).click();
    await blank.page.waitForTimeout(900);
    const state = await blank.state();
    if (state.projects.length < 1 || state.tasks.length < 5) throw new Error('设置里载入示例数据没有生效');
    await blank.shot('08-seeded-from-settings');
    // 载入之后这个按钮就不能再点了
    if (await blank.page.locator('.settings-card', { hasText: '数据' }).getByRole('button', { name: /载入示例数据/ }).isEnabled()) throw new Error('非空库时按钮仍可点');
  });
  const blankCode = await blank.finish();
  code = Math.max(code, blankCode);
} finally {
  await blank.page.context().browser()?.close().catch(() => {});
}

/* ================= 三、空白开始后的第一笔 ================= */
const first = await createHarness({ name: 'first' });
try {
  await first.step('空白开始：记第一件待办、用模板写第一篇笔记', async () => {
    await first.open({ seed: false });
    await first.page.waitForSelector('.today-hero', { timeout: 6000 });
    await first.page.locator('.capture-input').fill('第一件事');
    await first.page.locator('.capture-input').press('Enter');
    await first.page.waitForSelector('.todo-row', { hasText: '第一件事', timeout: 4000 });
    await first.shot('01-first-todo');
    await first.goto('#/notes');
    await first.page.waitForSelector('.notes-blank', { timeout: 4000 });
    await first.shot('02-note-templates');
    await first.page.locator('.note-template', { hasText: '今日日记' }).click();
    await first.page.waitForSelector('.notes-editor-pane.has-note', { timeout: 4000 });
    await first.page.locator('.note-body').waitFor({ state: 'visible', timeout: 3000 });
    const state = await first.state();
    if (!state.notes.some((note) => note.tags.includes('日记'))) throw new Error('模板笔记没有建出来');
    await first.goto('#/tasks');
    await first.page.waitForSelector('.composer-input', { timeout: 4000 });
    await first.page.locator('.composer-input').fill('第一个任务 /新产品 !高 ^明天');
    await first.page.locator('.composer-input').press('Enter');
    await first.page.waitForSelector('.task-row', { hasText: '第一个任务' }, { timeout: 4000 }).catch(() => {});
    await first.page.waitForSelector('.task-row', { hasText: '第一个任务', timeout: 4000 });
    // 项目不存在时「/新产品」不会被当成项目，而是原样留在标题里；这里验证不会报错也不会丢字
    const task = (await first.state()).tasks.find((item) => item.title.includes('第一个任务'));
    if (!task || task.priority !== 'high' || !task.title.includes('/新产品') || task.projectId) throw new Error(`任务保存得不对：${JSON.stringify(task)}`);
    await first.shot('03-first-task');
  });
  const firstCode = await first.finish();
  code = Math.max(code, firstCode);
} finally {
  await first.page.context().browser()?.close().catch(() => {});
}
process.exit(code);
