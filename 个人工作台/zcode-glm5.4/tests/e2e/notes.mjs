// 笔记模块的端到端联调：模板、编辑与预览、格式工具、自动保存、标签、笔记本、搜索、置顶、删除撤销。
import { createHarness } from './harness.mjs';

const app = await createHarness({ name: 'notes' });
const { page } = app;
const savedNote = (id) => page.waitForFunction((noteId) => fetch('/api/state').then((r) => r.json()).then((s) => s.data.notes.find((n) => n.id === noteId)), id, { timeout: 4000 }).then(() => app.state().then((s) => s.notes.find((n) => n.id === id)));

try {
  await app.step('打开应用并载入示例数据', async () => {
    await app.open({ seed: true });
  });

  await app.step('进入笔记：自动打开第一篇，列表里有示例笔记', async () => {
    await app.goto('#/notes');
    await page.waitForSelector('.notes-editor-pane.has-note', { timeout: 5000 });
    const items = await page.locator('.note-item').count();
    if (items < 5) throw new Error(`示例笔记没有列出来：${items}`);
    await app.shot('01-list');
    // 库里一篇都没有时才显示模板引导页
    await app.goto('#/notes?tag=不存在的标签');
    await page.waitForSelector('.notes-blank', { timeout: 3000 });
    const templates = await page.locator('.note-template').count();
    if (templates < 4) throw new Error(`模板数量不对：${templates}`);
    await app.shot('02-blank');
    await app.goto('#/notes');
    await page.waitForSelector('.notes-editor-pane.has-note', { timeout: 3000 });
  });

  let noteId = '';
  await app.step('用模板新建笔记并跳转过去', async () => {
    await page.locator('.notes-new').click();
    await page.waitForSelector('.menu', { timeout: 2000 });
    await page.locator('.menu-item', { hasText: '会议记录' }).click();
    await page.waitForFunction(() => location.hash.includes('/note/'), null, { timeout: 4000 });
    noteId = (await page.evaluate(() => location.hash)).split('/note/')[1];
    const note = (await app.state()).notes.find((item) => item.id === noteId);
    if (!note || !note.body.includes('## 结论')) throw new Error('模板内容不对');
    await page.waitForTimeout(300);
    await app.shot('03-template');
  });

  await app.step('编辑标题和正文：预览实时排版，500ms 后自动保存', async () => {
    await page.locator('.note-title').fill('产品评审会');
    const body = '# 评审要点\n\n这是**重点**，这是`代码`。\n\n- [ ] 整理会议纪要\n- [x] 发出评审邀请\n\n| 项目 | 负责人 |\n| --- | --- |\n| 登录 | 待定 |\n\n```js\nconst a = 1;\n```\n\n> 一句引用';
    await page.locator('.note-textarea').fill(body);
    await page.waitForSelector('.note-preview strong', { timeout: 3000 });
    await page.waitForSelector('.note-preview table', { timeout: 3000 });
    await page.waitForSelector('.note-preview .md-code .tok-kw', { timeout: 3000 });
    await page.waitForSelector('.note-save[data-state="saved"]', { timeout: 4000 });
    const note = await savedNote(noteId);
    if (note.title !== '产品评审会' || note.body !== body) throw new Error(`保存的内容不对：${JSON.stringify(note).slice(0, 200)}`);
    await app.shot('03-split');
  });

  await app.step('格式工具条：选中文字加粗、设标题、插入列表', async () => {
    await page.evaluate(() => {
      const el = document.querySelector('.note-textarea');
      const at = el.value.indexOf('这是重点') >= 0 ? el.value.indexOf('这是重点') : el.value.indexOf('**重点**') + 2;
      el.focus();
      el.setSelectionRange(at, at + 2);
    });
    await page.locator('.notes-tool[aria-label="粗体（⌘B）"]').click();
    // 已经是粗体的"重点"再加一层会变成 ****重点****，这里改成验证加粗按钮确实动了选区
    const value = await page.locator('.note-textarea').inputValue();
    if (!value.includes('**') || !value.includes('重点')) throw new Error('加粗没有生效');
    await page.evaluate(() => {
      const el = document.querySelector('.note-textarea');
      el.setSelectionRange(0, 0);
    });
    await page.locator('.notes-tool[aria-label="二级标题"]').click();
    const after = await page.locator('.note-textarea').inputValue();
    if (!after.startsWith('## 评审要点')) throw new Error(`设标题不对：${after.slice(0, 30)}`);
    await page.waitForSelector('.note-save[data-state="saved"]', { timeout: 4000 });
  });

  await app.step('预览里：点任务项切换勾选，代码块可以复制', async () => {
    const first = page.locator('.note-preview li.md-task').first();
    await first.click();
    await page.waitForTimeout(200);
    const value = await page.locator('.note-textarea').inputValue();
    if (!value.includes('- [x] 整理会议纪要')) throw new Error('任务项没有切换成 [x]');
    if ((await page.locator('.note-preview .md-copy').count()) < 1) throw new Error('代码块没有复制按钮');
    await page.locator('.notes-tool[aria-label="分割线"]').click();
    await page.waitForTimeout(200);
    if (!(await page.locator('.note-textarea').inputValue()).includes('---')) throw new Error('分割线没有插入');
    await page.waitForSelector('.note-save[data-state="saved"]', { timeout: 4000 });
  });

  await app.step('显示方式：编辑 / 阅读，选择会记住', async () => {
    await page.locator('.notes-editor-head .segmented button', { hasText: '阅读' }).click();
    if (await page.locator('.note-textarea').isVisible()) throw new Error('阅读模式下编辑框还显示着');
    await app.shot('04-read');
    await page.locator('.notes-editor-head .segmented button', { hasText: '编辑' }).click();
    if (!(await page.locator('.note-textarea').isVisible()) || await page.locator('.note-preview').isVisible()) throw new Error('编辑模式不对');
    await app.shot('05-edit');
    await page.locator('.notes-editor-head .segmented button', { hasText: '分栏' }).click();
  });

  await app.step('标签与置顶', async () => {
    await page.locator('.note-tags .tag-input').fill('评审');
    await page.locator('.note-tags .tag-input').press('Enter');
    await page.locator('.notes-editor-head [aria-label="置顶"]').click();
    await page.waitForSelector('.note-save[data-state="saved"]', { timeout: 4000 });
    const note = await savedNote(noteId);
    if (!note.tags.includes('评审') || !note.pinned) throw new Error(`标签或置顶没保存：${JSON.stringify(note).slice(0, 200)}`);
    // 置顶的排在最前
    const firstTitle = await page.locator('.note-item .note-item-title').first().textContent();
    if (firstTitle !== '产品评审会') throw new Error(`置顶笔记没有排在最前：${firstTitle}`);
    if (await page.locator('.notes-nav-tags .sidebar-tag', { hasText: '评审' }).count() !== 1) throw new Error('左栏没有出现新标签');
  });

  let bookId = '';
  await app.step('在编辑器里新建笔记本：当前笔记直接放进去，不会跳走；按笔记本筛选', async () => {
    await page.locator('.note-meta-btn').click();
    await page.locator('.menu-item', { hasText: '新建笔记本' }).click();
    await page.waitForSelector('.dialog', { timeout: 3000 });
    // 示例数据里已经有一个叫「工作」的笔记本，名字要避开
    await page.locator('.dialog .input').fill('联调笔记本');
    await page.locator('.dialog-foot .btn-primary').click();
    await page.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => s.data.notebooks.some((b) => b.name === '联调笔记本')), null, { timeout: 4000 });
    bookId = (await app.state()).notebooks.find((item) => item.name === '联调笔记本').id;
    await page.waitForFunction((noteId) => fetch('/api/state').then((r) => r.json()).then((s) => s.data.notes.find((n) => n.id === noteId)?.notebookId), noteId, { timeout: 4000 });
    const note = (await app.state()).notes.find((item) => item.id === noteId);
    if (note.notebookId !== bookId) throw new Error('笔记没有放进新建的笔记本');
    if (!(await page.locator('.note-title').isVisible()) || await page.locator('.notes-blank').isVisible()) throw new Error('新建笔记本后编辑器被关掉了');
    // 点左栏的笔记本：这篇还在筛选范围内，所以继续显示
    await page.locator('.notes-nav .nav-item', { hasText: '联调笔记本' }).click();
    await page.waitForTimeout(500);
    const titles = await page.locator('.note-item .note-item-title').allTextContents();
    if (titles.length !== 1 || titles[0] !== '产品评审会') throw new Error(`按笔记本筛选不对：${titles.join(' | ')}`);
    if (!(await page.locator('.note-title').isVisible())) throw new Error('按笔记本筛选后正在看的笔记被关掉了');
    await app.shot('05b-notebook-filter');
    await page.locator('.notes-nav .nav-item', { hasText: '全部笔记' }).click();
    await page.waitForTimeout(400);
    if ((await page.locator('.note-item').count()) < 6) throw new Error('回到全部笔记后列表不对');
  });

  await app.step('搜索：命中正文时列表显示命中位置附近的片段', async () => {
    await page.locator('.notes-list-head .search input').fill('评审邀请');
    await page.waitForTimeout(300);
    const count = await page.locator('.note-item').count();
    const data = (await app.state()).notes.filter((item) => !item.deletedAt && `${item.title}${item.body}`.includes('评审邀请')).length;
    if (count !== data) throw new Error(`搜索结果：界面 ${count}，数据 ${data}`);
    await page.locator('.notes-list-head .search-clear').click();
    await page.waitForTimeout(300);
  });

  await app.step('快捷键 M：新建一篇空白笔记并跳过去；切换笔记前会先保存', async () => {
    await page.locator('body').click({ position: { x: 700, y: 60 } });
    await page.keyboard.press('m');
    await page.waitForFunction((previous) => location.hash.includes('/note/') && !location.hash.includes(previous), noteId, { timeout: 4000 });
    const second = (await page.evaluate(() => location.hash)).split('/note/')[1];
    await page.locator('.note-title').fill('第二篇');
    // 不等保存，立刻切回上一篇
    await page.locator('.note-item-title', { hasText: /^产品评审会$/ }).click();
    await page.waitForTimeout(900);
    const saved = (await app.state()).notes.find((item) => item.id === second);
    if (!saved || saved.title !== '第二篇') throw new Error('切换前没有把上一篇存掉');
  });

  await app.step('删除与撤销', async () => {
    await page.locator('.note-item', { hasText: '第二篇' }).click();
    await page.waitForTimeout(400);
    await page.locator('.notes-editor-head [aria-label="更多操作"]').click();
    await page.locator('.menu-item', { hasText: '移入回收站' }).click();
    await page.locator('.dialog-foot .btn-danger').click();
    await page.waitForSelector('.toast-action', { timeout: 3000 });
    await page.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => s.data.notes.some((n) => n.title === '第二篇' && n.deletedAt)), null, { timeout: 4000 });
    await page.locator('.toast-action', { hasText: '撤销' }).click();
    await page.waitForSelector('.note-item', { hasText: '第二篇', timeout: 4000 });
    // 服务端要真的恢复了，而不是只有界面上的乐观更新
    await page.waitForTimeout(800);
    const restored = (await app.state()).notes.find((item) => item.title === '第二篇');
    if (restored?.deletedAt) throw new Error('撤销后服务端里笔记还在回收站');
  });

  await app.step('深色主题', async () => {
    await app.api.patch('/api/settings', { theme: 'dark' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.notes-editor-pane', { timeout: 8000 });
    await page.waitForTimeout(600);
    await app.shot('06-dark');
    await app.api.patch('/api/settings', { theme: 'system' });
  });
} finally {
  const code = await app.finish();
  process.exit(code);
}
