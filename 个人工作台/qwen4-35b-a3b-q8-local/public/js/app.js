/* 应用入口：路由、侧边栏、快捷键、全局搜索 */
import { h, $, $$, today, longDate, weekdayCn, debounce, esc, relTime } from './util.js';
import { icon } from './icons.js';
import { state, actions, onChange, applyTheme, load, openTasks, todosOf, notesAlive, allProjects, tags, todoStats, overdueTasks } from './store.js';
import { toast, openModal, closeModal, openMenu, closeMenu, confirmDialog } from './ui.js';
import { openPalette, closePalette, paletteOpen, initPalette } from './palette.js';
import { showQuickHelp } from './quickadd.js';
import { api } from './api.js';
import { renderToday } from './views/today.js';
import { renderTasks } from './views/tasks.js';
import { renderTodos, editTodo } from './views/todos.js';
import { renderNotes } from './views/notes.js';
import { renderTrash } from './views/trash.js';

const VIEWS = {
  today: { label: '今天', icon: 'today', render: renderToday, meta: () => ({ title: '今天', subtitle: longDate(today()) }) },
  tasks: { label: '任务', icon: 'target', render: renderTasks, meta: () => tasksMeta() },
  todos: { label: '待办', icon: 'checks', render: renderTodos, meta: () => todosMeta() },
  notes: { label: '笔记', icon: 'note', render: renderNotes, meta: () => notesMeta() },
  trash: { label: '回收站', icon: 'trash', render: renderTrash, meta: () => ({ title: '回收站', subtitle: '删除的内容可恢复' }) },
};

const viewHost = () => $('#viewHost');
let currentView = null;
let rerenderQueued = false;

/* -------------------------------- 启动 -------------------------------- */

async function boot() {
  try {
    await load();
  } catch (err) {
    document.body.innerHTML = `<div style="padding:48px;text-align:center;font-family:system-ui">
      <h2>无法加载数据</h2><p style="color:#888">${esc(err.message)}</p>
      <p style="color:#888;font-size:13px">请确认本地服务已启动：<code>node server/index.js</code></p></div>`;
    return;
  }

  applyTheme();
  $('#app').hidden = false;
  const _t = today();
  $('#brandDate').textContent = `${Number(_t.slice(5, 7))}/${Number(_t.slice(8))} ${weekdayCn(_t).replace('星期', '周')}`;

  bindChrome();
  initPalette(ctx);
  renderSidebar();
  onChange((reason) => scheduleRender(reason));
  go(state.ui.view || 'today', {});

  // 跨天自动刷新"今天"
  setInterval(() => {
    if (today() !== state.today) { state.today = today(); scheduleRender('midnight'); }
  }, 60 * 1000);
}

/* ------------------------------ 路由 ------------------------------ */

export function ctxGo(view, patch = {}) {
  actions.setUi({ view, ...patch });
}

const ctx = {
  go: ctxGo,
  openPalette: (prefill) => openPalette(prefill || ''),
  editTodo: (t) => editTodo(t),
  cycleStatus: async (task) => {
    const next = { todo: 'doing', doing: 'done', done: 'todo' }[task.status] || 'todo';
    await actions.patchTask(task.id, { status: next });
  },
  noteMenu: (note, anchor) => noteMenu(note, anchor),
};

function tasksMeta() {
  const n = openTasks().length;
  return { title: '任务', subtitle: n ? `${n} 项未完成` : '全部完成' };
}
function todosMeta() {
  const d = state.ui.todoDate || today();
  const s = todosOf(d);
  const overdue = state.todos.filter((t) => !t.deleted_at && !t.done && t.todo_date < today()).length;
  return {
    title: '待办',
    subtitle: `${s.filter((x) => !x.done).length} 项未完成${overdue ? ` · ${overdue} 项已过期` : ''}`,
  };
}
function notesMeta() {
  return { title: '笔记', subtitle: `${notesAlive().length} 篇` };
}

function scheduleRender(reason) {
  if (reason === 'quiet') { refreshQuiet(); return; }
  if (rerenderQueued) return;
  rerenderQueued = true;
  requestAnimationFrame(() => { rerenderQueued = false; render(reason); });
}

function refreshQuiet() {
  // 仅更新受影响的局部，不重建正在编辑的输入框
  renderSidebar();
}

let lastReason = 'init';

function render(reason = 'update') {
  lastReason = reason;
  applyTheme();
  $('#app').classList.toggle('collapsed', !!state.ui.collapsed);
  const saved = captureFocus();
  const v = VIEWS[state.ui.view] || VIEWS.today;
  const m = v.meta();
  $('#viewTitle').textContent = m.title;
  $('#viewSub').textContent = m.subtitle || '';
  const gs = $('#globalSearch');
  gs.placeholder = state.ui.view === 'today' ? '在今天的安排中搜索…' : `在${m.title}中搜索…（⌘K 全局搜索）`;
  const host = viewHost();
  host.innerHTML = '';
  try {
    v.render(host, ctx);
  } catch (err) {
    console.error(err);
    host.append(h('div', { class: 'wrap' }, h('div', { class: 'empty' }, icon('x'), h('p', {}, '视图渲染出错'), h('p', {}, String(err.message)))));
  }
  restoreFocus(saved);
  renderTopbarActions();
  renderSidebar();
  syncNav();
}

function go(view, patch = {}) {
  const changed = state.ui.view !== view || Object.keys(patch).length > 0;
  actions.setUi({ view, ...patch });
  if (changed) viewHost().scrollTop = 0;
}

/* --------------------------- 焦点 / 滚动保持 --------------------------- */

function captureFocus() {
  const a = document.activeElement;
  const focus = a && a.dataset && a.dataset.fk
    ? { key: a.dataset.fk, start: a.selectionStart ?? null, end: a.selectionEnd ?? null }
    : null;
  const scrolls = {};
  for (const el of $$('[data-fk]')) {
    if (el.dataset.fk.endsWith('-scroll')) scrolls[el.dataset.fk] = el.scrollTop;
  }
  scrolls.__host = viewHost().scrollTop;
  return { focus, scrolls };
}

function restoreFocus(saved) {
  if (!saved) return;
  for (const [k, v] of Object.entries(saved.scrolls)) {
    const el = k === '__host' ? viewHost() : document.querySelector(`[data-fk="${k}"]`);
    if (el) el.scrollTop = v;
  }
  if (saved.focus) {
    const el = document.querySelector(`[data-fk="${saved.focus.key}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      if (saved.focus.start != null && el.setSelectionRange) {
        try { el.setSelectionRange(saved.focus.start, saved.focus.end); } catch {}
      }
    }
  }
}

/* ------------------------------ 顶栏 ------------------------------ */

function renderTopbarActions() {
  const host = $('#topbarActions');
  host.innerHTML = '';

  // 标签页标题显示待办数量，方便切走时一眼看到
  const s = todoStats(today());
  const left = s.total - s.done + overdueTasks().length;
  document.title = left > 0 ? `(${left}) 个人工作台` : '个人工作台';

  if (state.ui.view === 'today') {
    host.append(h('button', {
      class: 'btn', title: '新建笔记',
      onclick: async () => { const n = await actions.addNote({}); actions.setUi({ view: 'notes', noteId: n.id }); },
    }, icon('note'), '记一笔'));
  }
  if (state.ui.view === 'trash') {
    const n = state.tasks.filter((t) => t.deleted_at).length + state.todos.filter((t) => t.deleted_at).length + state.notes.filter((t) => t.deleted_at).length;
    if (n) host.append(h('span', { class: 'add-hint' }, `${n} 项`));
  }
}

/* ------------------------------ 侧边栏 ------------------------------ */

function renderSidebar() {
  const nav = $('#nav');
  const counts = {
    today: (() => { const s = todoStats(today()); return { n: s.total - s.done, cls: '' }; })(),
    tasks: (() => {
      const over = openTasks().filter((t) => t.due && t.due < today()).length;
      return { n: openTasks().length, cls: over ? 'hot' : '' };
    })(),
    todos: (() => { const s = todoStats(today()); return { n: s.total - s.done, cls: 'on' }; })(),
    notes: { n: notesAlive().length, cls: '' },
    trash: { n: state.tasks.filter((t) => t.deleted_at).length + state.todos.filter((t) => t.deleted_at).length + state.notes.filter((t) => t.deleted_at).length, cls: '' },
  };

  nav.innerHTML = '';
  for (const [key, v] of Object.entries(VIEWS)) {
    const c = counts[key] || { n: 0, cls: '' };
    nav.append(h('button', {
      class: 'nav-item' + (state.ui.view === key ? ' active' : ''),
      dataset: { view: key },
      onclick: () => go(key, key === 'todos' ? { todoDate: today() } : key === 'tasks' ? { taskQuick: '' } : {}),
      title: `${v.label}  (⌥${Object.keys(VIEWS).indexOf(key) + 1})`,
    },
      icon(v.icon),
      h('span', { class: 'label' }, v.label),
      c.n ? h('span', { class: `count ${c.cls}` }, String(c.n)) : null
    ));
  }

  // 项目
  const pl = $('#projectList');
  pl.innerHTML = '';
  const projs = allProjects();
  $('#projectsSection').style.display = projs.length ? '' : 'none';
  const projCounts = new Map();
  for (const t of openTasks()) if (t.project) projCounts.set(t.project, (projCounts.get(t.project) || 0) + 1);
  for (const p of projs) {
    pl.append(h('button', {
      class: 'side-row' + (state.ui.taskProject === p ? ' active' : ''),
      onclick: () => { actions.setUi({ view: 'tasks', taskProject: state.ui.taskProject === p ? '' : p, taskFilter: 'open' }); },
    },
      h('span', { class: 'dot', style: { background: colorFor(p) } }),
      h('span', { class: 'nm' }, p),
      projCounts.get(p) ? h('span', { class: 'n' }, String(projCounts.get(p))) : null
    ));
  }

  // 项目自动完成候选（独立的 datalist，不能与项目列表共用节点）
  const dl = $('#projectDatalist');
  dl.innerHTML = '';
  for (const p of projs) dl.append(h('option', { value: p }));

  // 标签
  const tc = $('#tagCloud');
  tc.innerHTML = '';
  const tg = tags().slice(0, 24);
  $('#tagsSection').style.display = tg.length ? '' : 'none';
  for (const t of tg) {
    tc.append(h('button', {
      class: 'tag-chip' + (state.ui.taskTag === t.name ? ' active' : ''),
      title: `${t.count} 项`,
      onclick: () => {
        if (state.ui.view === 'notes') actions.setUi({ noteTag: state.ui.noteTag === t.name ? '' : t.name });
        else actions.setUi({ view: 'tasks', taskTag: state.ui.taskTag === t.name ? '' : t.name });
      },
    }, '#' + t.name));
  }
}

function syncNav() {
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === state.ui.view));
}

const PALETTE = ['#0f766e', '#2563a8', '#a9640c', '#7c4dbe', '#c0392b', '#2f7d4f', '#b0477e', '#3d6b8a'];
function colorFor(name) {
  let hsh = 0;
  for (const ch of String(name)) hsh = (hsh * 31 + ch.codePointAt(0)) >>> 0;
  return PALETTE[hsh % PALETTE.length];
}

/* ------------------------------ 全局绑定 ------------------------------ */

function bindChrome() {
  /* 侧栏折叠 / 移动端抽屉 */
  const isNarrow = () => window.matchMedia?.('(max-width: 980px)').matches;
  const closeDrawer = () => {
    document.body.classList.remove('drawer-open');
    $('.drawer-scrim')?.remove();
  };
  const toggleDrawer = () => {
    if (document.body.classList.contains('drawer-open')) return closeDrawer();
    document.body.classList.add('drawer-open');
    const scrim = h('div', { class: 'drawer-scrim', onclick: closeDrawer });
    document.body.append(scrim);
  };
  $('#collapseBtn').onclick = () => actions.setUi({ collapsed: true });
  $('#expandBtn').onclick = () => (isNarrow() ? toggleDrawer() : actions.setUi({ collapsed: false }));
  $('#brandBtn').onclick = () => { closeDrawer(); go('today', { todoDate: today(), search: '' }); };
  $('#quickAddBtn').onclick = () => { closeDrawer(); openPalette(''); };
  $('#nav').addEventListener('click', (e) => { if (e.target.closest('.nav-item') && isNarrow()) closeDrawer(); });
  $('#sidebar').addEventListener('click', (e) => {
    if (isNarrow() && e.target.closest('.side-row, .tag-chip, .side-foot-btn') &&
        !e.target.closest('#dataBtn, #helpBtn')) closeDrawer();
  });

  /* 主题 */
  $('#themeBtn').onclick = async () => {
    await actions.setUi({ theme: state.ui.theme === 'dark' ? 'light' : 'dark' });
    applyTheme();
  };

  /* 项目新建 */
  $('#addProjectBtn').onclick = () => newProject();

  /* 数据 / 帮助 */
  $('#dataBtn').onclick = dataDialog;
  $('#helpBtn').onclick = helpDialog;

  /* 全局搜索 */
  const gs = $('#globalSearch');
  gs.value = state.ui.search || '';
  const onSearch = debounce(() => actions.setUi({ search: gs.value }), 180);
  gs.addEventListener('input', onSearch);
  gs.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { gs.value = ''; actions.setUi({ search: '' }); gs.blur(); }
  });

  /* 快捷键 */
  document.addEventListener('keydown', onKey);

  /* 响应式：窗口变化时更新 */
  window.addEventListener('resize', debounce(() => render('resize'), 200));

  /* 就地保存后的轻量刷新 */
  document.addEventListener('wb:refresh-quiet', () => refreshQuiet());

  /* 关闭弹窗时恢复 */
  $('#modalOverlay').addEventListener('mousedown', (e) => { if (e.target.id === 'modalOverlay') closeModal(); });
}

function onKey(e) {
  const mod = e.metaKey || e.ctrlKey;
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;

  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); paletteOpen() ? closePalette() : openPalette(''); return; }
  if (mod && e.key === '\\') { e.preventDefault(); actions.setUi({ collapsed: !state.ui.collapsed }); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); $('#themeBtn').click(); return; }
  if (mod && e.key.toLowerCase() === 'n' && !typing) {
    e.preventDefault();
    const v = state.ui.view;
    if (v === 'notes') { actions.addNote({}).then((n) => actions.setUi({ noteId: n.id })); }
    else if (v === 'todos') { focusAdd(); }
    else if (v === 'tasks') { focusAdd(); }
    else { openPalette(''); }
    return;
  }
  if (paletteOpen()) return;

  if (typing) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }

  if (e.altKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); const k = Object.keys(VIEWS)[+e.key - 1]; if (k) go(k, {}); return; }

  switch (e.key) {
    case '/': e.preventDefault(); $('#globalSearch').focus(); break;
    case '?': e.preventDefault(); helpDialog(); break;
    case 'n': e.preventDefault(); $('#quickAddBtn').click(); break;
    case 'Escape':
      if (state.ui.taskDetailId) actions.setUi({ taskDetailId: null });
      else if (state.ui.search) { $('#globalSearch').value = ''; actions.setUi({ search: '' }); }
      break;
    default: break;
  }
}

function focusAdd() {
  const el = viewHost().querySelector('.add-row') || viewHost().querySelector('input.mini-input');
  if (el) { el.focus?.(); el.click?.(); }
}

/* --------------------------- 项目 / 笔记菜单 --------------------------- */

function newProject() {
  openModal({
    title: '新建项目',
    desc: '项目用于给任务分组，之后可在任务详情中修改。',
    confirmText: '创建',
    onConfirm: async (form) => {
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      if (!name) { toast('请输入项目名称', { type: 'error' }); return false; }
      const saved = (state.settings.projects || '').split('|').filter(Boolean);
      if (!saved.includes(name)) saved.push(name);
      await actions.saveSettings({ projects: saved.join('|') });
      const t = await actions.addTask({ title: '（示例任务，可删除）', project: name });
      actions.setUi({ view: 'tasks', taskProject: name, taskFilter: 'open', taskDetailId: t.id });
      toast(`项目「${name}」已创建`);
    },
    body: h('div', {}, h('label', { class: 'fl' }, '项目名称'),
      h('input', { class: 'field', name: 'name', placeholder: '例如：网站改版' })),
  });
}

function noteMenu(note, anchor) {
  openMenu(anchor, [
    { label: note.pinned ? '取消置顶' : '置顶笔记', icon: 'pin', onClick: () => actions.patchNote(note.id, { pinned: note.pinned ? 0 : 1 }, { quiet: true }) },
    { label: '复制副本', icon: 'plus', onClick: async () => {
        const n = await actions.addNote({ title: (note.title || '无标题笔记') + ' 副本', body: note.body, tags: note.tags });
        actions.setUi({ view: 'notes', noteId: n.id });
      } },
    { label: '创建关联任务', icon: 'target', onClick: async () => {
        const t = await actions.addTask({ title: note.title || '（来自笔记）', notes: note.body.slice(0, 2000), tags: note.tags });
        actions.setUi({ view: 'tasks', taskDetailId: t.id });
      } },
    '-',
    { label: '导出为 Markdown', icon: 'download', onClick: () => downloadNote(note) },
    { label: '移到回收站', icon: 'trash', danger: true, onClick: async () => {
        await actions.removeNote(note.id);
        toast('已移到回收站', { actionLabel: '撤销', onAction: () => actions.patchNote(note.id, { deleted_at: null }) });
      } },
  ]);
}

function downloadNote(note) {
  const name = (note.title || '无标题笔记').replace(/[\\/:*?"<>|]/g, '_') + '.md';
  const front = note.tags ? `tags: ${note.tags}\n` : '';
  const blob = new Blob([`---\ntitle: ${note.title || ''}\n${front}updated: ${note.updated_at}\n---\n\n${note.body}\n`], { type: 'text/markdown;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  toast('已导出 ' + name);
}

/* ------------------------------ 数据管理 ------------------------------ */

async function dataDialog() {
  const counts = `${openTasks().length} 个任务 · ${state.todos.filter((t) => !t.deleted_at && !t.done).length} 项未完成待办 · ${notesAlive().length} 篇笔记`;
  const fileInput = h('input', { type: 'file', accept: '.json', style: { display: 'none' } });

  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h('div', { class: 'card', style: { padding: '12px 14px' } },
      h('div', { style: { fontSize: '12px', color: 'var(--text-2)', marginBottom: '4px' } }, '当前数据'),
      h('div', { style: { fontSize: '13.5px', fontWeight: '550' } }, counts),
      h('div', { style: { fontSize: '11.5px', color: 'var(--text-3)', marginTop: '6px' } },
        '数据保存在本机 SQLite 文件中：data/workbench.db（含 WAL），可直接复制该文件备份。')
    ),
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('a', { class: 'btn', href: '/api/export', download: '' }, icon('download'), '导出 JSON 备份'),
      h('button', { class: 'btn', onclick: () => fileInput.click() }, icon('upload'), '从备份导入'),
      fileInput
    ),
    h('p', { style: { fontSize: '11.5px', color: 'var(--warn)' } },
      '导入会用备份内容整体替换当前数据，建议先导出一份现有备份。')
  );

  openModal({ title: '数据管理', body, confirmText: '关闭', cancelText: null, wide: true, onConfirm: () => {} });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    closeModal();
    const goOn = await confirmDialog({
      title: '导入备份？',
      desc: `导入会用「${file.name}」的内容整体替换当前数据（${counts}）。建议先导出现有备份。`,
      confirmText: '确认导入', danger: true,
    });
    if (!goOn) { dataDialog(); return; }
    try {
      const payload = JSON.parse(await file.text());
      const res = await api.importData(payload);
      await load();
      applyTheme();
      render('import');
      toast(`导入完成：${res.tasks} 个任务、${res.todos} 项待办、${res.notes} 篇笔记`);
    } catch (err) {
      toast('导入失败：' + err.message, { type: 'error', duration: 6000 });
    }
  });
}

function helpDialog() {
  const rows = [
    ['⌘ K', '打开命令面板：搜索 / 快速创建 / 执行命令'],
    ['⌘ N', '在当前视图中新建（待办 / 任务 / 笔记）'],
    ['⌥ 1 – 5', '切换视图：今天 / 任务 / 待办 / 笔记 / 回收站'],
    ['/', '聚焦搜索框'],
    ['N', '打开快速创建'],
    ['?', '显示本帮助'],
    ['Esc', '退出输入 / 关闭弹层 / 取消选中'],
    ['⌘ \\', '收起或展开侧边栏'],
    ['⌘ ⇧ D', '切换深色 / 浅色主题'],
    ['-', '---'],
    ['任务详情', '备注支持 Markdown：⌘B 粗体、⌘I 斜体'],
    ['笔记编辑', '⌘E 切换预览，内容自动保存'],
    ['列表', '鼠标悬停显示操作按钮；按住拖动可排序'],
  ];
  const body = h('div', {},
    h('table', { class: 'md', style: { width: '100%', fontSize: '12.5px' } },
      h('tbody', {},
        ...rows.filter((r) => r[0] !== '-').map(([k, v]) =>
          h('tr', {},
            h('td', { style: { width: '110px', paddingBottom: '7px', verticalAlign: 'top' } }, h('kbd', {}, k)),
            h('td', { style: { color: 'var(--text-2)', paddingBottom: '7px' } }, v))))
    ),
    h('div', { style: { marginTop: '14px' } },
      h('button', { class: 'btn sm', onclick: () => { closeModal(); showQuickHelp(); } }, '查看输入语法'))
  );
  openModal({ title: '键盘快捷键', body, confirmText: '知道了', wide: true });
}

/* -------------------------------- 启动 -------------------------------- */

boot();