// 个人工作台 — 前端逻辑（无框架，纯原生 JS）
'use strict';

/* ---------- 基础工具 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* 无 body */ }
  if (!res.ok) throw new Error((data && data.error) || `请求失败 (${res.status})`);
  return data;
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const pad = (n) => String(n).padStart(2, '0');
const fmtDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => new Date(s + 'T00:00:00');
const addDaysStr = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return fmtDay(d); };
const fmtCN = (s) => { const d = parseDay(s); return `${d.getMonth() + 1}月${d.getDate()}日 · ${WEEKDAYS[d.getDay()]}`; };
const todayStr = () => fmtDay(new Date());
const relTime = (iso) => {
  const t = new Date(iso); const diff = Date.now() - t.getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  return d === 1 ? '昨天' : `${d} 天前`;
};
const dayDiff = (s) => Math.round((parseDay(s) - parseDay(todayStr())) / 86400000);

/* ---------- 视图切换 ---------- */
let currentView = 'overview';
let lastContentView = 'overview';
function showView(name) {
  currentView = name;
  if (name !== 'search') lastContentView = name;
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === 'view-' + name));
  $$('#nav .nav-item').forEach((b) => b.classList.toggle('is-active', b.dataset.view === name));
  if (name === 'overview') loadOverview();
  if (name === 'tasks') loadTasks();
  if (name === 'todos') loadTodos();
  if (name === 'notes') loadNotes();
  window.scrollTo(0, 0);
}
$$('#nav .nav-item').forEach((btn) => btn.addEventListener('click', () => showView(btn.dataset.view)));
$$('[data-goto]').forEach((btn) => btn.addEventListener('click', () => showView(btn.dataset.goto)));

/* ---------- 主题 ---------- */
const themeToggle = $('#themeToggle');
const applyTheme = (t) => { document.documentElement.dataset.theme = t; localStorage.setItem('wb-theme', t); };
themeToggle.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  toast(next === 'dark' ? '已切换到深色主题' : '已切换到浅色主题');
});
applyTheme(localStorage.getItem('wb-theme') || 'light');

/* ---------- 概览 ---------- */
const RING_C = 2 * Math.PI * 34;
function greet() {
  const h = new Date().getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
function dueBadgeHTML(t) {
  if (t.status === 'done') return '';
  const d = dayDiff(t.due_date);
  if (d < 0) return `<span class="due-badge due-overdue">逾期 ${-d} 天</span>`;
  if (d === 0) return `<span class="due-badge due-today">今天到期</span>`;
  if (d <= 3) return `<span class="due-badge due-soon">${d} 天后</span>`;
  return `<span class="due-badge due-soon">${t.due_date.slice(5)}</span>`;
}
const prioDot = (p) => `<span class="prio-dot prio-${p}" title="优先级：${({ high: '高', medium: '中', low: '低' })[p]}"></span>`;

async function loadOverview() {
  try {
    const { data } = await api('/api/overview');
    const d = new Date();
    $('#ovDate').textContent = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${WEEKDAYS[d.getDay()]}`;
    $('#ovGreet').textContent = greet();
    const t = data;
    const parts = [];
    if (t.todosTotal) parts.push(`今日待办 ${t.todosTotal} 条（已完成 ${t.todosDone}）`);
    else parts.push('今日还没有待办');
    if (t.dueToday.length) parts.push(`${t.dueToday.length} 件任务今天到期`);
    if (t.overdue.length) parts.push(`${t.overdue.length} 件逾期`);
    $('#ovSub').textContent = parts.join('，') + '。';

    const frac = t.todosTotal ? t.todosDone / t.todosTotal : 0;
    $('#ringFg').style.strokeDashoffset = String(RING_C * (1 - frac));
    $('#ringNum').textContent = `${t.todosDone}/${t.todosTotal}`;

    $('#statStrip').innerHTML = [
      { b: t.openTasks, s: '未完成任务', small: '含待开始与进行中' },
      { b: `${t.todosDone}/${t.todosTotal}`, s: '今日待办', small: t.inboxCount ? `另有 ${t.inboxCount} 条在待办池` : '全部有排期' },
      { b: t.totalNotes, s: '笔记总数', small: '含置顶与普通' },
      { b: t.doneWeek, s: '近 7 天完成', small: '任务 + 待办合计' },
    ].map((x) => `<div class="stat"><b>${x.b}</b><span>${x.s}</span><small>${x.small}</small></div>`).join('');

    const renderTodo = (item) => `
      <li class="ov-item ${item.done ? 'done' : ''}" data-id="${item.id}">
        <button class="mini-check ${item.done ? 'done' : ''}" data-toggle-todo="${item.id}" aria-label="切换完成">${item.done ? '✓' : ''}</button>
        <span class="grow">${esc(item.title)}</span>
      </li>`;
    $('#ovTodoList').innerHTML = t.todos.length
      ? t.todos.slice(0, 6).map(renderTodo).join('')
      : '<li class="empty-hint">今天还没有待办，在下方输入框里写一条吧。</li>';

    $('#ovDoingList').innerHTML = t.doing.length
      ? t.doing.slice(0, 6).map((x) => `
        <li class="ov-item" data-open-task="${x.id}" style="cursor:pointer">
          ${prioDot(x.priority)}<span class="grow">${esc(x.title)}</span>${dueBadgeHTML(x)}
        </li>`).join('')
      : '<li class="empty-hint">没有进行中的任务 —— 把待开始的拖进「进行中」吧。</li>';

    const dueItems = [...t.overdue, ...t.dueToday, ...t.soon];
    $('#ovDueList').innerHTML = dueItems.length
      ? dueItems.slice(0, 6).map((x) => `
        <li class="ov-item" data-open-task="${x.id}" style="cursor:pointer">
          ${prioDot(x.priority)}<span class="grow">${esc(x.title)}</span>${dueBadgeHTML(x)}
        </li>`).join('')
      : '<li class="empty-hint">没有即将到期的任务，节奏不错。</li>';

    $('#ovPinnedNotes').innerHTML = t.pinned.length
      ? t.pinned.map((n) => `<button class="note-chip" data-open-note="${n.id}"><b>${esc(n.title)}</b>${esc(n.body.slice(0, 40))}</button>`).join('')
      : '<div class="empty-hint">没有置顶笔记 —— 在笔记里点「置顶」即可固定在此。</div>';

    $('#ovRecentNotes').innerHTML = t.recent.length
      ? t.recent.map((n) => `
        <button class="recent-note" data-open-note="${n.id}">
          <b>${esc(n.title)}</b><span>${esc(n.body.replace(/\s+/g, ' ').slice(0, 90))}</span>
        </button>`).join('')
      : '<div class="empty-hint">还没有笔记。</div>';
  } catch (e) {
    toast('概览加载失败：' + e.message);
  }
}

// 概览里的快捷操作（事件委托）
$('#view-overview').addEventListener('click', async (e) => {
  const toggle = e.target.closest('[data-toggle-todo]');
  if (toggle) {
    const id = Number(toggle.dataset.toggleTodo);
    const cur = toggle.classList.contains('done');
    await api(`/api/todos/${id}`, { method: 'PATCH', body: { done: !cur } });
    loadOverview();
    return;
  }
  const openTask = e.target.closest('[data-open-task]');
  if (openTask) { openTaskDrawer(Number(openTask.dataset.openTask)); return; }
  const openNote = e.target.closest('[data-open-note]');
  if (openNote) { openNoteEditor(Number(openNote.dataset.openNote)); }
});

/* 快速记录 */
let qcKind = 'todo';
$$('#qcSeg button').forEach((b) => b.addEventListener('click', () => {
  qcKind = b.dataset.kind;
  $$('#qcSeg button').forEach((x) => x.classList.toggle('is-on', x === b));
  $('#qcInput').placeholder = { todo: '例如：回复客户邮件…', task: '例如：完成 Q3 复盘…', note: '例如：会议要点…' }[qcKind];
}));
$('#quickCapture').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#qcInput');
  const text = input.value.trim();
  if (!text) return;
  try {
    if (qcKind === 'todo') await api('/api/todos', { method: 'POST', body: { title: text, day: todayStr() } });
    else if (qcKind === 'task') await api('/api/tasks', { method: 'POST', body: { title: text } });
    else await api('/api/notes', { method: 'POST', body: { title: text } });
    input.value = '';
    toast({ todo: '已加入今日待办', task: '已创建任务', note: '已创建笔记' }[qcKind]);
    loadOverview();
  } catch (err) { toast('保存失败：' + err.message); }
});

/* ---------- 任务：列表 / 看板 / 抽屉 ---------- */
const taskFilter = { q: '', status: '', priority: '', tag: '' };
let taskMode = 'list';
const taskTagChipWrap = $('#taskTagChips');

function tagsPills(tags) {
  if (!tags) return '';
  return tags.split(',').map((t) => `<span class="tag-pill">${esc(t)}</span>`).join('');
}
function firstLine(text) {
  const line = String(text || '').split('\n').find((l) => l.trim()) || '';
  return line.length > 90 ? line.slice(0, 90) + '…' : line;
}
function dueBadgeFor(t) {
  if (!t.due_date) return '<span class="task-meta" style="color:var(--ink-faint)">无截止</span>';
  return dueBadgeHTML(t);
}

function taskQueryString() {
  const p = new URLSearchParams();
  if (taskFilter.q) p.set('q', taskFilter.q);
  if (taskFilter.status) p.set('status', taskFilter.status);
  if (taskFilter.priority) p.set('priority', taskFilter.priority);
  if (taskFilter.tag) p.set('tag', taskFilter.tag);
  return p.toString();
}

function renderTaskList(tasks) {
  const list = $('#taskList');
  list.innerHTML = tasks.map((t) => `
    <div class="task-row ${t.status === 'done' ? 'is-done' : ''}" data-id="${t.id}" role="button" tabindex="0">
      <div class="task-prio-bar ${t.priority}"></div>
      <button class="status-circle ${t.status}" data-cycle="${t.id}" title="点击切换状态">${t.status === 'done' ? '✓' : t.status === 'doing' ? '◐' : ''}</button>
      <div class="task-main"><b>${esc(t.title)}</b><small>${tagsPills(t.tags)} ${esc(firstLine(t.detail))}</small></div>
      <div class="task-meta">${dueBadgeFor(t)}<div>更新于 ${relTime(t.updated_at)}</div></div>
    </div>`).join('');
  $('#taskEmpty').classList.toggle('hidden', tasks.length > 0);
  $('#taskListWrap').classList.toggle('hidden', tasks.length === 0);
}

function renderKanban(tasks) {
  const cols = { todo: $('#kColTodo'), doing: $('#kColDoing'), done: $('#kColDone') };
  const counts = { todo: 0, doing: 0, done: 0 };
  for (const col of Object.values(cols)) col.innerHTML = '';
  for (const t of tasks) {
    counts[t.status]++;
    const card = document.createElement('div');
    card.className = 'kcard';
    card.draggable = true;
    card.dataset.id = t.id;
    card.innerHTML = `<b>${esc(t.title)}</b><small>${tagsPills(t.tags)}${esc(firstLine(t.detail))}</small>
      <div class="kcard-foot">${prioDot(t.priority)}${t.due_date ? dueBadgeHTML(t) : ''}</div>`;
    card.addEventListener('dragstart', () => { card.classList.add('dragging'); card.dataset.dragId = t.id; });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('click', () => openTaskDrawer(t.id));
    cols[t.status].appendChild(card);
  }
  $('#kCountTodo').textContent = counts.todo;
  $('#kCountDoing').textContent = counts.doing;
  $('#kCountDone').textContent = counts.done;
  $('#taskEmpty').classList.toggle('hidden', tasks.length > 0);
  $('#taskKanbanWrap').classList.toggle('hidden', tasks.length === 0);
}

async function loadTasks() {
  try {
    const { data } = await api('/api/tasks?' + taskQueryString());
    if (taskMode === 'list') { renderTaskList(data); $('#taskKanbanWrap').classList.add('hidden'); $('#taskListWrap').classList.remove('hidden'); }
    else { renderKanban(data); $('#taskListWrap').classList.add('hidden'); $('#taskKanbanWrap').classList.remove('hidden'); }
    // 标签 chips
    const { data: tags } = await api('/api/meta/tags');
    taskTagChipWrap.innerHTML = tags.slice(0, 8).map((t) =>
      `<button class="chip tag-chip ${taskFilter.tag === t.name ? 'is-on' : ''}" data-tag="${esc(t.name)}">${esc(t.name)} · ${t.count}</button>`).join('');
  } catch (e) { toast('任务加载失败：' + e.message); }
}

// 过滤 chips 事件
$('#taskStatusChips').addEventListener('click', (e) => {
  const btn = e.target.closest('.chip'); if (!btn) return;
  taskFilter.status = btn.dataset.v;
  $$('#taskStatusChips .chip').forEach((c) => c.classList.toggle('is-on', c === btn));
  loadTasks();
});
$('#taskPriorityChips').addEventListener('click', (e) => {
  const btn = e.target.closest('.chip'); if (!btn) return;
  taskFilter.priority = btn.dataset.v;
  $$('#taskPriorityChips .chip').forEach((c) => c.classList.toggle('is-on', c === btn));
  loadTasks();
});
$('#taskTagChips').addEventListener('click', (e) => {
  const btn = e.target.closest('.tag-chip'); if (!btn) return;
  taskFilter.tag = taskFilter.tag === btn.dataset.tag ? '' : btn.dataset.tag;
  loadTasks();
});
let taskSearchTimer;
$('#taskSearch').addEventListener('input', (e) => {
  clearTimeout(taskSearchTimer);
  taskSearchTimer = setTimeout(() => { taskFilter.q = e.target.value.trim(); loadTasks(); }, 220);
});
$('#taskViewToggle').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mode]'); if (!btn) return;
  taskMode = btn.dataset.mode;
  $$('#taskViewToggle button').forEach((b) => b.classList.toggle('is-on', b === btn));
  loadTasks();
});

// 列表：点击打开抽屉 / 点圆圈切换状态
$('#taskList').addEventListener('click', async (e) => {
  const cycle = e.target.closest('[data-cycle]');
  if (cycle) {
    const id = Number(cycle.dataset.cycle);
    const cur = cycle.classList.contains('done') ? 'done' : cycle.classList.contains('doing') ? 'doing' : 'todo';
    const next = cur === 'todo' ? 'doing' : cur === 'doing' ? 'done' : 'todo';
    try { await api(`/api/tasks/${id}`, { method: 'PATCH', body: { status: next } }); loadTasks(); }
    catch (err) { toast(err.message); }
    return;
  }
  const row = e.target.closest('.task-row');
  if (row) openTaskDrawer(Number(row.dataset.id));
});
$('#taskList').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const row = e.target.closest('.task-row'); if (row) openTaskDrawer(Number(row.dataset.id)); }
});

// 看板拖放
$$('.kanban-drop').forEach((zone) => {
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
  zone.addEventListener('drop', async (e) => {
    e.preventDefault(); zone.classList.remove('dragover');
    const card = $('.kcard.dragging');
    const id = card ? Number(card.dataset.id) : null;
    if (!id) return;
    try { await api(`/api/tasks/${id}`, { method: 'PATCH', body: { status: zone.dataset.status || zone.parentElement.dataset.status } }); loadTasks(); toast('已移动到「' + ({ todo: '待开始', doing: '进行中', done: '已完成' })[zone.parentElement.dataset.status] + '」'); }
    catch (err) { toast(err.message); }
  });
});
// 看板快速添加
$$('.kquick').forEach((form) => form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = form.querySelector('input');
  const text = input.value.trim();
  if (!text) return;
  try {
    await api('/api/tasks', { method: 'POST', body: { title: text, status: form.dataset.status } });
    input.value = '';
    loadTasks();
  } catch (err) { toast(err.message); }
}));

// 任务抽屉
let currentTaskId = null;
let taskSaveTimer = null;
const drawer = $('#taskDrawer');
const backdrop = $('#drawerBackdrop');

async function openTaskDrawer(id) {
  currentTaskId = id;
  try {
    const { data: t } = await api(`/api/tasks/${id}`);
  $('#tdTitle').value = t.title;
  $('#tdDetail').value = t.detail || '';
  $('#tdStatus').value = t.status;
  $('#tdPriority').value = t.priority;
  $('#tdDue').value = t.due_date || '';
  $('#tdTags').value = t.tags || '';
  $('#taskSaveState').textContent = '已保存';
  $('#taskSaveState').classList.remove('saving');
  $('#tdToggleDone').textContent = t.status === 'done' ? '重新打开' : '标记完成';
  drawer.classList.add('open');
  backdrop.classList.add('show');
  drawer.setAttribute('aria-hidden', 'false');
  $('#tdTitle').focus();
  } catch (err) { toast('找不到该任务'); }
}
function closeTaskDrawer() {
  drawer.classList.remove('open');
  backdrop.classList.remove('show');
  drawer.setAttribute('aria-hidden', 'true');
  currentTaskId = null;
  loadTasks();
}
function scheduleTaskSave() {
  if (!currentTaskId) return;
  const stateEl = $('#taskSaveState');
  stateEl.textContent = '保存中…'; stateEl.classList.add('saving');
  clearTimeout(taskSaveTimer);
  taskSaveTimer = setTimeout(async () => {
    try {
      await api(`/api/tasks/${currentTaskId}`, {
        method: 'PATCH',
        body: {
          title: $('#tdTitle').value.trim() || '未命名任务',
          detail: $('#tdDetail').value,
          status: $('#tdStatus').value,
          priority: $('#tdPriority').value,
          due_date: $('#tdDue').value || null,
          tags: $('#tdTags').value,
        },
      });
      stateEl.textContent = '已保存 ✓'; stateEl.classList.remove('saving');
    } catch (e) { stateEl.textContent = '保存失败'; }
  }, 600);
}
['#tdTitle', '#tdDetail', '#tdStatus', '#tdPriority', '#tdDue', '#tdTags'].forEach((sel) =>
  $(sel).addEventListener('input', scheduleTaskSave));
$('#tdDue').addEventListener('change', scheduleTaskSave);
$('#closeTaskDrawer').addEventListener('click', closeTaskDrawer);
backdrop.addEventListener('click', closeTaskDrawer);
$('#tdToggleDone').addEventListener('click', async () => {
  if (!currentTaskId) return;
  const cur = $('#tdStatus').value;
  $('#tdStatus').value = cur === 'done' ? 'todo' : 'done';
  scheduleTaskSave();
});
$('#tdDelete').addEventListener('click', async () => {
  if (!currentTaskId) return;
  if (!confirm('确定删除这个任务？')) return;
  await api(`/api/tasks/${currentTaskId}`, { method: 'DELETE' });
  toast('已删除');
  closeTaskDrawer();
});
$('#newTaskBtn').addEventListener('click', async () => {
  const { data } = await api('/api/tasks', { method: 'POST', body: { title: '新任务' } });
  openTaskDrawer(data.id);
  toast('已创建，开始编辑吧');
});

/* ---------- 待办 ---------- */
let todoOffset = 0; // 0=今天, -1=昨天, +1=明天
let todoMode = 'date'; // 或 'inbox'
const currentTodoDay = () => todoMode === 'inbox' ? 'inbox' : addDaysStr(todayStr(), todoOffset);

function renderTodoList(items, day) {
  const list = $('#todoList');
  const done = items.filter((t) => t.done).length;
  const total = items.length;
  $('#tpFill').style.width = total ? `${(done / total) * 100}%` : '0%';
  $('#tpText').textContent = `${done} / ${total} 完成`;
  $('#todoEmpty').classList.toggle('hidden', total > 0);
  list.innerHTML = items.map((t) => {
    const moveBtn = day !== todayStr()
      ? `<button class="todo-move btn-ghost" data-move="${t.id}" style="padding:4px 10px;font-size:11px">→ 今天</button>`
      : '';
    return `
      <li class="todo-item ${t.done ? 'done' : ''}" data-id="${t.id}">
        <button class="todo-check ${t.done ? 'done' : ''}" data-toggle="${t.id}" aria-label="切换完成">${t.done ? '✓' : ''}</button>
        <span class="todo-text">${esc(t.title)}</span>
        ${moveBtn}
        <button class="todo-del" data-del="${t.id}" title="删除">✕</button>
      </li>`;
  }).join('');
}

async function loadTodos() {
  const day = currentTodoDay();
  $('#todoDateLabel').textContent = todoMode === 'inbox' ? '待办池 · 未排期' : fmtCN(day);
  $('#carryBtn').classList.add('hidden');
  try {
    const { data } = await api('/api/todos?day=' + encodeURIComponent(day));
    renderTodoList(data, day);
    if (day === todayStr()) {
      const y = addDaysStr(day, -1);
      const { data: yItems } = await api('/api/todos?day=' + y);
      const pending = yItems.filter((t) => !t.done).length;
      if (pending > 0) {
        const btn = $('#carryBtn');
        btn.textContent = `把昨天未完成的 ${pending} 条移到今天`;
        btn.classList.remove('hidden');
      }
    }
  } catch (e) { toast('待办加载失败：' + e.message); }
}

$('#daySwitch').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-day]'); if (!btn) return;
  const v = btn.dataset.day;
  if (v === 'inbox') { todoMode = 'inbox'; todoOffset = 0; }
  else { todoMode = 'date'; todoOffset = Number(v); }
  $$('#daySwitch button').forEach((b) => b.classList.toggle('is-on', b === btn));
  loadTodos();
});

$('#todoAddForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#todoAddInput');
  const text = input.value.trim();
  if (!text) return;
  const day = currentTodoDay();
  try {
    await api('/api/todos', { method: 'POST', body: { title: text, day } });
    input.value = '';
    loadTodos();
  } catch (err) { toast(err.message); }
});

$('#todoList').addEventListener('click', async (e) => {
  const toggle = e.target.closest('[data-toggle]');
  if (toggle) {
    const id = Number(toggle.dataset.toggle);
    const cur = toggle.classList.contains('done');
    await api(`/api/todos/${id}`, { method: 'PATCH', body: { done: !cur } });
    loadTodos();
    return;
  }
  const del = e.target.closest('[data-del]');
  if (del) {
    await api(`/api/todos/${Number(del.dataset.del)}`, { method: 'DELETE' });
    toast('已删除');
    loadTodos();
    return;
  }
  const move = e.target.closest('[data-move]');
  if (move) {
    await api(`/api/todos/${Number(move.dataset.move)}`, { method: 'PATCH', body: { day: todayStr() } });
    toast('已移到今天');
    loadTodos();
  }
});

$('#carryBtn').addEventListener('click', async () => {
  const y = addDaysStr(todayStr(), -1);
  try {
    const { data } = await api('/api/todos/migrate', { method: 'POST', body: { from: y, to: todayStr() } });
    toast(`已移入 ${data.moved} 条`);
    loadTodos();
  } catch (e) { toast(e.message); }
});

/* ---------- 笔记 ---------- */
const noteFilter = { q: '', tag: '' };
const noteTagChipWrap = $('#noteTagChips');

function noteCardHTML(n) {
  const excerpt = String(n.body || '').replace(/[#*`>\-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);
  return `
    <button class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${n.id}">
      ${n.pinned ? '<span class="note-pin-badge">📌 置顶</span>' : ''}
      <b>${esc(n.title)}</b>
      <span class="note-excerpt">${esc(excerpt) || '（空笔记）'}</span>
      <span class="note-foot">
        <span class="note-tags">${tagsPills(n.tags)}</span>
        <span>${relTime(n.updated_at)}</span>
      </span>
    </button>`;
}

async function loadNotes() {
  try {
    const p = new URLSearchParams();
    if (noteFilter.q) p.set('q', noteFilter.q);
    if (noteFilter.tag) p.set('tag', noteFilter.tag);
    const { data } = await api('/api/notes?' + p);
    $('#noteGrid').innerHTML = data.map(noteCardHTML).join('');
    $('#noteEmpty').classList.toggle('hidden', data.length > 0);
    const { data: tags } = await api('/api/meta/tags');
    noteTagChipWrap.innerHTML = tags.slice(0, 8).map((t) =>
      `<button class="chip tag-chip ${noteFilter.tag === t.name ? 'is-on' : ''}" data-tag="${esc(t.name)}">${esc(t.name)} · ${t.count}</button>`).join('');
  } catch (e) { toast('笔记加载失败：' + e.message); }
}

let noteSearchTimer;
$('#noteSearch').addEventListener('input', (e) => {
  clearTimeout(noteSearchTimer);
  noteSearchTimer = setTimeout(() => { noteFilter.q = e.target.value.trim(); loadNotes(); }, 220);
});
noteTagChipWrap.addEventListener('click', (e) => {
  const btn = e.target.closest('.tag-chip'); if (!btn) return;
  noteFilter.tag = noteFilter.tag === btn.dataset.tag ? '' : btn.dataset.tag;
  loadNotes();
});
$('#noteGrid').addEventListener('click', (e) => {
  const card = e.target.closest('.note-card');
  if (card) openNoteEditor(Number(card.dataset.id));
});

/* 笔记编辑器 + Markdown 预览 */
let currentNoteId = null;
let noteSaveTimer = null;
const noteEditor = $('#noteEditor');
const noteBackdrop = $('#noteBackdrop');

function mdToHtml(src) {
  const escHtml = esc(src);
  const lines = escHtml.split('\n');
  let html = '', inCode = false, listOpen = false;
  const inline = (s) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const closeList = () => { if (listOpen) { html += '</ul>'; listOpen = false; } };
  for (const raw of lines) {
    const line = raw;
    if (/^```/.test(line.trim())) {
      if (inCode) { html += '</pre>'; inCode = false; } else { closeList(); html += '<pre>'; inCode = true; }
      continue;
    }
    if (inCode) { html += line + '\n'; continue; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { closeList(); const lv = h[1].length; html += `<h${lv}>${inline(h[2])}</h${lv}>`; continue; }
    if (/^\s*[-*]\s+/.test(line)) { if (!listOpen) { html += '<ul>'; listOpen = true; } html += `<li>${inline(line.replace(/^\s*[-*]\s+/, ''))}</li>`; continue; }
    if (/^\s*>\s?/.test(line)) { closeList(); html += `<blockquote>${inline(line.replace(/^\s*>\s?/, ''))}</blockquote>`; continue; }
    if (/^---+$/.test(line.trim())) { closeList(); html += '<hr>'; continue; }
    if (!line.trim()) { closeList(); continue; }
    closeList();
    html += `<p>${inline(line)}</p>`;
  }
  if (inCode) html += '</pre>';
  if (listOpen) html += '</ul>';
  return html;
}

async function openNoteEditor(id) {
  currentNoteId = id;
  let n;
  try {
    const { data } = await api(`/api/notes/${id}`);
    n = data;
  } catch { toast('找不到该笔记'); return; }
  $('#neTitle').value = n.title;
  $('#neBody').value = n.body;
  $('#neTags').value = n.tags || '';
  $('#nePin').classList.toggle('is-on', !!n.pinned);
  $('#nePin').style.color = n.pinned ? 'var(--amber)' : '';
  setNoteTab('edit');
  $('#noteSaveState').textContent = '已保存';
  $('#noteSaveState').classList.remove('saving');
  noteEditor.classList.add('open');
  noteBackdrop.classList.add('show');
  noteEditor.setAttribute('aria-hidden', 'false');
  $('#neTitle').focus();
}
function closeNoteEditor() {
  noteEditor.classList.remove('open');
  noteBackdrop.classList.remove('show');
  noteEditor.setAttribute('aria-hidden', 'true');
  currentNoteId = null;
  loadNotes();
}
function setNoteTab(tab) {
  const edit = tab === 'edit';
  $('#neEditTab').classList.toggle('is-on', edit);
  $('#nePreviewTab').classList.toggle('is-on', !edit);
  $('#neBody').classList.toggle('hidden', !edit);
  $('#nePreview').classList.toggle('hidden', edit);
  if (!edit) $('#nePreview').innerHTML = mdToHtml($('#neBody').value);
}
$('#neEditTab').addEventListener('click', () => setNoteTab('edit'));
$('#nePreviewTab').addEventListener('click', () => setNoteTab('preview'));

function scheduleNoteSave() {
  if (!currentNoteId) return;
  const stateEl = $('#noteSaveState');
  const title = $('#neTitle').value.trim();
  if (!title) { stateEl.textContent = '标题不能为空'; stateEl.classList.add('saving'); return; }
  stateEl.textContent = '保存中…'; stateEl.classList.add('saving');
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(async () => {
    try {
      await api(`/api/notes/${currentNoteId}`, {
        method: 'PATCH',
        body: { title, body: $('#neBody').value, tags: $('#neTags').value },
      });
      stateEl.textContent = '已保存 ✓'; stateEl.classList.remove('saving');
    } catch (e) { stateEl.textContent = '保存失败'; }
  }, 700);
}
['#neTitle', '#neBody', '#neTags'].forEach((sel) => $(sel).addEventListener('input', scheduleNoteSave));
$('#nePin').addEventListener('click', async () => {
  if (!currentNoteId) return;
  const isPinned = $('#nePin').classList.contains('is-on');
  await api(`/api/notes/${currentNoteId}`, { method: 'PATCH', body: { pinned: !isPinned } });
  $('#nePin').classList.toggle('is-on', !isPinned);
  $('#nePin').style.color = !isPinned ? 'var(--amber)' : '';
  toast(!isPinned ? '已置顶' : '已取消置顶');
});
$('#closeNoteEditor').addEventListener('click', closeNoteEditor);
noteBackdrop.addEventListener('click', closeNoteEditor);
$('#neDelete').addEventListener('click', async () => {
  if (!currentNoteId) return;
  if (!confirm('确定删除这篇笔记？')) return;
  await api(`/api/notes/${currentNoteId}`, { method: 'DELETE' });
  toast('已删除');
  closeNoteEditor();
});
$('#newNoteBtn').addEventListener('click', async () => {
  const { data } = await api('/api/notes', { method: 'POST', body: { title: '新笔记' } });
  openNoteEditor(data.id);
  toast('已创建，开始记录吧');
});

/* ---------- 全局搜索 ---------- */
const searchInput = $('#globalSearch');
let searchTimer;
function renderSearch(data, term) {
  $('#searchSummary').textContent = `「${term}」的搜索结果：任务 ${data.tasks.length} · 待办 ${data.todos.length} · 笔记 ${data.notes.length}`;
  const group = (title, items, kind) => {
    if (!items.length) return '';
    return `<div class="search-group"><h3>${title}</h3>` + items.map((it) => `
      <button class="search-hit" data-kind="${kind}" data-id="${it.id}" data-day="${it.day || ''}">
        <span class="grow">${esc(it.title)}</span><small>${kind === 'note' ? relTime(it.updated_at) : (it.due_date || it.day || '')}</small>
      </button>`).join('') + `</div>`;
  };
  const html = group('任务', data.tasks, 'task') + group('待办', data.todos, 'todo') + group('笔记', data.notes, 'note');
  $('#searchResults').innerHTML = html || '<div class="search-empty">没有匹配的结果，试试其他关键词。</div>';
}
searchInput.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const term = e.target.value.trim();
  searchTimer = setTimeout(async () => {
    if (!term) { showView(lastContentView); return; }
    showView('search');
    try { const { data } = await api('/api/search?q=' + encodeURIComponent(term)); renderSearch(data, term); }
    catch (err) { toast(err.message); }
  }, 200);
});
$('#searchResults').addEventListener('click', (e) => {
  const hit = e.target.closest('.search-hit'); if (!hit) return;
  const id = Number(hit.dataset.id);
  if (hit.dataset.kind === 'task') { showView('tasks'); openTaskDrawer(id); }
  else if (hit.dataset.kind === 'note') { showView('notes'); openNoteEditor(id); }
  else { showView('todos'); const d = hit.dataset.day; todoMode = d ? 'date' : 'inbox'; todoOffset = d ? Math.round((parseDay(d) - parseDay(todayStr())) / 86400000) : 0; loadTodos(); }
});

/* ---------- 快捷键 ---------- */
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
  if (e.key === 'Escape') {
    if (noteEditor.classList.contains('open')) return closeNoteEditor();
    if (drawer.classList.contains('open')) return closeTaskDrawer();
    searchInput.blur();
    return;
  }
  if (typing) return;
  const k = e.key;
  if (k === '1') showView('overview');
  else if (k === '2') showView('tasks');
  else if (k === '3') showView('todos');
  else if (k === '4') showView('notes');
  else if (k === '/') { e.preventDefault(); searchInput.focus(); }
  else if (k === 'n' || k === 'N') {
    e.preventDefault();
    if (currentView === 'tasks') $('#newTaskBtn').click();
    else if (currentView === 'notes') $('#newNoteBtn').click();
    else if (currentView === 'todos') $('#todoAddInput').focus();
    else $('#qcInput').focus();
  }
});

/* ---------- 启动 ---------- */
showView('overview');
