// 端到端冒烟测试：在真实浏览器（Chrome）里把主要功能走一遍，并验证刷新后数据仍在。
// 用法：npm run build && npm run test:e2e
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.tmp-e2e');
const SHOTS = path.join(TMP, 'screenshots');
const DB = path.join(TMP, 'e2e.db');
const PORT = 4800 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;

if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) {
  console.error('未找到前端构建产物，请先运行 npm run build');
  process.exit(1);
}

rmSync(TMP, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

const server = spawn(process.execPath, ['server/index.js', `--port=${PORT}`, `--db=${DB}`, '--no-open'], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

async function waitForServer() {
  for (let i = 0; i < 150; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* 还没启动 */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('服务启动超时');
}

let browser;
let page;
let failed = 0;
const results = [];
const consoleErrors = [];

function assert(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`);
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`  ✔ ${name}`);
  } catch (err) {
    failed += 1;
    results.push({ name, ok: false, ms: Date.now() - started, error: err.message });
    console.log(`  ✖ ${name}\n      ${err.message}`);
    if (page) await page.screenshot({ path: path.join(SHOTS, `fail-${results.length}.png`) }).catch(() => {});
  }
}

const api = async (method, urlPath, body) => {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return res.json();
};

const dateStr = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

try {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    locale: 'zh-CN',
    acceptDownloads: true,
  });
  page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

  console.log(`\n端到端测试 @ ${BASE}\n`);

  await step('应用可以加载，并显示引导数据', async () => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: '今日', level: 1 }).waitFor();
    assert((await page.locator('.task-row').count()) === 3, '今日应显示 3 个引导任务');
    assert((await page.locator('.habit-row').count()) === 3, '应显示 3 个习惯');
    await page.screenshot({ path: path.join(SHOTS, '01-today.png') });
  });

  await step('快速添加：自然语言解析日期、时间、时长、优先级、标签和项目', async () => {
    const input = page.getByLabel('添加任务');
    await input.click();
    await input.fill('写周报 明天 下午3点 45分钟 !高 #汇报 @工作');
    const tokens = await page.locator('.quick-add-tokens .token').allTextContents();
    for (const expected of ['明天', '15:00', '45 分钟', '高优先级', '汇报', '工作']) {
      assert(tokens.some((t) => t.trim() === expected), `应识别出「${expected}」，实际：${tokens.join(' / ')}`);
    }
    await page.screenshot({ path: path.join(SHOTS, '02-quick-add.png') });
    await input.press('Enter');
    await page.waitForTimeout(300);
    const tasks = await api('GET', '/api/tasks');
    const task = tasks.find((t) => t.title === '写周报');
    assert(task, '任务应已创建');
    assert(task.startTime === '15:00', `开始时间应为 15:00，实际 ${task.startTime}`);
    assert(task.estimateMinutes === 45, '预计时长应为 45');
    assert(task.priority === 3, '优先级应为高');
    assert(task.tagIds.length === 1, '应关联新建的标签');
    assert(task.projectId, '应关联项目');
    assert(task.scheduledDate === dateStr(1) && task.dueDate === dateStr(1), '计划与截止日期应为明天');
  });

  await step('快速添加：更多写法', async () => {
    const input = page.getByLabel('添加任务');
    const cases = [
      ['12/20 体检', '12月20日'],
      ['每天 背单词', '每天'],
      ['上午9点半 站会', '09:30'],
      ['1.5h 整理资料', '90 分钟'],
      ['!! 紧急修复', '高优先级'],
      ['下周一 交报告', '周一'],
      ['月底 复盘', '12月31日'],
    ];
    for (const [text, expected] of cases) {
      await input.fill(text);
      const tokens = await page.locator('.quick-add-tokens .token').allTextContents();
      assert(tokens.some((t) => t.trim() === expected), `「${text}」应识别出「${expected}」，实际：${tokens.join(' / ')}`);
    }
    await input.fill('');
    await input.press('Escape');
  });

  await step('今日待办：新增、完成、撤销完成', async () => {
    const input = page.getByLabel('添加任务');
    await input.fill('买牛奶');
    await input.press('Enter');
    const row = page.locator('.task-row', { hasText: '买牛奶' });
    await row.waitFor();
    assert((await page.locator('.today-stats .stat-value').first().textContent()) === '4', '待办数应变为 4');
    await row.getByRole('button', { name: '标记为已完成' }).click();
    await page.locator('.done-section').waitFor();
    await page.locator('.done-head').click();
    assert((await page.locator('.done-section .task-row', { hasText: '买牛奶' }).count()) === 1, '完成后应出现在已完成区');
    await page.locator('.done-section .task-row', { hasText: '买牛奶' }).getByRole('button', { name: '标记为未完成' }).click();
    await page.locator('.task-row', { hasText: '买牛奶' }).waitFor();
  });

  await step('今日焦点：选择一个任务', async () => {
    await page.locator('.focus-slot.vacant').first().click();
    await page.locator('.focus-picker-item', { hasText: '买牛奶' }).click();
    assert((await page.locator('.focus-slot.filled').count()) === 1, '应有一个焦点被选中');
  });

  await step('任务详情：修改优先级、添加子任务、Esc 关闭', async () => {
    await page.locator('.task-row', { hasText: '买牛奶' }).click();
    await page.locator('.task-detail').waitFor();
    assert((await page.locator('.detail-title').inputValue()) === '买牛奶', '详情应显示标题');
    await page.locator('.task-detail').getByRole('radio', { name: '高' }).click();
    await page.locator('.task-detail').getByLabel('添加子任务').fill('低脂');
    await page.locator('.task-detail').getByLabel('添加子任务').press('Enter');
    await page.locator('.task-detail .subtask-row', { hasText: '低脂' }).waitFor();
    await page.locator('.task-detail').getByLabel('任务备注').fill('记得带购物袋');
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(SHOTS, '03-detail.png') });
    await page.keyboard.press('Escape');
    await page.locator('.task-detail').waitFor({ state: 'detached' });
    const tasks = await api('GET', '/api/tasks');
    const task = tasks.find((t) => t.title === '买牛奶');
    assert(task.priority === 3 && task.notes === '记得带购物袋', '详情修改应已保存');
    assert(tasks.some((t) => t.parentId === task.id && t.title === '低脂'), '子任务应已保存');
  });

  await step('习惯打卡与今日小结（自动保存）', async () => {
    await page.locator('.habit-row', { hasText: '晨间计划' }).getByRole('button', { name: /打卡/ }).click();
    assert((await page.locator('.habit-row.done').count()) === 1, '习惯应显示为已打卡');
    await page.getByLabel('今日小结').fill('上午把周报写完了。');
    await page.waitForTimeout(1000);
  });

  await step('时间轴视图：拖动任务块修改时间，把未安排的任务拖上时间轴', async () => {
    const input = page.getByLabel('添加任务');
    await input.fill('晨会 9:00 30分钟');
    await input.press('Enter');
    await page.getByRole('radio', { name: '时间轴' }).click();
    const block = page.locator('.timeline-block', { hasText: '晨会' });
    await block.waitFor();
    assert((await block.locator('.timeline-block-time').textContent()).startsWith('09:00'), '初始时间应为 09:00');
    const box = await block.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 112, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await page.locator('.timeline-block', { hasText: '晨会' }).locator('.timeline-block-time').textContent();
    assert(after.startsWith('11:00'), `拖动后时间应为 11:00，实际 ${after}`);

    // 原生拖拽：手动控制鼠标，先把时间轴滚动到可见区域
    const row = page.locator('.unscheduled .task-row', { hasText: '买牛奶' });
    const grid = page.locator('.timeline-grid');
    const rowBox = await row.boundingBox();
    await page.mouse.move(rowBox.x + 200, rowBox.y + rowBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(rowBox.x + 200, rowBox.y + rowBox.height / 2 + 12, { steps: 3 });
    await grid.scrollIntoViewIfNeeded();
    const gridBox = await grid.boundingBox();
    // 时间轴从 07:00 开始，每小时 56px；14:00 对应 y = (14 - 7) * 56 = 392
    await page.mouse.move(gridBox.x + 160, gridBox.y + 392, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const tasks = await api('GET', '/api/tasks');
    const moved = tasks.find((t) => t.title === '买牛奶');
    assert(moved.startTime === '14:00', `拖入时间轴后应为 14:00，实际 ${moved.startTime}`);
    await page.screenshot({ path: path.join(SHOTS, '04-timeline.png') });
    await page.getByRole('radio', { name: '列表' }).click();
  });

  await step('重复任务：完成后自动创建下一次', async () => {
    const input = page.getByLabel('添加任务');
    await input.fill('每日站会 每天');
    await input.press('Enter');
    const row = page.locator('.task-row', { hasText: '每日站会' });
    await row.waitFor();
    await row.getByRole('button', { name: '标记为已完成' }).click();
    await page.waitForTimeout(500);
    const tasks = await api('GET', '/api/tasks');
    const next = tasks.find((t) => t.title === '每日站会' && t.status === 'todo');
    assert(next, '应创建下一次任务');
    assert(next.scheduledDate === dateStr(1) && next.recurrence === 'daily', '下一次应安排在明天');
  });

  await step('任务视图：分组列表、筛选与看板拖拽', async () => {
    await page.getByRole('link', { name: /^任务/ }).click();
    await page.locator('.task-group').first().waitFor();
    assert((await page.locator('.task-group .task-row').count()) >= 5, '列表应显示任务');
    await page.getByLabel('筛选任务').fill('买牛奶');
    assert((await page.locator('.task-row').count()) === 1, '筛选后应只剩「买牛奶」');
    await page.getByLabel('筛选任务').fill('');
    await page.getByLabel('优先级').selectOption('3');
    const highTitles = await page.locator('.task-row .task-title').allTextContents();
    assert(highTitles.includes('买牛奶') && highTitles.includes('写周报') && !highTitles.includes('晨会'), '按高优先级筛选');
    await page.getByLabel('优先级').selectOption('all');
    await page.screenshot({ path: path.join(SHOTS, '05-tasks.png') });
    await page.getByRole('radio', { name: '看板' }).click();
    const card = page.locator('.kanban-card', { hasText: '买牛奶' });
    await card.waitFor();
    await card.dragTo(page.locator('.kanban-col.status-doing .kanban-cards'));
    await page.waitForTimeout(400);
    const tasks = await api('GET', '/api/tasks');
    assert(tasks.find((t) => t.title === '买牛奶').status === 'doing', '拖拽后状态应为进行中');
    await page.screenshot({ path: path.join(SHOTS, '06-kanban.png') });
    await page.getByRole('radio', { name: '列表' }).click();
  });

  await step('笔记：Markdown 编辑、分屏预览、勾选待办、切换时自动保存', async () => {
    await page.locator('.topbar-title').click();
    await page.keyboard.press('Shift+N');
    await page.locator('.note-editor').waitFor();
    await page.getByLabel('笔记标题').fill('会议纪要');
    const body = page.getByLabel('笔记内容');
    await body.fill('# 会议纪要\n\n- [ ] 确认发布时间\n- [x] 同步设计稿\n\n```js\nconst a = 1;\n```\n\n> 重要提醒\n\n| 姓名 | 负责 |\n| --- | --- |\n| 小王 | 研发 |');
    await page.waitForTimeout(400);
    assert((await page.locator('.note-preview h1').count()) === 1, '预览应渲染标题');
    assert((await page.locator('.note-preview table td').count()) === 2, '预览应渲染表格');
    assert((await page.locator('.note-preview .hljs-keyword').count()) >= 1, '代码应高亮');
    await page.locator('.note-preview input[type="checkbox"]').first().click();
    await page.waitForTimeout(300);
    assert((await body.inputValue()).includes('- [x] 确认发布时间'), '勾选预览中的待办应回写源码');
    await page.screenshot({ path: path.join(SHOTS, '07-notes.png') });
    await page.waitForTimeout(1000);

    // 切换到另一篇笔记后立即输入，未保存的内容不应丢失
    await page.locator('.note-item', { hasText: '欢迎使用' }).click();
    await page.locator('.note-item.active', { hasText: '欢迎使用' }).waitFor();
    await page.getByLabel('笔记内容').fill('这是一段尚未保存的内容');
    await page.locator('.note-item', { hasText: '会议纪要' }).click();
    await page.waitForTimeout(300);
    const notes = await api('GET', '/api/notes');
    assert(notes.find((n) => n.title === '欢迎使用个人工作台').content === '这是一段尚未保存的内容', '切换笔记时应自动保存');
  });

  await step('日历：按月查看并为某天添加任务', async () => {
    await page.getByRole('link', { name: '日历' }).click();
    await page.locator('.calendar-grid').waitFor();
    assert((await page.locator('.calendar-cell').count()) === 42, '日历应显示 6 周 × 7 天');
    await page.locator('.calendar-cell.today').click();
    await page.locator('.calendar-side').getByLabel('添加任务').fill('下午茶');
    await page.locator('.calendar-side').getByLabel('添加任务').press('Enter');
    await page.locator('.calendar-side .task-row', { hasText: '下午茶' }).waitFor();
    await page.screenshot({ path: path.join(SHOTS, '08-calendar.png') });
  });

  await step('复盘：统计卡片与图表', async () => {
    await page.getByRole('link', { name: '复盘' }).click();
    await page.locator('.kpi-grid .kpi').first().waitFor();
    assert((await page.locator('.kpi').count()) === 4, '应显示 4 个指标卡');
    assert((await page.locator('.heatmap-cell').count()) === 16 * 7 + 5, '热力图应为 16 周');
    await page.screenshot({ path: path.join(SHOTS, '09-review.png') });
  });

  await step('快捷键：N 新建任务、? 帮助、G 导航', async () => {
    await page.locator('.topbar-title').click();
    await page.keyboard.press('n');
    await page.locator('.new-task-modal').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.new-task-modal').waitFor({ state: 'detached' });
    await page.locator('.topbar-title').click();
    await page.keyboard.press('?');
    await page.locator('.shortcuts-modal').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.topbar-title').click();
    await page.keyboard.press('g');
    await page.keyboard.press('t');
    await page.locator('.today-hero').waitFor();
  });

  await step('命令面板：搜索、打开任务、⌘↵ 直接创建', async () => {
    await page.keyboard.press('Control+k');
    await page.locator('.palette').waitFor();
    await page.locator('.palette-input').fill('周报');
    await page.locator('.palette-item', { hasText: '写周报' }).first().waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, '10-palette.png') });
    await page.keyboard.press('Enter');
    await page.locator('.task-detail', { hasText: '写周报' }).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await page.locator('.palette-input').fill('临时想到的事');
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(400);
    const tasks = await api('GET', '/api/tasks');
    assert(tasks.some((t) => t.title === '临时想到的事'), '⌘↵ 应直接创建任务');
  });

  await step('专注计时：开始、暂停、完成后记录时长', async () => {
    await page.locator('.focus-chip').click();
    await page.locator('.focus-popover').getByRole('button', { name: '开始' }).click();
    await page.waitForTimeout(1500);
    const title = await page.title();
    assert(/^24:5\d · /.test(title), `计时中标签页标题应显示剩余时间，实际「${title}」`);
    await page.locator('.focus-popover').getByRole('button', { name: '暂停' }).click();
    await page.keyboard.press('Escape');
    // 模拟计时即将结束：把结束时间改到 1.2 秒后并刷新
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('workbench.focus'));
      state.running = true;
      state.endsAt = Date.now() + 1200;
      state.remaining = 1500;
      localStorage.setItem('workbench.focus', JSON.stringify(state));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(2600);
    const sessions = await api('GET', '/api/focus-sessions');
    assert(sessions.length === 1 && sessions[0].minutes === 25 && sessions[0].completed, '应记录一次 25 分钟的专注');
    assert((await page.locator('.today-stats .stat-value').nth(2).textContent()) === '25', '今日专注分钟应更新');
  });

  await step('回收站：删除、恢复、彻底删除', async () => {
    await page.getByRole('link', { name: /^任务/ }).click();
    await page.locator('.task-group').first().waitFor();
    const row = page.locator('.task-row', { hasText: '下午茶' });
    await row.hover();
    await row.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('menuitem', { name: '移到回收站' }).click();
    await page.getByRole('link', { name: /^回收站/ }).click();
    await page.locator('.trash-row', { hasText: '下午茶' }).waitFor();
    await page.locator('.trash-row', { hasText: '下午茶' }).getByRole('button', { name: '恢复' }).click();
    await page.locator('.empty-title', { hasText: '回收站是空的' }).waitFor();

    await page.getByRole('link', { name: /^任务/ }).click();
    await page.locator('.task-group').first().waitFor();
    const again = page.locator('.task-row', { hasText: '临时想到的事' });
    await again.hover();
    await again.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('menuitem', { name: '移到回收站' }).click();
    await page.getByRole('link', { name: /^回收站/ }).click();
    await page.locator('.trash-row', { hasText: '临时想到的事' }).getByRole('button', { name: '彻底删除' }).click();
    await page.getByRole('button', { name: '彻底删除' }).last().click();
    await page.locator('.empty-title', { hasText: '回收站是空的' }).waitFor();
    const tasks = await api('GET', '/api/tasks');
    assert(!tasks.some((t) => t.title === '临时想到的事'), '彻底删除后任务不应存在');
  });

  await step('设置：切换深色主题并保存', async () => {
    await page.getByRole('link', { name: '设置' }).click();
    await page.getByRole('radio', { name: '深色' }).click();
    await page.waitForTimeout(200);
    assert((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', '应切换到深色主题');
    await page.screenshot({ path: path.join(SHOTS, '11-settings-dark.png') });
    await page.getByRole('link', { name: /^今日/ }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, '12-today-dark.png') });
  });

  await step('备份：导出 JSON 再导入', async () => {
    await page.getByRole('link', { name: '设置' }).click();
    const before = await api('GET', '/api/bootstrap');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 JSON' }).click(),
    ]);
    const file = path.join(TMP, 'backup.json');
    await download.saveAs(file);
    const payload = JSON.parse(readFileSync(file, 'utf8'));
    assert(payload.version === 1 && payload.data.tasks.length === before.tasks.length, '备份文件应包含全部任务');
    await page.locator('input[type="file"]').setInputFiles(file);
    await page.getByRole('button', { name: '导入并替换' }).click();
    await page.waitForTimeout(600);
    const after = await api('GET', '/api/bootstrap');
    assert(after.tasks.length === before.tasks.length && after.notes.length === before.notes.length, '导入后数据量应一致');
    assert(after.settings.theme === 'dark', '导入后设置应恢复');
  });

  await step('侧边栏可以收起', async () => {
    await page.getByRole('button', { name: '收起侧边栏' }).click();
    assert((await page.locator('.sidebar.collapsed').count()) === 1, '侧边栏应处于收起状态');
    await page.getByRole('button', { name: '展开侧边栏' }).first().click();
    assert((await page.locator('.sidebar.collapsed').count()) === 0, '侧边栏应恢复展开');
  });

  await step('刷新后所有数据仍在', async () => {
    await page.getByRole('link', { name: /^今日/ }).click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.task-row', { hasText: '买牛奶' }).waitFor();
    assert((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', '主题设置应保留');
    assert((await page.locator('.habit-row.done').count()) === 1, '习惯打卡应保留');
    assert((await page.getByLabel('今日小结').inputValue()) === '上午把周报写完了。', '今日小结应保留');
    const notes = await api('GET', '/api/notes');
    assert(notes.find((n) => n.title === '会议纪要').content.includes('- [x] 确认发布时间'), '笔记内容应保留');
    const tasks = await api('GET', '/api/tasks');
    assert(tasks.find((t) => t.title === '晨会').startTime === '11:00', '时间轴修改应保留');
    assert(tasks.find((t) => t.title === '买牛奶').startTime === '14:00', '拖入时间轴的时间应保留');
  });

  await step('窄屏布局', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, '13-mobile.png') });
    await page.getByRole('button', { name: '打开菜单' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, '14-mobile-nav.png') });
  });

  await step('没有控制台错误', async () => {
    assert(consoleErrors.length === 0, `控制台错误：\n${consoleErrors.join('\n')}`);
  });
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} 通过，截图保存在 ${path.relative(ROOT, SHOTS)}`);
process.exit(failed > 0 ? 1 : 0);
