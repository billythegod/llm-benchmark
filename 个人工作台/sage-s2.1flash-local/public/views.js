'use strict';

/* =====================================================================
 * 案头 · 视图与交互：今日 / 任务 / 笔记 / 回收站
 * ===================================================================== */

const PRIO_NAME = { 1: '低', 2: '中', 3: '高' };
const NOTE_COLORS = [
  { v: '', name: '默认' },
  { v: '#c05f4e', name: '赤陶' },
  { v: '#c08a2e', name: '琥珀' },
  { v: '#4e8d6e', name: '松绿' },
  { v: '#4a7ba6', name: '黛蓝' },
  { v: '#8a6fa8', name: '青紫' },
];
const QUIPS = [
  '千里之行，始于足下。',
  '不积跬步，无以至千里。',
  '今日事，今日毕。',
  '少做一点，但做好一点。',
  '万事开头难，先开个头。',
  '慢慢来，比较快。',
  '把大事拆成小事。',
  '先完成，再完美。',
  '心里有事就记下来，脑子用来想事。',
];

const EMPTY_SVG = {
  tasks: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="14" y="10" width="36" height="46" rx="6"/><path d="M24 10V8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/><path d="M24 30l4 4 10-10"/><path d="M24 46h16"/></svg>',
  notes: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M40 6H16a4 4 0 0 0-4 4v44a4 4 0 0 0 4 4h32a4 4 0 0 0 4-4V18z"/><path d="M40 6v12h12"/><path d="M24 32h16M24 40h16M24 24h8"/></svg>',
  trash: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18h36"/><path d="M24 18v-4a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4"/><path d="M20 18l2 34a4 4 0 0 0 4 4h12a4 4 0 0 0 4-4l2-34"/><path d="M28 28v18M36 28v18"/></svg>',
  today: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 24h28v14a10 10 0 0 1-10 10h-8a10 10 0 0 1-10-10z"/><path d="M42 26h4a6 6 0 0 1 0 12h-4"/><path d="M24 18c0-4 4-4 4-8M32 18c0-4 4-4 4-8"/><path d="M18 54h20"/></svg>',
};

function emptyState(svg, text, extra = '') {
  return `<div class="empty">${svg}<p>${esc(text)}</p>${extra}</div>`;
}

/* ---------------- 小部件 ---------------- */

function isOverdue(t) { return !t.completed && t.due && t.due < todayStr(); }

function dueText(t) {
  if (!t.due) return '';
  const today = todayStr();
  if (t.due === today) return '今天';
  if (t.due === addDays(today, 1)) return '明天';
  if (t.due < today) {
    const d = diffDays(today, t.due);
    return d === 1 ? '昨天' : `逾期 ${d} 天`;
  }
  const d = diffDays(t.due, today);
  return d <= 7 ? weekdayCn(t.due) : fmtDateCN(t.due);
}

function dueChipHtml(t) {
  if (!t.due) return '';
  let cls = 'chip due';
  const today = todayStr();
  if (t.due === today) { if (!t.completed) cls += ' due-today'; }
  else if (t.due < today) { if (!t.completed) cls += ' due-overdue'; }
  else cls += ' due-future';
  if (t.completed) cls += ' due-done';
  return `<span class="${cls}">${svgIcon('clock', 12)}${dueText(t)}</span>`;
}

function taskRowHtml(t, opts = {}) {
  const list = listById(t.list_id);
  const showList = opts.showList && list;
  const hasMeta = showList || t.due || t.priority > 0 || t.tags.length;
  return `<div class="task-row ${t.completed ? 'is-done' : ''} ${isOverdue(t) ? 'is-overdue' : ''}" data-id="${t.id}" ${opts.draggable ? 'draggable="true"' : ''}>
    <button class="task-check" data-action="toggle-task" data-id="${t.id}" title="${t.completed ? '标记为未完成' : '标记为完成'}">${svgIcon('check', 13)}</button>
    <div class="task-main">
      <div class="task-title" data-action="edit-task" data-id="${t.id}" title="点击编辑任务">${esc(t.title)}</div>
      ${hasMeta ? `<div class="task-meta">
        ${showList ? `<span class="chip chip-list" data-action="goto-list" data-id="${list.id}"><i style="background:${esc(list.color)}"></i>${esc(list.name)}</span>` : ''}
        ${dueChipHtml(t)}
        ${t.priority ? `<span class="chip chip-prio prio-${t.priority}">${svgIcon('flag', 11)}${PRIO_NAME[t.priority]}</span>` : ''}
        ${t.tags.map(tag => `<span class="chip chip-tag" data-action="filter-tag" data-tag="${esc(tag)}">#${esc(tag)}</span>`).join('')}
      </div>` : ''}
    </div>
    <div class="task-ops">
      ${!t.completed && t.due !== todayStr() ? `<button class="op" data-action="push-today" data-id="${t.id}" title="放到今天">${svgIcon('calendar', 15)}</button>` : ''}
      <button class="op" data-action="edit-task" data-id="${t.id}" title="编辑">${svgIcon('pencil', 15)}</button>
      <button class="op op-danger" data-action="delete-task" data-id="${t.id}" title="删除">${svgIcon('trash', 15)}</button>
    </div>
    ${opts.draggable ? `<span class="task-grip">${svgIcon('grip', 15)}</span>` : ''}
  </div>`;
}

function sectionHtml(title, tasks, opts = {}) {
  if (!tasks.length && !opts.always) return '';
  const folded = opts.collapsible && state.ui.doneCollapsed;
  return `<section class="task-section">
    <div class="section-head" ${opts.collapsible ? 'data-action="collapse-done" role="button" title="展开 / 收起"' : ''}>
      <h2>${esc(title)}</h2><span class="section-count">${tasks.length}</span>
      <span class="flex-1"></span>
      ${opts.collapsible ? `<span class="chev ${folded ? 'folded' : ''}">${svgIcon('chevron', 15)}</span>` : ''}
    </div>
    <div class="task-list" ${opts.domId ? `id="${opts.domId}"` : ''} ${folded ? 'hidden' : ''}>
      ${tasks.map(t => taskRowHtml(t, opts)).join('') || `<div class="section-empty">${esc(opts.emptyText || '空空如也')}</div>`}
    </div>
  </section>`;
}

function sortTasks(arr, sort) {
  const a = [...arr];
  if (sort === 'due') a.sort((x, y) => ((x.due || '9999') < (y.due || '9999') ? -1 : 1));
  else if (sort === 'priority') a.sort((x, y) => y.priority - x.priority || x.sort_order - y.sort_order);
  else if (sort === 'created') a.sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
  else a.sort((x, y) => x.sort_order - y.sort_order);
  return a;
}

function computeStreak() {
  const dates = new Set(activeTasks().filter(t => t.completed_at).map(t => dateToStr(new Date(t.completed_at))));
  const d = new Date();
  if (!dates.has(dateToStr(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (dates.has(dateToStr(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/* ---------------- 今日视图 ---------------- */

function renderToday() {
  const view = $('#view');
  const today = todayStr();
  const h = new Date().getHours();
  const greeting = h < 5 ? '夜深了，早点休息' : h < 9 ? '早上好' : h < 12 ? '上午好'
    : h < 14 ? '中午好' : h < 18 ? '下午好' : h < 23 ? '晚上好' : '夜深了，早点休息';

  const active = activeTasks();
  const overdue = active.filter(isOverdue).sort((a, b) => (a.due < b.due ? -1 : 1));
  const todayActive = active.filter(t => !t.completed && t.due === today).sort((a, b) => a.sort_order - b.sort_order);
  const doneToday = active.filter(t => t.completed && t.completed_at && todayStr(new Date(t.completed_at)) === today)
    .sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1));
  const upcoming = active.filter(t => !t.completed && t.due && t.due > today && t.due <= addDays(today, 7))
    .sort((a, b) => (a.due < b.due ? -1 : 1));

  const todayTotal = todayActive.length + doneToday.length;
  const pct = todayTotal ? Math.round(doneToday.length / todayTotal * 100) : null;
  const dash = 276.46;
  const offset = pct === null ? dash : dash * (1 - pct / 100);
  const streak = computeStreak();

  view.innerHTML = `
    <div class="today-hero">
      <div class="today-hero-main">
        <div class="today-greeting">${greeting}</div>
        <div class="today-date">${fmtDateCN(today, true)} ${weekdayCn(today)}</div>
        <div class="today-sub">${todayTotal
          ? `今天有 ${todayTotal} 件事，已完成 ${doneToday.length} 件`
          : '今天还没有安排，从一件小事开始'}${overdue.length ? `，<b class="overdue-num">${overdue.length} 件已逾期</b>` : ''}</div>
        <div class="today-quip">${QUIPS[new Date().getDate() % QUIPS.length]}</div>
      </div>
      <div class="ring-wrap">
        <svg class="ring" viewBox="0 0 100 100">
          <circle class="ring-bg" cx="50" cy="50" r="44"/>
          <circle class="ring-fg" cx="50" cy="50" r="44" stroke-dasharray="${dash}" stroke-dashoffset="${offset}"/>
        </svg>
        <div class="ring-text"><b>${pct === null ? '—' : pct + '%'}</b><span>完成</span></div>
      </div>
    </div>
    <div class="stat-row">
      <div class="stat-card"><b class="stat-num">${todayTotal}</b><span class="stat-label">今日待办</span></div>
      <div class="stat-card"><b class="stat-num">${doneToday.length}</b><span class="stat-label">已完成</span></div>
      <div class="stat-card ${overdue.length ? 'stat-bad' : ''}"><b class="stat-num">${overdue.length}</b><span class="stat-label">已逾期</span></div>
      <div class="stat-card"><b class="stat-num">${streak}</b><span class="stat-label">连续专注 · 天</span></div>
    </div>
    <div class="quick-add">${svgIcon('plus', 16)}<input id="qa-today" placeholder="添加一件今天要做的事，回车保存" maxlength="500"></div>
    ${sectionHtml('已逾期', overdue, { showList: true })}
    ${sectionHtml('今天', todayActive, { showList: true, always: true, emptyText: '今天没有安排，享受留白，或添加一件小事' })}
    ${sectionHtml('未来七天', upcoming, { showList: true })}
    ${sectionHtml('今天已完成', doneToday, { showList: true, collapsible: true })}`;

  const qa = $('#qa-today');
  qa.addEventListener('keydown', async e => {
    if (e.key !== 'Enter') return;
    const title = qa.value.trim();
    if (!title) return;
    qa.value = '';
    try {
      const data = await api('POST', '/api/tasks', { title, due: today, list_id: inboxList().id });
      mergeTask(data.task);
      renderAll();
      const el = $('#qa-today');
      if (el) el.focus();
    } catch (err) { toast(err.message); }
  });
}

/* ---------------- 任务视图 ---------------- */

function renderTasks() {
  const view = $('#view');
  const listId = state.route.listId || 'all';
  const list = listId === 'all' ? null : listById(listId);
  if (listId !== 'all' && !list) { location.hash = '#/tasks'; return; }

  const f = state.ui.filters;
  const scopeAll = activeTasks().filter(t => listId === 'all' || t.list_id === listId);
  const allTags = [...new Set(scopeAll.flatMap(t => t.tags))].sort((a, b) => a.localeCompare(b, 'zh'));
  const scope = f.tag ? scopeAll.filter(t => t.tags.includes(f.tag)) : scopeAll;
  const activeArr = sortTasks(scope.filter(t => !t.completed), f.sort);
  const doneArr = sortTasks(scope.filter(t => t.completed), 'created');
  const canDrag = f.sort === 'manual' && f.status === 'active' && !f.tag;

  view.innerHTML = `
    <div class="page-head">
      <div class="page-head-main">
        <h1 class="page-title">${list ? `<i class="list-dot lg" style="background:${esc(list.color)}"></i>` : ''}${esc(list ? list.name : '全部任务')}</h1>
        <p class="page-sub">${activeArr.length} 件进行中 · ${doneArr.length} 件已完成</p>
      </div>
      ${list ? `<button class="icon-btn" data-action="edit-list" data-id="${list.id}" title="编辑清单">${svgIcon('pencil')}</button>` : ''}
    </div>
    <div class="filter-bar">
      <div class="seg">
        ${[['active', '进行中'], ['completed', '已完成'], ['all', '全部']].map(([v, label]) =>
          `<button class="seg-item ${f.status === v ? 'on' : ''}" data-action="filter-status" data-v="${v}">${label}</button>`).join('')}
      </div>
      <span class="flex-1"></span>
      <select id="sort-select" class="input input-sm" title="排序方式">
        <option value="manual">手动排序</option>
        <option value="due">按截止日期</option>
        <option value="priority">按优先级</option>
        <option value="created">按创建时间</option>
      </select>
    </div>
    ${allTags.length ? `<div class="tag-row">
      <button class="chip ${!f.tag ? 'chip-on' : ''}" data-action="filter-tag" data-tag="">全部标签</button>
      ${allTags.map(t => `<button class="chip ${f.tag === t ? 'chip-on' : ''}" data-action="filter-tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}
    </div>` : ''}
    <div class="quick-add">${svgIcon('plus', 16)}<input id="qa-tasks" placeholder="${list ? `添加到「${esc(list.name)}」，回车保存` : '添加到收件箱，回车保存'}" maxlength="500"></div>
    ${f.status !== 'completed' ? sectionHtml(f.tag ? `标签 #${f.tag}` : '进行中', activeArr, {
      showList: !list, draggable: canDrag, domId: 'active-list', always: true,
      emptyText: f.tag ? '这个标签下没有进行中的任务' : (list ? '清单还空着，添加第一件任务吧' : '没有进行中的任务，太棒了'),
    }) : ''}
    ${f.status !== 'active' ? sectionHtml('已完成', doneArr, { showList: !list, collapsible: f.status === 'all', emptyText: '还没有已完成的任务' }) : ''}`;

  $('#sort-select').value = f.sort;

  const qa = $('#qa-tasks');
  qa.addEventListener('keydown', async e => {
    if (e.key !== 'Enter') return;
    const title = qa.value.trim();
    if (!title) return;
    qa.value = '';
    try {
      const data = await api('POST', '/api/tasks', { title, list_id: list ? list.id : inboxList().id });
      mergeTask(data.task);
      renderAll();
      const el = $('#qa-tasks');
      if (el) el.focus();
    } catch (err) { toast(err.message); }
  });

  if (canDrag) bindTaskDnD();
}

function bindTaskDnD() {
  const listEl = document.getElementById('active-list');
  if (!listEl) return;
  let dragId = null;
  let after = false;

  listEl.addEventListener('dragstart', e => {
    const row = e.target.closest('.task-row');
    if (!row) return;
    dragId = row.dataset.id;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch { /* 忽略 */ }
  });

  listEl.addEventListener('dragover', e => {
    const row = e.target.closest('.task-row');
    if (!row || row.dataset.id === dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = row.getBoundingClientRect();
    after = e.clientY > rect.top + rect.height / 2;
    $$('.task-row', listEl).forEach(r => r.classList.remove('drag-above', 'drag-below'));
    row.classList.add(after ? 'drag-below' : 'drag-above');
  });

  listEl.addEventListener('dragend', () => {
    dragId = null;
    $$('.task-row', listEl).forEach(r => r.classList.remove('dragging', 'drag-above', 'drag-below'));
  });

  listEl.addEventListener('drop', async e => {
    const row = e.target.closest('.task-row');
    const target = row && row.dataset.id !== dragId ? row : null;
    $$('.task-row', listEl).forEach(r => r.classList.remove('dragging', 'drag-above', 'drag-below'));
    if (!target || !dragId) { dragId = null; return; }
    e.preventDefault();
    const ids = $$('.task-row', listEl).map(r => r.dataset.id).filter(id => id !== dragId);
    let at = ids.indexOf(target.dataset.id);
    if (after) at += 1;
    ids.splice(at, 0, dragId);
    dragId = null;
    try {
      const data = await api('POST', '/api/tasks/reorder', { ids });
      (data.tasks || []).forEach(mergeTask);
      renderView();
    } catch (err) { toast(err.message); }
  });
}

/* ---------------- 笔记视图 ---------------- */

let pendingNote = null;
let saveTimer = null;
let trashSeq = 0;

function sortedNotes() {
  const q = state.ui.noteSearch.trim().toLowerCase();
  let arr = activeNotes();
  if (q) arr = arr.filter(n => (n.title + '\n' + n.content).toLowerCase().includes(q));
  return arr.sort((a, b) => (b.pinned - a.pinned) || (new Date(b.updated_at) - new Date(a.updated_at)));
}

function noteBarColor(color) {
  return NOTE_COLORS.find(c => c.v === color) ? color : 'var(--line-2)';
}

function renderNotes() {
  const view = $('#view');
  const notes = sortedNotes();
  let noteId = state.route.noteId;
  if (noteId && !noteById(noteId)) noteId = null;
  if (!noteId && notes.length && window.innerWidth > 860) {
    noteId = notes[0].id;
    state.route.noteId = noteId;
    history.replaceState(null, '', '#/notes/' + noteId);
  }

  view.innerHTML = `
    <div class="notes-layout ${noteId ? 'has-editor' : ''}">
      <aside class="notes-side">
        <div class="notes-side-top">
          <div class="notes-search">${svgIcon('search', 15)}<input id="note-search" placeholder="搜索笔记" value="${esc(state.ui.noteSearch)}" spellcheck="false"></div>
          <button class="btn btn-primary btn-block" data-action="new-note">${svgIcon('plus', 16)}新建笔记</button>
        </div>
        <div class="notes-list" id="notes-list"></div>
      </aside>
      <section class="notes-editor-wrap" id="editor-wrap"></section>
    </div>`;

  renderNoteList();
  if (noteId) openEditor(noteId);
  else renderEditorEmpty();

  const search = $('#note-search');
  search.addEventListener('input', () => {
    state.ui.noteSearch = search.value;
    renderNoteList();
  });
}

function renderNoteList() {
  const el = $('#notes-list');
  if (!el) return;
  const arr = sortedNotes();
  el.innerHTML = arr.length ? arr.map(n => `
    <button class="note-card ${state.route.noteId === n.id ? 'on' : ''}" data-note-id="${n.id}">
      <span class="note-bar" style="background:${noteBarColor(n.color)}"></span>
      <span class="note-card-main">
        <span class="note-card-title">${n.pinned ? svgIcon('pin', 12) : ''}${esc(n.title || '无题')}</span>
        <span class="note-card-snippet">${esc(snippet(n.content)) || '<span class="dim">（空）</span>'}</span>
        <span class="note-card-time">${relTime(n.updated_at)}</span>
      </span>
    </button>`).join('')
    : `<div class="notes-empty">${state.ui.noteSearch ? '没有匹配的笔记' : '还没有笔记，新建一张吧'}</div>`;

  el.onclick = e => {
    const card = e.target.closest('[data-note-id]');
    if (card) location.hash = '#/notes/' + card.dataset.noteId;
  };
}

function renderEditorEmpty() {
  const wrap = $('#editor-wrap');
  if (!wrap) return;
  $('.notes-layout') && $('.notes-layout').classList.remove('has-editor');
  wrap.innerHTML = `<div class="editor-empty">${EMPTY_SVG.notes}<p>选择左侧笔记，或新建一张</p>
    <button class="btn btn-primary" data-action="new-note">${svgIcon('plus', 15)}新建笔记</button></div>`;
}

function openEditor(noteId) {
  const wrap = $('#editor-wrap');
  const n = noteById(noteId);
  if (!wrap) return;
  if (!n) { renderEditorEmpty(); return; }
  const layout = $('.notes-layout');
  if (layout) layout.classList.add('has-editor');
  state.route.noteId = noteId;

  wrap.innerHTML = `
    <div class="editor-toolbar">
      <button class="icon-btn editor-back" data-action="notes-back" title="返回列表">${svgIcon('arrowLeft', 17)}</button>
      <button class="btn btn-sm ${n.pinned ? 'is-pinned' : ''}" data-action="note-pin" data-id="${n.id}">${svgIcon('pin', 13)}${n.pinned ? '已置顶' : '置顶'}</button>
      <div class="color-row editor-colors">
        ${NOTE_COLORS.map(c => `<button class="color-dot sm ${n.color === c.v ? 'on' : ''}" data-action="note-color" data-id="${n.id}" data-c="${c.v}" style="background:${c.v || 'var(--line-2)'}" title="${c.name}"></button>`).join('')}
      </div>
      <span class="flex-1"></span>
      <button class="btn btn-sm" data-action="note-preview" id="btn-preview">${svgIcon('eye', 13)}预览</button>
      <button class="btn btn-sm btn-danger-ghost" data-action="note-delete" data-id="${n.id}">${svgIcon('trash', 13)}删除</button>
    </div>
    <div class="editor-scroll">
      <input id="editor-title" class="editor-title" placeholder="标题" value="${esc(n.title)}" spellcheck="false">
      <div class="editor-body">
        <textarea id="editor-content" class="editor-content" placeholder="写点什么…（支持 Markdown，自动保存）" spellcheck="false">${esc(n.content)}</textarea>
        <div id="editor-preview" class="md editor-preview" hidden></div>
      </div>
    </div>
    <div class="editor-foot">
      <span id="editor-count">${n.content.length} 字</span>
      <span class="flex-1"></span>
      <span id="editor-state">最后编辑 ${relTime(n.updated_at)}</span>
    </div>`;

  const titleEl = $('#editor-title');
  const contentEl = $('#editor-content');
  const countEl = $('#editor-count');

  const grow = () => {
    contentEl.style.height = 'auto';
    contentEl.style.height = Math.max(300, contentEl.scrollHeight) + 'px';
  };
  grow();

  const onChange = () => {
    countEl.textContent = contentEl.value.length + ' 字';
    scheduleNoteSave(n.id);
  };
  titleEl.addEventListener('input', onChange);
  contentEl.addEventListener('input', () => { grow(); onChange(); });
  contentEl.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); flushNoteSave(); }
  });
}

function setEditorState(text, cls) {
  const el = $('#editor-state');
  if (el) {
    el.textContent = text;
    el.classList.toggle('err', cls === 'err');
  }
}

function scheduleNoteSave(noteId) {
  const titleEl = $('#editor-title');
  const contentEl = $('#editor-content');
  if (!titleEl || !contentEl) return;
  pendingNote = { id: noteId, title: titleEl.value, content: contentEl.value };
  setEditorState('编辑中…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushNoteSave, 800);
}

async function flushNoteSave() {
  const p = pendingNote;
  if (!p) return;
  pendingNote = null;
  clearTimeout(saveTimer);
  const n = noteById(p.id);
  if (!n) return;
  setEditorState('保存中…');
  try {
    const data = await api('PATCH', '/api/notes/' + p.id, { title: p.title, content: p.content });
    mergeNote(data.note);
    setEditorState('已保存 ' + fmtTime(new Date()));
    renderNoteList();
  } catch (err) {
    setEditorState('保存失败', 'err');
    toast('笔记保存失败：' + err.message);
  }
}

function togglePreview() {
  const ta = $('#editor-content');
  const pv = $('#editor-preview');
  const btn = $('#btn-preview');
  if (!ta || !pv || !btn) return;
  if (pv.hidden) {
    pv.innerHTML = renderMarkdown(ta.value);
    pv.hidden = false;
    ta.hidden = true;
    btn.innerHTML = svgIcon('pencil', 13) + '编辑';
  } else {
    ta.hidden = false;
    pv.hidden = true;
    btn.innerHTML = svgIcon('eye', 13) + '预览';
  }
}

async function createNote() {
  const data = await api('POST', '/api/notes', {});
  mergeNote(data.note);
  location.hash = '#/notes/' + data.note.id;
  toast('已新建笔记');
}

/* ---------------- 回收站视图 ---------------- */

async function renderTrash() {
  const token = ++trashSeq;
  const view = $('#view');
  view.innerHTML = `<div class="loading">加载中…</div>`;
  let data;
  try { data = await api('GET', '/api/trash'); } catch (err) {
    if (token === trashSeq) view.innerHTML = emptyState(EMPTY_SVG.trash, err.message);
    return;
  }
  if (token !== trashSeq) return;

  const tab = state.ui.trashTab === 'note' ? 'note' : 'task';
  const items = tab === 'task' ? data.tasks : data.notes;

  view.innerHTML = `
    <div class="page-head">
      <div class="page-head-main">
        <h1 class="page-title">回收站</h1>
        <p class="page-sub">删除的内容保留 30 天，之后自动清除。</p>
      </div>
    </div>
    <div class="tab-row">
      <button class="tab ${tab === 'task' ? 'on' : ''}" data-action="trash-tab" data-tab="task">任务 <b>${data.tasks.length}</b></button>
      <button class="tab ${tab === 'note' ? 'on' : ''}" data-action="trash-tab" data-tab="note">笔记 <b>${data.notes.length}</b></button>
      <span class="flex-1"></span>
      ${data.tasks.length + data.notes.length ? `<button class="btn btn-sm" data-action="trash-clear">清空回收站</button>` : ''}
    </div>
    ${items.length ? `<div class="trash-list">${items.map(x => `
      <div class="trash-row">
        <div class="trash-main">
          <div class="trash-title">${esc(trunc(x.title || '无题', 60))}</div>
          <div class="trash-meta">删除于 ${fmtDateTime(x.deleted_at)}</div>
        </div>
        <button class="btn btn-sm" data-action="trash-restore" data-type="${tab}" data-id="${x.id}">恢复</button>
        <button class="btn btn-sm btn-danger-ghost" data-action="trash-purge" data-type="${tab}" data-id="${x.id}">彻底删除</button>
      </div>`).join('')}</div>`
    : emptyState(EMPTY_SVG.trash, tab === 'task' ? '回收站里没有任务' : '回收站里没有笔记')}`;
}

/* ---------------- 删除流程（带撤销） ---------------- */

async function deleteTaskFlow(id) {
  const t = taskById(id);
  if (!t) return;
  await api('DELETE', '/api/tasks/' + id);
  state.tasks = state.tasks.filter(x => x.id !== id);
  renderAll();
  toast(`已删除「${trunc(t.title, 16)}」`, {
    action: '撤销', duration: 6000,
    onAction: async () => {
      const d = await api('POST', '/api/trash/restore', { type: 'task', id });
      mergeTask(d.task);
      renderAll();
    },
  });
}

async function deleteNoteFlow(id) {
  const n = noteById(id);
  if (!n) return;
  await api('DELETE', '/api/notes/' + id);
  state.notes = state.notes.filter(x => x.id !== id);
  if (state.route.noteId === id) state.route.noteId = null;
  renderAll();
  toast(`已删除「${trunc(n.title || '无题', 16)}」`, {
    action: '撤销', duration: 6000,
    onAction: async () => {
      const d = await api('POST', '/api/trash/restore', { type: 'note', id });
      mergeNote(d.note);
      state.route.noteId = id;
      renderAll();
    },
  });
}

/* ---------------- 动作注册 ---------------- */

Object.assign(ACTIONS, {
  'toggle-task': async el => {
    const t = taskById(el.dataset.id);
    if (!t) return;
    const data = await api('PATCH', '/api/tasks/' + t.id, { completed: !t.completed });
    mergeTask(data.task);
    renderAll();
  },
  'edit-task': el => {
    const t = taskById(el.dataset.id);
    if (t) openTaskModal(t);
  },
  'delete-task': el => deleteTaskFlow(el.dataset.id),
  'push-today': async el => {
    const data = await api('PATCH', '/api/tasks/' + el.dataset.id, { due: todayStr() });
    mergeTask(data.task);
    toast('已放到今天');
    renderAll();
  },
  'goto-list': el => { location.hash = '#/tasks/' + el.dataset.id; },
  'filter-status': el => {
    state.ui.filters.status = el.dataset.v;
    lsSet('filters', state.ui.filters);
    renderView();
  },
  'filter-tag': el => {
    state.ui.filters.tag = el.dataset.tag || null;
    lsSet('filters', state.ui.filters);
    if (state.route.name !== 'tasks') location.hash = '#/tasks';
    else renderView();
  },
  'collapse-done': () => {
    state.ui.doneCollapsed = !state.ui.doneCollapsed;
    renderView();
  },
  'new-note': () => createNote(),
  'notes-back': () => { location.hash = '#/notes'; },
  'note-pin': async el => {
    const n = noteById(el.dataset.id);
    if (!n) return;
    await flushNoteSave();
    const data = await api('PATCH', '/api/notes/' + n.id, { pinned: !n.pinned });
    mergeNote(data.note);
    openEditor(n.id);
    renderNoteList();
  },
  'note-color': async el => {
    const n = noteById(el.dataset.id);
    if (!n) return;
    await flushNoteSave();
    const data = await api('PATCH', '/api/notes/' + n.id, { color: el.dataset.c });
    mergeNote(data.note);
    openEditor(n.id);
    renderNoteList();
  },
  'note-preview': () => togglePreview(),
  'note-delete': el => deleteNoteFlow(el.dataset.id),
  'trash-tab': async el => {
    state.ui.trashTab = el.dataset.tab;
    await renderTrash();
  },
  'trash-restore': async el => {
    const type = el.dataset.type;
    const id = el.dataset.id;
    const data = await api('POST', '/api/trash/restore', { type, id });
    if (type === 'task') mergeTask(data.task); else mergeNote(data.note);
    toast('已恢复');
    renderSidebar();
    renderTrash();
  },
  'trash-purge': async el => {
    const ok = await confirmDialog('彻底删除？', '删除后无法恢复。', { danger: true, confirmText: '删除' });
    if (!ok) return;
    await api('DELETE', `/api/trash/${el.dataset.type}/${el.dataset.id}`);
    renderTrash();
  },
  'trash-clear': async () => {
    const ok = await confirmDialog('清空回收站？', '回收站里的内容将被彻底删除，无法恢复。', { danger: true, confirmText: '清空' });
    if (!ok) return;
    await api('POST', '/api/trash/clear');
    renderTrash();
    toast('已清空回收站');
  },
  'export': () => exportData(),
  'import': () => { const f = $('#dm-file'); if (f) f.click(); },
});

init();