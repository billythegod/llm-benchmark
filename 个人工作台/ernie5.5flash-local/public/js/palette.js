/* 命令面板：Ctrl/⌘ + K */

import { store } from './store.js';
import { esc, icon, todayKey, relativeDue } from './util.js';
import { openTaskModal, openHabitModal, openProjectModal, createNoteAndOpen, openDataModal, handleThemeButton, exportData } from './actions.js';

let paletteEl = null;
let items = [];
let activeIndex = 0;
let query = '';

const NAV = [
  { id: 'today', label: '今日', icon: 'today' },
  { id: 'tasks', label: '任务', icon: 'tasks' },
  { id: 'habits', label: '习惯', icon: 'habits' },
  { id: 'notes', label: '笔记', icon: 'notes' },
];

function baseItems() {
  return [
    ...NAV.map((n) => ({
      group: '跳转',
      icon: n.icon,
      label: `前往「${n.label}」`,
      run: () => location.assign(`#/${n.id}`),
    })),
    { group: '动作', icon: 'plus', label: '新建任务', hint: '⌘N', run: () => openTaskModal() },
    { group: '动作', icon: 'notes', label: '新建笔记', hint: '', run: () => createNoteAndOpen() },
    { group: '动作', icon: 'habits', label: '新建习惯', hint: '', run: () => openHabitModal() },
    { group: '动作', icon: 'folder', label: '新建项目', hint: '', run: () => openProjectModal() },
    { group: '动作', icon: 'database', label: '数据与偏好', hint: '⌘E', run: () => openDataModal() },
    { group: '动作', icon: 'download', label: '导出数据备份', run: () => exportData() },
    { group: '动作', icon: 'monitor', label: '切换主题', run: () => handleThemeButton() },
  ];
}

function searchItems(q) {
  const out = [];
  const lower = q.toLowerCase();

  const tasks = store.tasks
    .filter(
      (t) =>
        t.title.toLowerCase().includes(lower) ||
        (t.tags || []).some((tag) => tag.toLowerCase().includes(lower))
    )
    .slice(0, 6);
  for (const t of tasks) {
    const due = relativeDue(t.due);
    out.push({
      group: '任务',
      icon: 'tasks',
      label: t.title,
      sub: t.status === 'done' ? '已完成' : due.label,
      run: () => {
        location.hash = '#/tasks';
        setTimeout(() => openTaskModal(t.id), 80);
      },
    });
  }

  const notes = store.notes
    .filter(
      (n) =>
        (n.title || '').toLowerCase().includes(lower) ||
        (n.body || '').toLowerCase().includes(lower) ||
        (n.tags || []).some((tag) => tag.toLowerCase().includes(lower))
    )
    .slice(0, 5);
  for (const n of notes) {
    out.push({
      group: '笔记',
      icon: 'notes',
      label: n.title || '无标题笔记',
      sub: (n.tags || [])[0] || '',
      go: () => {
        location.hash = '#/notes';
        import('./views/notes.js').then((m) => m.openNote(n.id));
      },
    });
  }

  return out;
}

function currentItems() {
  const q = query.trim();
  if (!q) return baseItems();
  const base = baseItems().filter((i) => i.label.toLowerCase().includes(q.toLowerCase()));
  return [...base, ...searchItems(q)];
}

function paint() {
  if (!paletteEl) return;
  const list = paletteEl.querySelector('.palette-list');
  if (!items.length) {
    list.innerHTML = `<div style="padding:22px;text-align:center;color:var(--faint);font-size:13px">没有找到匹配的内容</div>`;
    return;
  }
  let html = '';
  let group = '';
  items.forEach((item, i) => {
    if (item.group !== group) {
      group = item.group;
      html += `<div class="palette-group">${esc(group)}</div>`;
    }
    html += `
      <div class="palette-item ${i === activeIndex ? 'active' : ''}" data-i="${i}">
        <span class="p-icon">${icon(item.icon)}</span>
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.label)}</span>
        ${item.sub ? `<span class="p-sub">${esc(item.sub)}</span>` : item.hint ? `<span class="p-sub">${esc(item.hint)}</span>` : ''}
      </div>`;
  });
  list.innerHTML = html;
  list.querySelectorAll('[data-i]').forEach((el) => {
    el.addEventListener('mouseenter', () => {
      if (Number(el.dataset.i) === activeIndex) return;
      activeIndex = Number(el.dataset.i);
      paint();
    });
    el.addEventListener('mousedown', () => {
      activeIndex = Number(el.dataset.i);
    });
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      run(Number(el.dataset.i));
    });
  });
  list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}

function run(index) {
  const item = items[index];
  if (!item) return;
  const go = item.go;
  const run = item.run;
  const label = item.label;
  close();
  setTimeout(() => {
    try {
      if (typeof go === 'function') go();
      else if (typeof run === 'function') run();
      else console.error('[palette] 条目不可执行', label);
    } catch (err) {
      console.error('[palette] 执行失败', label, err);
    }
  }, 30);
}

// 测试钩子：只读暴露当前条目，便于自动化校验
Object.defineProperty(window, '__paletteItems', {
  get: () => items.map((i) => i.label),
});

function close() {
  if (!paletteEl) return;
  paletteEl.remove();
  paletteEl = null;
  document.removeEventListener('keydown', onKey, true);
}

function onKey(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    close();
    return;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    activeIndex = Math.min(items.length - 1, activeIndex + 1);
    paint();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    activeIndex = Math.max(0, activeIndex - 1);
    paint();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    run(activeIndex);
  }
}

export function openPalette() {
  if (paletteEl) return;
  query = '';
  activeIndex = 0;
  items = currentItems();

  paletteEl = document.createElement('div');
  paletteEl.className = 'palette-backdrop';
  paletteEl.innerHTML = `
    <div class="palette" role="dialog" aria-modal="true" aria-label="命令面板">
      <div class="palette-input">
        ${icon('search')}
        <input placeholder="搜索任务、笔记，或输入命令…" autocomplete="off" spellcheck="false" />
        <kbd>ESC</kbd>
      </div>
      <div class="palette-list"></div>
      <div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>↵</kbd> 执行</span><span style="margin-left:auto">个人工作台</span></div>
    </div>`;
  document.getElementById('paletteRoot').appendChild(paletteEl);

  const input = paletteEl.querySelector('input');
  input.addEventListener('input', () => {
    query = input.value;
    items = currentItems();
    activeIndex = 0;
    paint();
  });
  paletteEl.addEventListener('mousedown', (e) => {
    if (e.target === paletteEl) close();
  });

  paint();
  setTimeout(() => input.focus(), 20);
  document.addEventListener('keydown', onKey, true);
}

export function paletteOpen() {
  return Boolean(paletteEl);
}