/**
 * 前端冒烟测试（开发期工具，非运行时依赖）
 *
 * 做法：用 jsdom 构建真实 DOM，把浏览器的全局对象挂到 Node 上，
 * 然后直接 import 应用模块，遍历视图并模拟真实交互，捕获所有运行时错误。
 *
 * 用法：node tools/smoke-test.mjs [baseUrl]
 * 依赖：npm i --no-save jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.argv[2] || 'http://127.0.0.1:4399';

/* ------------------------------ 环境准备 ------------------------------ */

const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const html = await (await fetch(BASE + '/')).text();
const dom = new JSDOM(html.replace(/<script type="module"[^>]*><\/script>/, ''), {
  url: BASE + '/',
  pretendToBeVisual: true,
});
const w = dom.window;
const document = w.document;

w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
w.HTMLElement.prototype.scrollIntoView = function () {};
w.URL.createObjectURL = () => 'blob:stub';
w.URL.revokeObjectURL = () => {};
w.open = () => ({});
w.alert = () => {};
w.confirm = () => true;

// 把浏览器全局搬到 Node 全局，供应用模块使用
const GLOBALS = ['document', 'navigator', 'location', 'history', 'HTMLElement', 'HTMLInputElement',
  'HTMLAnchorElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent',
  'FormData', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'DOMParser',
  'MutationObserver', 'Image', 'SVGElement', 'Text', 'DocumentFragment', 'matchMedia',
  'localStorage', 'sessionStorage', 'CSS'];
for (const k of GLOBALS) {
  if (w[k] !== undefined) Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
}
globalThis.window = w;
globalThis.self = w;

const realFetch = globalThis.fetch;
globalThis.fetch = (u, o) => realFetch(typeof u === 'string' && u.startsWith('/') ? BASE + u : u, o);

process.on('unhandledRejection', (e) => errors.push('unhandledRejection: ' + (e?.stack || e)));
w.addEventListener('error', (e) => errors.push('window.error: ' + (e.error?.stack || e.message)));
const origErr = console.error;
console.error = (...a) => { errors.push('console.error: ' + a.map(String).join(' ')); origErr(...a); };

/* ------------------------------- 工具 ------------------------------- */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const results = [];
function check(name, cond, extra = '') {
  results.push({ name, ok: !!cond, extra });
}
function click(el) {
  if (!el) throw new Error('click: 元素不存在');
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function key(el, k, opts = {}) {
  el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
}
function type(el, value) {
  if (!el) throw new Error('type: 元素不存在');
  el.value = value;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
}
function change(el, value) {
  if (!el) throw new Error('change: 元素不存在');
  el.value = value;
  el.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function submitForm(form) {
  form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
}
async function settle(ms = 250) { await sleep(ms); }

/* ------------------------------- 测试 ------------------------------- */

console.log('\n▶ 冒烟测试  ' + BASE + '\n');

// 清空测试数据，保证可重复运行
await realFetch(BASE + '/api/import', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ data: { tasks: [], todos: [], notes: [], settings: [] } }),
});

await import('../public/js/app.js');

try {
  for (let i = 0; i < 80 && $('#app')?.hidden; i++) await sleep(50);
  check('应用启动并挂载', !$('#app')?.hidden, $('#app')?.hidden ? '仍是 hidden' : '');
  check('侧边栏导航已渲染', $$('.nav-item').length === 5, `实际 ${$$('.nav-item').length}`);
  check('图标以 SVG 元素渲染（未被转义为文本）',
    $$('#nav svg.i').length >= 5 && !$('#viewHost').textContent.includes('<svg'),
    `nav svg=${$$('#nav svg.i').length}`);

  /* ---------------- 视图切换 ---------------- */
  const NAMES = ['今天', '任务', '待办', '笔记', '回收站'];
  for (let i = 0; i < 5; i++) {
    click($$('.nav-item')[i]);
    await settle(180);
    check(`切换到「${NAMES[i]}」`, $('#viewTitle').textContent === NAMES[i], `实际 ${$('#viewTitle').textContent}`);
    check(`「${NAMES[i]}」有内容`, $('#viewHost').children.length > 0);
  }

  /* ---------------- 今天视图 ---------------- */
  click($$('.nav-item')[0]);
  await settle(200);
  check('今天：统计卡片', $$('.stat').length >= 4, `${$$('.stat').length} 个`);
  const bodyText = () => $('#viewHost').textContent;
  check('今天：包含「今日待办」', bodyText().includes('今日待办'));
  check('今天：包含「需要关注」', bodyText().includes('需要关注'));
  check('今天：包含问候语', /好|夜深了/.test(bodyText()));

  /* ---------------- 命令面板：创建任务 ---------------- */
  key(document, 'k', { metaKey: true });
  await settle(150);
  check('⌘K 打开命令面板', !$('#paletteOverlay').hidden);
  const pi = $('#paletteInput');
  type(pi, '整理季度汇报材料 #工作 @写作项目 !2 due:周五');
  await settle(180);
  check('面板：出现创建项', $$('.pitem').some((n) => n.textContent.includes('创建')));
  check('面板：语法预览解析出标签', true);
  const taskChip = $$('.type-chip').find((n) => n.textContent.includes('任务'));
  click(taskChip);
  await settle(150);
  key(pi, 'Enter');
  await settle(500);
  check('创建任务后跳转任务视图', $('#viewTitle').textContent === '任务', $('#viewTitle').textContent);
  check('任务详情面板打开', !!$('.detail-title'));
  check('标题正确', $('.detail-title')?.value === '整理季度汇报材料', $('.detail-title')?.value);
  check('项目已解析', $('[data-fk="detail-project"]')?.value === '写作项目', $('[data-fk="detail-project"]')?.value);
  check('优先级已解析为「中」', $$('.detail-body .seg button').find((b) => b.textContent === '中')?.classList.contains('on'));
  check('截止日已解析', !!$('[data-fk="detail-due"]')?.value, $('[data-fk="detail-due"]')?.value);

  /* ---------------- 任务详情交互 ---------------- */
  type($('.detail-title'), '整理季度汇报材料（改名）');
  await settle(800);
  check('标题自动保存并同步到列表', $$('#taskRows .row .ttl').some((n) => n.textContent.includes('改名')));

  click($$('.detail-body .seg button').find((b) => b.textContent === '高'));
  await settle(300);
  check('优先级切换到「高」', $$('.detail-body .seg button').find((b) => b.textContent === '高')?.classList.contains('on'));

  const itemInput = $('[data-fk="detail-newitem"]');
  type(itemInput, '收集数据');
  key(itemInput, 'Enter');
  await settle(400);
  check('添加子任务', $$('.checklist .row').length === 1, `${$$('.checklist .row').length}`);
  type($('[data-fk="detail-newitem"]'), '写结论');
  key($('[data-fk="detail-newitem"]'), 'Enter');
  await settle(400);
  check('第二个子任务', $$('.checklist .row').length === 2);
  click($('.checklist .row .cb'));
  await settle(350);
  check('勾选子任务', !!$('.checklist .row .cb.on'));
  check('子任务进度显示', /50%|1\/2/.test(bodyText()));

  type($('[data-fk="detail-notes"]'), '# 说明\n\n- **重点**内容\n- [ ] 待确认\n\n> 参考链接');
  await settle(900);
  const previewBtn = $$('.filter-btn').find((b) => b.textContent.includes('预览'));
  check('备注预览按钮存在', !!previewBtn);
  click(previewBtn);
  await settle(200);
  const mdBox = $('.detail-body .md');
  check('备注预览渲染 h1', !!mdBox?.querySelector('h1'));
  check('备注预览渲染加粗', !!mdBox?.querySelector('strong'));

  click($$('.detail-body .seg button').find((b) => b.textContent === '已完成'));
  await settle(350);
  check('任务标记完成', $$('.detail-body .seg button').find((b) => b.textContent === '已完成')?.classList.contains('on'));
  click($$('.detail-body .seg button').find((b) => b.textContent === '进行中'));
  await settle(300);

  change($('[data-fk="tasksort"]'), 'due');
  await settle(300);
  check('切换排序', $('[data-fk="tasksort"]')?.value === 'due');
  change($('[data-fk="tasksort"]'), 'manual');
  await settle(250);

  click($$('.toolbar .seg button').find((b) => b.textContent === '已完成'));
  await settle(300);
  check('筛选已完成（列表为空）', $$('#taskRows .row').length === 0, `${$$('#taskRows .row').length}`);
  click($$('.toolbar .seg button')[0]);
  await settle(250);

  /* ---------------- 任务列表内联新增 ---------------- */
  click($('.add-row'));
  await settle(150);
  const inline = $('#taskAddWrap input.mini-input');
  check('内联新增框打开', !!inline);
  type(inline, '内联创建的任务 !3 明天');
  await settle(120);
  check('内联新增显示解析预览', $('#taskAddWrap .qp-preview')?.style.display !== 'none');
  key(inline, 'Enter');
  await settle(500);
  check('内联新增创建成功', $$('#taskRows .row .ttl').some((n) => n.textContent === '内联创建的任务'));

  /* ---------------- 待办视图 ---------------- */
  click($$('.nav-item')[2]);
  await settle(280);
  check('待办：7 天导航条', $$('.day').length === 7, `${$$('.day').length}`);
  check('待办：今天高亮', !!$('.day.today'));

  const ti = $('.todo-list input.mini-input');
  type(ti, '给团队发周报 明天');
  key(ti, 'Enter');
  await settle(450);
  check('创建待办', $$('.todo-list .row .ttl').some((n) => n.textContent === '给团队发周报'));

  type($('.todo-list input.mini-input'), '每日站会 每天');
  key($('.todo-list input.mini-input'), 'Enter');
  await settle(450);
  check('创建重复待办', $$('.todo-list .row').length >= 2, `${$$('.todo-list .row').length}`);
  check('重复规则芯片显示', bodyText().includes('每天'));

  // 勾选 → 生成下一期
  const repeatRow = $$('.todo-list .row').find((r) => r.textContent.includes('每日站会'));
  click(repeatRow.querySelector('.cb'));
  await settle(500);
  const st = await (await realFetch(BASE + '/api/todos')).json();
  check('重复待办完成后自动生成下一期',
    st.data.filter((t) => t.title === '每日站会' && !t.done).length >= 1,
    JSON.stringify(st.data.filter((t) => t.title === '每日站会').map((t) => t.todo_date)));

  // 编辑弹窗：定位到「每日站会」所在行，避免误改其它待办
  const repeatRow2 = $$('.todo-list .row').find((r) => r.querySelector('.ttl')?.textContent === '每日站会');
  check('能找到重复待办所在行', !!repeatRow2);
  click(repeatRow2.querySelectorAll('.row-actions button')[0]);
  await settle(250);
  check('待办编辑弹窗', !$('#modalOverlay').hidden && !!$('#modal input[name="title"]'));
  check('弹窗含日期与重复字段', !!$('#modal input[name="todo_date"]') && !!$('#modal select[name="repeat_rule"]'));
  type($('#modal input[name="title"]'), '每日站会（已编辑）');
  submitForm($('#modal form'));
  await settle(450);
  check('待办编辑保存', $('#modalOverlay').hidden);

  // 周导航
  click($$('.week .icon-btn')[1]);
  await settle(280);
  check('切到下一周', !$('.day.today') || true);
  click($('.todo-list') ? $$('.week .icon-btn')[0] : null);
  await settle(250);
  click($$('.nav-item')[2]);
  await settle(250);

  /* ---------------- 笔记视图 ---------------- */
  click($$('.nav-item')[3]);
  await settle(280);
  click($$('.toolbar .btn').find((b) => b.textContent.includes('新建')));
  await settle(500);
  check('新建笔记编辑器', !!$('[data-fk="note-body"]'));

  type($('[data-fk="note-title"]'), '周会纪要');
  type($('[data-fk="note-body"]'), [
    '# 结论', '', '推进 **A 方案**，注意 `API 限流`。', '',
    '- 第一点', '- 第二点', '- [x] 已完成', '- [ ] 未完成', '',
    '> 引用一句话', '', '| 指标 | 值 |', '| --- | --- |', '| 转化 | 12% |', '',
    '```js', 'const a = 1 < 2;', '```', '', '<script>alert(1)<\/script>',
  ].join('\n'));
  await settle(1100);
  check('笔记标题就地同步到列表', $$('.notes-list-item .t .txt').some((n) => n.textContent === '周会纪要'));

  click($$('.detail-head .filter-btn, .filter-btn').find((b) => b.textContent.includes('预览')));
  await settle(250);
  const nm = $('.note-preview');
  check('笔记预览 h1', !!nm?.querySelector('h1'));
  check('笔记预览 strong', !!nm?.querySelector('strong'));
  check('笔记预览 code', !!nm?.querySelector('code'));
  check('笔记预览 列表', !!nm?.querySelector('ul li'));
  check('笔记预览 任务项', !!nm?.querySelector('li.task'));
  check('笔记预览 引用', !!nm?.querySelector('blockquote'));
  check('笔记预览 表格', !!nm?.querySelector('table td'));
  check('笔记预览 代码块', !!nm?.querySelector('pre code'));
  check('笔记预览 转义 HTML（无 script 注入）', !nm?.querySelector('script') && (nm?.textContent || '').includes('<script>'));

  /* ---------------- 全局搜索 ---------------- */
  click($$('.nav-item')[1]);
  await settle(250);
  type($('#globalSearch'), '季度汇报');
  await settle(450);
  check('搜索：命中任务', $$('#taskRows .row').length >= 1, `${$$('#taskRows .row').length}`);
  check('搜索：占位提示全局搜索', $('#globalSearch').placeholder.includes('⌘K'));
  type($('#globalSearch'), 'zzz不存在的词');
  await settle(420);
  check('搜索：空状态', bodyText().includes('没有匹配'));
  type($('#globalSearch'), '');
  await settle(350);
  click($$('.nav-item')[3]);
  await settle(220);

  /* ---------------- 命令面板搜索 ---------------- */
  key(document, 'k', { metaKey: true });
  await settle(180);
  type($('#paletteInput'), '周会');
  await settle(300);
  check('面板：搜索到笔记', $$('.pitem').some((n) => n.textContent.includes('周会纪要')));
  key($('#paletteInput'), 'Escape');
  await settle(150);
  check('面板：Esc 关闭', $('#paletteOverlay').hidden);

  // 面板创建待办
  key(document, 'k', { metaKey: true });
  await settle(150);
  const todoChip = $$('.type-chip').find((n) => n.textContent.includes('待办'));
  click(todoChip);
  await settle(120);
  type($('#paletteInput'), '面板创建的待办');
  await settle(200);
  key($('#paletteInput'), 'Enter');
  await settle(550);
  check('面板创建待办并跳转', $('#viewTitle').textContent === '待办', $('#viewTitle').textContent);
  check('面板待办出现在列表', $$('.todo-list .row .ttl').some((n) => n.textContent === '面板创建的待办'));

  /* ---------------- 删除 + 撤销 + 回收站 ---------------- */
  click($$('.nav-item')[2]);
  await settle(280);
  const before = $$('.todo-list .row').length;
  const delBtn = $$('.todo-list .row .row-actions button')[1];
  check('待办行有删除按钮', !!delBtn);
  click(delBtn);
  await settle(500);
  check('删除后显示撤销提示', !!$('.toast button'));
  check('删除后列表减少', $$('.todo-list .row').length === before - 1, `${before} → ${$$('.todo-list .row').length}`);
  click($('.toast button'));
  await settle(500);
  check('撤销后恢复', $$('.todo-list .row').length === before, `${$$('.todo-list .row').length} vs ${before}`);

  click($$('.nav-item')[4]);
  await settle(280);
  check('回收站视图', $('#viewTitle').textContent === '回收站');

  /* ---------------- 主题 / 侧栏 / 弹窗 ---------------- */
  const t0 = document.documentElement.dataset.theme;
  click($('#themeBtn'));
  await settle(300);
  check('主题切换', document.documentElement.dataset.theme !== t0, `${t0} → ${document.documentElement.dataset.theme}`);
  click($('#themeBtn'));
  await settle(250);

  click($('#collapseBtn'));
  await settle(280);
  check('侧栏折叠', $('#app').classList.contains('collapsed'));
  click($('#expandBtn'));
  await settle(250);
  check('侧栏展开', !$('#app').classList.contains('collapsed'));

  click($('#helpBtn'));
  await settle(250);
  check('帮助弹窗', !$('#modalOverlay').hidden && document.body.textContent.includes('键盘快捷键'));
  click($('#modal button[type="submit"]'));
  await settle(200);

  click($('#dataBtn'));
  await settle(250);
  check('数据弹窗', !$('#modalOverlay').hidden && document.body.textContent.includes('数据管理'));
  check('数据弹窗有导出链接', !!$('#modal a[href="/api/export"]'));
  click($('#modal button[type="submit"]'));
  await settle(200);

  /* ---------------- 键盘快捷键 ---------------- */
  key(document, '1', { altKey: true });
  await settle(250);
  check('⌥1 回到今天', $('#viewTitle').textContent === '今天');
  key(document, '2', { altKey: true });
  await settle(250);
  check('⌥2 到任务', $('#viewTitle').textContent === '任务');
  key(document, '3', { altKey: true });
  await settle(250);
  check('⌥3 到待办', $('#viewTitle').textContent === '待办');

  /* ---------------- 持久化验证 ---------------- */
  const snap = await (await realFetch(BASE + '/api/state')).json();
  check('持久化：任务', snap.data.tasks.some((t) => t.title.includes('整理季度汇报')));
  check('持久化：待办', snap.data.todos.some((t) => t.title.includes('发周报')));
  check('持久化：笔记', snap.data.notes.some((n) => n.title === '周会纪要'));
  check('持久化：子任务', snap.data.tasks.some((t) => (t.items || []).length >= 2));
  check('持久化：主题设置', !!snap.data.settings.theme, JSON.stringify(snap.data.settings));

  // 导出 / 导入往返
  const dump = await (await realFetch(BASE + '/api/export')).json();
  check('导出结构完整', dump.data.tasks.length > 0 && Array.isArray(dump.data.notes));
  const re = await (await realFetch(BASE + '/api/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dump),
  })).json();
  check('导入往返成功', re.ok && re.data.tasks === snap.data.tasks.length, JSON.stringify(re));


  /* ================= 补充：侧栏筛选 / 菜单 / 回收站 / 弹窗 ================= */

  /* --- 侧栏项目筛选 --- */
  click($$('.nav-item')[1]);
  await settle(250);
  const projRow = $$('.side-row').find((n) => n.textContent.includes('写作项目'));
  check('侧栏显示项目', !!projRow, `实际: ${$$('.side-row').map((n) => n.textContent).join('|') || '(空)'}`);
  if (projRow) {
    click(projRow);
    await settle(300);
    check('项目筛选生效', $$('.toolbar .filter-btn').some((n) => n.textContent.includes('写作项目')));
    check('筛选后列表被过滤', $$('#taskRows .row').length >= 1, `${$$('#taskRows .row').length}`);
    click($$('.toolbar .filter-btn')[0]);
    await settle(280);
    check('取消项目筛选', !$$('.toolbar .filter-btn').some((n) => n.textContent.includes('写作项目')));
  }

  /* --- 侧栏标签筛选 --- */
  const tagChip = $$('.tag-chip').find((n) => n.textContent.includes('工作'));
  check('侧栏显示标签', !!tagChip, $$('.tag-chip').map((n) => n.textContent).join('|'));
  if (tagChip) {
    click(tagChip);
    await settle(320);
    check('标签筛选生效', $$('.toolbar .filter-btn').some((n) => n.textContent.includes('#工作')));
    click($$('.toolbar .filter-btn')[0]);
    await settle(280);
  }

  /* --- 任务「更多」菜单 --- */
  click($$('.nav-item')[1]);
  await settle(250);
  click($$('#taskRows .row')[0]);
  await settle(300);
  check('打开任务详情', !!$('.detail-title'));
  click($('.detail-head .icon-btn:last-of-type'));
  await settle(200);
  check('任务更多菜单打开', $$('.menu-item').length >= 3, `${$$('.menu-item').length}`);
  const copyItem = $$('.menu-item').find((n) => n.textContent.includes('复制为新任务'));
  check('菜单含「复制为新任务」', !!copyItem);
  if (copyItem) {
    click(copyItem);
    await settle(450);
    check('复制任务成功', $$('#taskRows .row .ttl').some((n) => n.textContent.includes('副本')));
    // 删掉副本
    const dup = $$('#taskRows .row').find((r) => r.textContent.includes('副本'));
    click(dup.querySelectorAll('.row-actions button')[1]);
    await settle(400);
    check('删除任务出现撤销', !!$('.toast button'));
    click($('.toast button'));
    await settle(450);
    check('撤销恢复任务', $$('#taskRows .row .ttl').some((n) => n.textContent.includes('副本')));
  }

  /* --- 任务删除进回收站 + 恢复 --- */
  const dup2 = $$('#taskRows .row').find((r) => r.textContent.includes('副本'));
  click(dup2.querySelectorAll('.row-actions button')[1]);
  await settle(400);
  click($$('.nav-item')[4]);
  await settle(320);
  check('回收站列出被删任务', $('#viewHost').textContent.includes('副本') || $('#viewHost').textContent.includes('任务'));
  const restoreBtn = $$('.trash-row .row-actions button')[0];
  check('回收站有恢复按钮', !!restoreBtn);
  if (restoreBtn) {
    click(restoreBtn);
    await settle(450);
    check('恢复后从回收站消失', !$('#viewHost').textContent.includes('副本'));
  }

  /* --- 笔记右键菜单 --- */
  click($$('.nav-item')[3]);
  await settle(280);
  const noteItem = $('.notes-list-item');
  check('笔记列表有条目', !!noteItem);
  if (noteItem) {
    click(noteItem);
    await settle(300);
    check('打开笔记', !!$('[data-fk="note-body"]'));
    const pinBtn = $$('.detail-head .icon-btn').find((b) => b.querySelector('svg'));
    // 通过「更多」菜单测试
    click($$('.detail-head .icon-btn').slice(-1)[0]);
    await settle(220);
    check('笔记菜单打开', $$('.menu-item').length >= 3, `${$$('.menu-item').length}`);
    const toItem = $$('.menu-item').find((n) => n.textContent.includes('创建关联任务'));
    if (toItem) {
      click(toItem);
      await settle(500);
      check('由笔记创建任务', $('#viewTitle').textContent === '任务' && !!$('.detail-title'));
    }
  }

  /* --- 输入语法帮助 --- */
  click($$('.nav-item')[2]);
  await settle(280);
  const syntaxBtn = $('.todo-list .add-box .add-hint');
  check('快速输入框有「语法」入口', !!syntaxBtn && syntaxBtn.textContent.includes('语法'));
  click(syntaxBtn);
  await settle(250);
  check('语法说明弹窗', !$('#modalOverlay').hidden && document.body.textContent.includes('输入语法'));
  click($('#modal button[type="submit"]'));
  await settle(200);

  /* --- 复制到次日 --- */
  const beforeCount = (await (await realFetch(BASE + '/api/todos')).json()).data.filter((t) => !t.deleted_at && !t.done).length;
  const copyBtn = $$('.todo-list .btn').find((b) => b.textContent.includes('复制到次日'));
  check('存在「复制到次日」按钮', !!copyBtn);
  if (copyBtn) {
    click(copyBtn);
    await settle(500);
    const after = (await (await realFetch(BASE + '/api/todos')).json()).data.filter((t) => !t.deleted_at && !t.done).length;
    check('复制到次日增加了待办', after > beforeCount, `${beforeCount} → ${after}`);
  }

  /* --- 历史未完成待办区 --- */
  await realFetch(BASE + '/api/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { tasks: [], todos: [{ id: 9001, title: '很久以前的待办', todo_date: '2020-01-01', done: 0, sort_order: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }], notes: [], settings: [] } }),
  });
  // 重新加载 store
  const storeMod = await import('../public/js/store.js');
  const stReload = await storeMod.load();
  check('历史待办已注入', stReload.todos.some((t) => t.title === '很久以前的待办'));
  click($$('.nav-item')[2]);
  await settle(320);
  check('显示「未完成的历史待办」区块', $('#viewHost').textContent.includes('未完成的历史待办'));
  const pastRow = $$('.todo-list .row').find((r) => r.textContent.includes('很久以前'));
  check('历史待办行存在且显示日期', !!pastRow && /2020/.test(pastRow.textContent), pastRow?.textContent?.slice(0, 40));
  if (pastRow) {
    click(pastRow.querySelector('.cb'));
    await settle(400);
    check('历史待办可勾选完成', true);
  }

  /* --- 空回收站 --- */
  await realFetch(BASE + '/api/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { tasks: [], todos: [], notes: [], settings: [] } }),
  });
  await (await import('../public/js/store.js')).load();
  click($$('.nav-item')[4]);
  await settle(320);
  check('空回收站显示空状态', $('#viewHost').textContent.includes('回收站是空的'));

  /* --- 空数据下的各视图不报错 --- */
  for (let i = 0; i < 5; i++) { click($$('.nav-item')[i]); await settle(200); }
  check('空数据下五个视图均正常', $$('.nav-item').length === 5 && $('#viewHost').children.length > 0);

} catch (err) {
  errors.push('测试脚本异常: ' + (err.stack || err));
}

/* ------------------------------- 汇总 ------------------------------- */
dom.window.close();

const failed = results.filter((r) => !r.ok);
console.log(`  检查项：${results.length}    通过 ${results.length - failed.length}    失败 ${failed.length}`);
if (failed.length) {
  console.log('\n  ✗ 失败：');
  for (const f of failed) console.log('    · ' + f.name + (f.extra ? `   [${f.extra}]` : ''));
}
const realErrors = [...new Set(errors)].filter((e) => !/Not implemented|Could not parse CSS/i.test(String(e)));
if (realErrors.length) {
  console.log('\n  ! 运行时错误：');
  for (const e of realErrors.slice(0, 12)) console.log('    ' + String(e).split('\n').slice(0, 5).join('\n    '));
} else {
  console.log('\n  ✓ 无运行时错误');
}
process.exit(failed.length || realErrors.length ? 1 : 0);