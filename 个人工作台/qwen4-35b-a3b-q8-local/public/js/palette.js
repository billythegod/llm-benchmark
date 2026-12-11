/* 命令面板 ⌘K —— 全局搜索 + 快速创建 + 命令 */
import { h, $, today, relTime, humanDate, noteExcerpt, esc } from './util.js';
import { icon } from './icons.js';
import { parseQuick } from './parse.js';
import { state, actions, notesAlive, openTasks } from './store.js';
import { toast } from './ui.js';

const overlay = () => $('#paletteOverlay');
const inputEl = () => $('#paletteInput');
const resultsEl = () => $('#paletteResults');
const typesEl = () => $('#paletteTypes');

const TYPES = [
  { key: 'todo', label: '待办', icon: 'checks' },
  { key: 'task', label: '任务', icon: 'target' },
  { key: 'note', label: '笔记', icon: 'note' },
];

let cursor = 0;
let items = [];
let createType = state.ui.lastCreate || 'todo';

export function openPalette(prefill = '') {
  const ov = overlay();
  ov.hidden = false;
  const input = inputEl();
  input.value = prefill;
  cursor = 0;
  build();
  setTimeout(() => input.focus(), 20);
}

export function closePalette() {
  overlay().hidden = true;
  inputEl().value = '';
}

export function paletteOpen() {
  return !overlay().hidden;
}

export function initPalette(ctx) {
  overlay().addEventListener('mousedown', (e) => {
    if (e.target === overlay()) closePalette();
  });
  inputEl().addEventListener('input', () => { cursor = 0; build(); });
  inputEl().addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Tab') { e.preventDefault(); cycleType(); }
    else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const keep = e.metaKey || e.ctrlKey || e.shiftKey;
      activate(cursor, keep);
    }
  });
}

function cycleType() {
  const i = TYPES.findIndex((t) => t.key === createType);
  createType = TYPES[(i + 1) % TYPES.length].key;
  actions.setUi({ lastCreate: createType });
  build();
  inputEl().focus();
}

function move(dir) {
  if (!items.length) return;
  cursor = (cursor + dir + items.length) % items.length;
  paint();
  resultsEl().querySelector('.pitem.on')?.scrollIntoView({ block: 'nearest' });
}

async function activate(idx, keepOpen = false) {
  const it = items[idx];
  if (!it) return;
  if (it.kind === 'create') {
    const raw = inputEl().value.trim();
    if (!raw) return;
    await createFrom(raw);
    if (!keepOpen) closePalette();
    else { inputEl().value = ''; cursor = 0; build(); }
    return;
  }
  if (it.kind === 'command') {
    if (!keepOpen) closePalette();
    await it.run?.();
    return;
  }
  closePalette();
  it.run?.();
}

async function createFrom(raw) {
  const p = parseQuick(raw, { base: state.today });
  if (!p.title && !p.tags.length) return toast('请输入内容', { type: 'error' });
  if (createType === 'note') {
    const n = await actions.addNote({ title: p.title || p.tags.map((t) => '#' + t).join(' '), body: raw, tags: p.tags.join(' ') });
    actions.setUi({ view: 'notes', noteId: n.id });
    toast('已创建笔记');
  } else if (createType === 'task') {
    const t = await actions.addTask({
      title: p.title, project: p.project, priority: p.priority,
      due: p.due, tags: p.tags.join(','),
    });
    actions.setUi({ view: 'tasks', taskDetailId: t.id });
    toast(p.due ? `已创建任务 · ${humanDate(p.due)}到期` : '已创建任务');
  } else {
    const t = await actions.addTodo({ title: p.title, todo_date: p.due && p.due > state.today ? p.due : state.today, repeat_rule: p.repeat });
    actions.setUi({ view: 'todos', todoDate: t.todo_date });
    toast(p.repeat ? '已创建重复待办' : '已加入待办');
  }
}

/* ------------------------------- 构建结果 ------------------------------- */

function build() {
  createType = state.ui.lastCreate || createType;
  renderTypes();
  const q = inputEl().value.trim();
  items = [];
  resultsEl().innerHTML = '';

  /* 1) 创建项 */
  if (q) {
    items.push({
      kind: 'create',
      group: '创建',
      icon: TYPES.find((t) => t.key === createType).icon,
      label: `创建${TYPES.find((t) => t.key === createType).label}：“${q}”`,
      hint: 'Tab 切换类型',
      run: () => createFrom(q),
    });
  }

  /* 2) 命令 */
  const commands = ctxCommands();
  const matchedCmds = q
    ? commands.filter((c) => (c.label + (c.keywords || '')).toLowerCase().includes(q.toLowerCase()))
    : commands;
  if (matchedCmds.length) {
    items.push(...matchedCmds.slice(0, q ? 6 : 8).map((c) => ({
      kind: 'command', group: '命令', icon: c.icon, label: c.label, hint: c.hint, run: c.run,
    })));
  }

  /* 3) 搜索结果 */
  if (q) {
    const lq = q.toLowerCase();
    const score = (s) => {
      const t = String(s || '').toLowerCase();
      const i = t.indexOf(lq);
      if (i < 0) return -1;
      return i === 0 ? 0 : i < 10 ? 1 : 2;
    };
    const hits = [];
    for (const t of openTasks()) {
      const s = score(t.title);
      if (s >= 0) hits.push({ s, kind: 'open', icon: 'target', group: '任务', label: t.title, sub: [t.project, t.due ? humanDate(t.due) : null].filter(Boolean).join(' · '), run: () => actions.setUi({ view: 'tasks', taskDetailId: t.id }) });
    }
    for (const t of state.todos.filter((x) => !x.deleted_at)) {
      const s = score(t.title);
      if (s >= 0 && !t.done) hits.push({ s: s + 0.5, kind: 'open', icon: 'checks', group: '待办', label: t.title, sub: humanDate(t.todo_date), run: () => actions.setUi({ view: 'todos', todoDate: t.todo_date }) });
    }
    for (const n of notesAlive()) {
      const s = score(n.title);
      const s2 = (n.body || '').toLowerCase().includes(lq) ? 3 : -1;
      const best = Math.min(s < 0 ? 99 : s, s2);
      if (best < 4) hits.push({ s: best, kind: 'open', icon: 'note', group: '笔记', label: n.title || '无标题笔记', sub: noteExcerpt(n.body, 60), run: () => actions.setUi({ view: 'notes', noteId: n.id }) });
    }
    hits.sort((a, b) => a.s - b.s);
    const seen = new Set();
    for (const hit of hits) {
      const key = hit.group + hit.label;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ kind: 'open', group: '搜索结果', icon: hit.icon, label: hit.label, sub: hit.sub, run: hit.run });
      if (items.length > 40) break;
    }
  } else {
    /* 无输入时展示最近项目 */
    const recent = [
      ...openTasks().slice(0, 4).map((t) => ({ kind: 'open', group: '最近任务', icon: 'target', label: t.title, sub: t.due ? humanDate(t.due) : '', run: () => actions.setUi({ view: 'tasks', taskDetailId: t.id }) })),
      ...notesAlive().slice(0, 4).map((n) => ({ kind: 'open', group: '最近笔记', icon: 'note', label: n.title || '无标题笔记', sub: relTime(n.updated_at), run: () => actions.setUi({ view: 'notes', noteId: n.id }) })),
    ];
    items.push(...recent.slice(0, 6));
  }

  paint();
}

function renderTypes() {
  const el = typesEl();
  el.innerHTML = '';
  el.append(
    h('span', { class: 'add-hint', style: { alignSelf: 'center', marginRight: '2px' } }, '回车创建为'),
    ...TYPES.map((t) => h('button', {
      class: 'type-chip' + (createType === t.key ? ' on' : ''),
      onclick: () => { createType = t.key; actions.setUi({ lastCreate: t.key }); build(); inputEl().focus(); },
    }, icon(t.icon), t.label))
  );
}

function paint() {
  const el = resultsEl();
  el.innerHTML = '';
  let lastGroup = null;

  items.forEach((it, i) => {
    if (it.group !== lastGroup) {
      el.append(h('div', { class: 'pgroup' }, it.group));
      lastGroup = it.group;
    }
    el.append(h('button', {
      class: 'pitem' + (i === cursor ? ' on' : ''),
      onmouseenter: () => { cursor = i; paint(); },
      onclick: () => activate(i),
    },
      icon(it.icon || 'dots'),
      h('span', { class: 'txt' },
        h('div', { class: 'l1', html: esc(it.label) }),
        it.sub ? h('div', { class: 'l2' }, it.sub) : null
      ),
      it.hint ? h('span', { class: 'rt' }, it.hint) : null
    ));
  });

  if (!items.length) {
    el.append(h('div', { class: 'empty', style: { border: 'none' } },
      icon('search'), h('p', {}, '没有匹配结果')));
  }
  $('#paletteHint').textContent = items.length ? `${cursor + 1} / ${items.length}` : '';
}

/* --------------------------------- 命令 --------------------------------- */

function ctxCommands() {
  return [
    { label: '新建待办', icon: 'checks', keywords: 'new todo daiban 待办', run: () => focusViewAdd('todos') },
    { label: '新建任务', icon: 'target', keywords: 'new task renwu 任务', run: () => focusViewAdd('tasks') },
    { label: '新建笔记', icon: 'note', keywords: 'new note biji 笔记', run: async () => {
        const n = await actions.addNote({});
        actions.setUi({ view: 'notes', noteId: n.id });
      } },
    { label: '前往 · 今天', icon: 'today', keywords: 'go today 今天 首页', run: () => actions.setUi({ view: 'today', todoDate: today() }) },
    { label: '前往 · 任务', icon: 'target', keywords: 'go tasks', run: () => actions.setUi({ view: 'tasks' }) },
    { label: '前往 · 待办', icon: 'checks', keywords: 'go todos', run: () => actions.setUi({ view: 'todos', todoDate: today() }) },
    { label: '前往 · 笔记', icon: 'note', keywords: 'go notes', run: () => actions.setUi({ view: 'notes' }) },
    { label: '前往 · 回收站', icon: 'trash', keywords: 'go trash 回收站', run: () => actions.setUi({ view: 'trash' }) },
    { label: '切换深 / 浅色主题', icon: 'moon', keywords: 'theme dark light 主题 深色 浅色', run: toggleTheme },
    { label: '收起 / 展开侧边栏', icon: 'chevL', keywords: 'sidebar 侧栏', run: () => actions.setUi({ collapsed: !state.ui.collapsed }) },
    { label: '导出全部数据（JSON 备份）', icon: 'download', keywords: 'export backup 导出 备份', run: () => exportData() },
    { label: '打开数据管理…', icon: 'inbox', keywords: 'data import 数据 导入', run: () => document.querySelector('#dataBtn')?.click() },
    { label: '查看快捷键', icon: 'cmd', keywords: 'help shortcut 快捷键 帮助', run: () => document.querySelector('#helpBtn')?.click() },
  ];
}

async function toggleTheme() {
  await actions.setUi({ theme: state.ui.theme === 'dark' ? 'light' : 'dark' });
}

function focusViewAdd(view) {
  if (view === 'todos') actions.setUi({ view: 'todos', todoDate: today() });
  else actions.setUi({ view: 'tasks' });
  setTimeout(() => document.querySelector('#viewHost input.mini-input, #viewHost .add-row')?.focus?.(), 80);
}

function exportData() {
  window.open('/api/export', '_blank');
  toast('已开始下载备份文件');
}