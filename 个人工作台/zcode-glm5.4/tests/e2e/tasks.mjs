// 任务模块的端到端联调：快速录入、任务行、详情抽屉、筛选、拖动排序、删除与撤销。
import { createHarness } from './harness.mjs';

const app = await createHarness({ name: 'tasks' });
const { page } = app;

try {
  await app.step('打开应用并载入示例数据', async () => {
    await app.open({ seed: true });
  });

  await app.step('进入任务列表：有分组、有任务行', async () => {
    await app.goto('#/tasks');
    await page.waitForSelector('.tasks-page .task-row', { timeout: 5000 });
    const groups = await page.locator('.tasks-group').count();
    const rows = await page.locator('.task-row').count();
    if (groups < 2 || rows < 5) throw new Error(`分组 ${groups}、任务行 ${rows}`);
    await app.shot('01-list');
  });

  let created = null;
  await app.step('快速录入：一行文字带上标签、优先级、到期日', async () => {
    await page.locator('.composer-input').click();
    await page.locator('.composer-input').fill('写接口文档 #测试 !高 ^明天');
    await page.waitForTimeout(200);
    const pills = await page.locator('.composer-preview .pill').allTextContents();
    if (!pills.some((text) => text.includes('#测试')) || !pills.some((text) => text.includes('高优先级')) || !pills.some((text) => text.includes('明天'))) {
      throw new Error(`预览标签不对：${pills.join(' | ')}`);
    }
    await app.shot('02-composer');
    await page.locator('.composer-input').press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.task-title')].some((node) => node.textContent.includes('写接口文档')), null, { timeout: 4000 });
    const state = await app.state();
    created = state.tasks.find((task) => task.title === '写接口文档');
    if (!created || created.priority !== 'high' || !created.tags.includes('测试') || created.due == null) throw new Error(`保存的任务不对：${JSON.stringify(created)}`);
    // 回车后输入框清空、焦点还在，可以继续录下一条
    if ((await page.locator('.composer-input').inputValue()) !== '') throw new Error('回车后输入框没有清空');
    await page.locator('.composer-input').fill('第二件小事');
    await page.locator('.composer-input').press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.task-title')].some((node) => node.textContent.includes('第二件小事')), null, { timeout: 4000 });
  });

  await app.step('任务行：勾选完成 → 动画后从"未完成"里消失', async () => {
    const row = page.locator('.task-row', { hasText: '第二件小事' });
    await row.locator('.checkbox').click();
    await page.waitForSelector('.task-row.is-completing', { timeout: 2000 }).catch(() => {});
    await app.shot('03-completing');
    await row.waitFor({ state: 'detached', timeout: 4000 });
    const task = (await app.state()).tasks.find((item) => item.title === '第二件小事');
    if (task.status !== 'done' || !task.completedAt) throw new Error('任务没有标记为完成');
  });

  await app.step('行尾菜单：改到期日', async () => {
    const row = page.locator('.task-row', { hasText: '写接口文档' });
    await row.hover();
    await row.locator('.task-more').click();
    await page.waitForSelector('.menu', { timeout: 2000 });
    await app.shot('04-row-menu');
    await page.locator('.menu-item', { hasText: '今天' }).click();
    await page.waitForTimeout(500);
    const task = (await app.state()).tasks.find((item) => item.id === created.id);
    if (task.due !== (await app.state()).today) throw new Error(`到期日没有改成今天：${task.due}`);
  });

  await app.step('抽屉：打开、改状态、优先级、标签、子任务、描述', async () => {
    await page.locator('.task-row', { hasText: '写接口文档' }).locator('.task-title').click();
    await page.waitForSelector('.task-drawer', { timeout: 3000 });
    await app.shot('05-drawer');

    await page.locator('.task-drawer .segmented button', { hasText: '进行中' }).click();
    await page.locator('.task-drawer .prio-chip', { hasText: '中' }).click();
    await page.locator('.task-drawer .tag-input').fill('联调');
    await page.locator('.task-drawer .tag-input').press('Enter');
    await page.locator('.task-drawer .subtask-add').fill('先列提纲');
    await page.locator('.task-drawer .subtask-add').press('Enter');
    await page.locator('.task-drawer .drawer-desc-input').fill('## 说明\n\n这是一个 **测试** 描述\n\n- [ ] 第一项');
    // 描述有 400ms 防抖
    await page.waitForTimeout(900);
    await app.shot('06-drawer-filled');

    await page.locator('.task-drawer .segmented button', { hasText: '预览' }).click();
    await page.waitForSelector('.task-drawer .drawer-desc-preview strong', { timeout: 2000 });
    await app.shot('07-drawer-preview');

    const task = (await app.state()).tasks.find((item) => item.id === created.id);
    if (task.status !== 'doing' || task.priority !== 'medium' || !task.tags.includes('联调') || task.subtasks.length !== 1 || !task.desc.includes('测试')) {
      throw new Error(`抽屉里的修改没有保存：${JSON.stringify(task)}`);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('.task-drawer', { state: 'detached', timeout: 3000 });
  });

  await app.step('抽屉：新建模式——不输入标题直接关闭就不创建', async () => {
    const before = (await app.state()).tasks.length;
    await page.keyboard.press('n');
    await page.waitForSelector('.task-drawer', { timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.task-drawer', { state: 'detached', timeout: 3000 });
    const after = (await app.state()).tasks.length;
    if (after !== before) throw new Error(`凭空多出了任务：${before} → ${after}`);
    await page.keyboard.press('n');
    await page.waitForSelector('.task-drawer', { timeout: 3000 });
    await page.locator('.drawer-title-input').fill('快捷键新建的任务');
    await page.waitForFunction((title) => fetch('/api/state').then((r) => r.json()).then((s) => s.data.tasks.some((t) => t.title === title)), '快捷键新建的任务', { timeout: 4000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.task-drawer', { state: 'detached', timeout: 3000 });
  });

  await app.step('筛选：状态、标签、搜索，并同步到地址', async () => {
    await page.locator('.tasks-filters .chip', { hasText: '进行中' }).click();
    await page.waitForTimeout(400);
    const rows = await page.locator('.task-row').count();
    const doing = (await app.state()).tasks.filter((task) => !task.deletedAt && task.status === 'doing').length;
    if (rows !== doing) throw new Error(`进行中：界面 ${rows} 行，数据 ${doing} 条`);
    if (!(await page.evaluate(() => location.hash)).includes('status=doing')) throw new Error('筛选状态没有写进地址');
    await page.locator('.tasks-filters .chip', { hasText: '未完成' }).click();

    await page.locator('.tasks-search input').fill('接口');
    await page.waitForTimeout(400);
    const found = await page.locator('.task-row').count();
    if (found < 1) throw new Error('搜索没有结果');
    if (found !== (await app.state()).tasks.filter((task) => !task.deletedAt && task.status !== 'done' && `${task.title}${task.desc}`.includes('接口')).length) throw new Error('搜索结果数量不对');
    await page.locator('.tasks-search .search-clear').click();
    await page.waitForTimeout(300);

    await app.goto('#/tasks?tag=测试');
    await page.waitForTimeout(500);
    const tagged = await page.locator('.task-row').count();
    const data = (await app.state()).tasks.filter((task) => !task.deletedAt && task.status !== 'done' && task.tags.includes('测试')).length;
    if (tagged !== data) throw new Error(`标签筛选：界面 ${tagged} 行，数据 ${data} 条`);
    await app.shot('08-filter-tag');
    await app.goto('#/tasks');
  });

  await app.step('手动排序：拖动后顺序写进数据', async () => {
    await page.locator('.tasks-toolbar > .filter-button').click();
    await page.locator('.menu-item', { hasText: '手动顺序' }).click();
    await page.waitForTimeout(400);
    const card = page.locator('.tasks-group .list-card').first();
    const before = await card.locator('.task-row').evaluateAll((nodes) => nodes.map((node) => node.dataset.id));
    if (before.length < 3) throw new Error('可排序的任务不足 3 条');
    await card.locator('.task-row').first().hover();
    await app.shot('09-manual-sort');

    // 按住第一行的手柄，拖到第三行下面
    const first = await card.locator('.task-row').first().locator('.grip').boundingBox();
    const third = await card.locator('.task-row').nth(2).boundingBox();
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
    await page.mouse.down();
    await page.mouse.move(first.x + first.width / 2 + 6, first.y + first.height / 2 + 10, { steps: 4 });
    await page.mouse.move(third.x + third.width / 2, third.y + third.height - 4, { steps: 12 });
    await page.waitForTimeout(250);
    await app.shot('10-dragging');
    await page.mouse.up();
    await page.waitForTimeout(900);

    const after = await card.locator('.task-row').evaluateAll((nodes) => nodes.map((node) => node.dataset.id));
    const expected = [...before.slice(1, 3), before[0], ...before.slice(3)];
    if (JSON.stringify(after) !== JSON.stringify(expected)) throw new Error(`顺序不对：\n  期望 ${expected.join(',')}\n  实际 ${after.join(',')}`);
    const state = await app.state();
    const orders = after.map((id) => state.tasks.find((task) => task.id === id).order);
    if (!orders.every((order, index) => index === 0 || order > orders[index - 1])) throw new Error(`写进数据的 order 不是递增的：${orders.join(',')}`);
    // 拖动不应该误触发"打开抽屉"
    if (await page.locator('.task-drawer').count()) throw new Error('拖动结束后抽屉被打开了');
  });

  await app.step('删除与撤销', async () => {
    const row = page.locator('.task-row', { hasText: '快捷键新建的任务' });
    await row.hover();
    await row.locator('.task-more').click();
    await page.locator('.menu-item', { hasText: '删除' }).click();
    await page.waitForSelector('.toast', { timeout: 3000 });
    await page.waitForFunction((title) => fetch('/api/state').then((r) => r.json()).then((s) => s.data.tasks.some((t) => t.title === title && t.deletedAt)), '快捷键新建的任务', { timeout: 4000 });
    await app.shot('11-deleted-toast');
    await page.locator('.toast-action', { hasText: '撤销' }).click();
    await page.waitForFunction((title) => fetch('/api/state').then((r) => r.json()).then((s) => s.data.tasks.some((t) => t.title === title && !t.deletedAt)), '快捷键新建的任务', { timeout: 4000 });
    await page.waitForSelector('.task-row', { hasText: '快捷键新建的任务', timeout: 4000 });
  });

  await app.step('深色主题下的列表和抽屉', async () => {
    await app.api.patch('/api/settings', { theme: 'dark' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.tasks-page .task-row', { timeout: 8000 });
    await page.waitForTimeout(500);
    await app.shot('12-list-dark');
    await page.locator('.task-row', { hasText: '写接口文档' }).locator('.task-title').click();
    await page.waitForSelector('.task-drawer', { timeout: 3000 });
    await page.waitForTimeout(400);
    await app.shot('13-drawer-dark');
    await page.keyboard.press('Escape');
    await app.api.patch('/api/settings', { theme: 'system' });
  });
} finally {
  const code = await app.finish();
  process.exit(code);
}
