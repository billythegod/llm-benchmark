/* 个人工作台 · 前端逻辑 */
'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

let state = null;
let saveTimer = null;
let dirty = false;

const ui = {
  view: 'overview',
  taskSearch: '', projectFilter: 'all', priorityFilter: 'all', hideDone: false, taskView: 'board',
  noteSearch: '', noteTag: 'all', selectedNoteId: null, notePreview: false,
  todayDate: todayStr(0),
};

/* ---------- 基础工具 ---------- */
function uid(p) { return p + '_' + Math.random().toString(36).slice(2, 10); }
function pad(n) { return String(n).padStart(2, '0'); }
function todayStr(offset = 0) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function dateFromStr(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function shiftDateStr(s, days) {
  const d = dateFromStr(s) || new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function diffDays(aStr, bStr) { // a - b（天）
  const a = dateFromStr(aStr), b = dateFromStr(bStr);
  if (!a || !b) return 0;
  return Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5);
}
const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];
function fmtDateCN(s) {
  const d = dateFromStr(s); if (!d) return s || '';
  return `${d.getMonth() + 1}月${d.getDate()}日 星期${WEEK_CN[d.getDay()]}`;
}
function fmtShort(s) { const d = dateFromStr(s); return d ? `${d.getMonth() + 1}月${d.getDate()}日` : (s || ''); }
function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso); const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const t = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (ds === todayStr(0)) return '今天 ' + t;
  if (ds === todayStr(-1)) return '昨天 ' + t;
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${t}`;
}
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function parseTags(raw) {
  const seen = new Set(); const out = [];
  String(raw || '').split(/[,，、]/).forEach((t) => {
    const v = t.trim(); if (v && !seen.has(v)) { seen.add(v); out.push(v); }
  });
  return out;
}
function debounce(fn, ms) { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; }
function greetingWord() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了'; if (h < 12) return '早上好'; if (h < 14) return '中午好';
  if (h < 18) return '下午好'; return '晚上好';
}
function icon(id, cls) { return `<svg class="ic ${cls || ''}"><use href="#${id}"/></svg>`; }
function toast(msg) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, 2600);
}

/* ---------- 持久化 ---------- */
function setSaveState(busy, text) {
  const dot = $('#saveState .dot'), txt = $('#saveStateText');
  if (dot) dot.classList.toggle('busy', !!busy);
  if (txt && text) txt.textContent = text;
}
async function doSave() {
  if (!state) return;
  dirty = true;
  setSaveState(true, '保存中…');
  try {
    const res = await fetch('/api/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }), keepalive: true,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    dirty = false;
    const now = new Date();
    setSaveState(false, `已保存到本机 · ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`);
    try { localStorage.setItem('wb-theme-cache', state.settings.theme || 'auto'); } catch {}
  } catch (e) {
    setSaveState(false, '保存失败：服务可能未运行');
    toast('保存失败，请确认本地服务正在运行（重新运行 npm start）');
  }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(doSave, 350);
}
window.addEventListener('beforeunload', () => {
  if (dirty && state) {
    try { navigator.sendBeacon('/api/state', new Blob([JSON.stringify({ state })], { type: 'application/json' })); } catch {}
  }
});

function normalizeState(raw) {
  const s = (raw && typeof raw === 'object') ? raw : {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  return {
    version: 1,
    settings: Object.assign({ name: '', theme: 'auto', focusMinutes: 25 }, s.settings || {}),
    tasks: arr(s.tasks), dailyItems: arr(s.dailyItems), routines: arr(s.routines),
    routineChecks: (s.routineChecks && typeof s.routineChecks === 'object') ? s.routineChecks : {},
    dayNotes: (s.dayNotes && typeof s.dayNotes === 'object') ? s.dayNotes : {},
    notes: arr(s.notes), focusSessions: arr(s.focusSessions),
  };
}
function emptyState() {
  return {
    version: 1,
    settings: { name: '', theme: (state && state.settings.theme) || 'auto', focusMinutes: 25 },
    tasks: [], dailyItems: [], routines: [], routineChecks: {}, dayNotes: {}, notes: [], focusSessions: [],
  };
}

/* ---------- 主题 ---------- */
function applyTheme(mode, persist) {
  if (!['light', 'dark', 'auto'].includes(mode)) mode = 'auto';
  if (state) state.settings.theme = mode;
  const dark = mode === 'dark' || (mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#themeSelect').value = mode;
  try { localStorage.setItem('wb-theme-cache', mode); } catch {}
  if (persist) save();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (state && state.settings.theme === 'auto') applyTheme('auto', false);
});

/* ---------- 任务工具 ---------- */
const PRIO_W = { high: 0, med: 1, low: 2 };
const PRIO_LABEL = { high: '高优先', med: '中优先', low: '低优先' };
const STATUS_LABEL = { todo: '待处理', doing: '进行中', done: '已完成' };
function subtaskProgress(t) {
  const total = (t.subtasks || []).length;
  const done = (t.subtasks || []).filter((s) => s.done).length;
  return { done, total, pct: total ? Math.round(done / total * 100) : 0 };
}
function setTaskStatus(t, status) {
  t.status = status;
  t.updatedAt = new Date().toISOString();
  if (status === 'done') { if (!t.completedAt) t.completedAt = new Date().toISOString(); }
  else t.completedAt = null;
}
function dueBadge(t) {
  if (!t.due || t.status === 'done') return '';
  const d = diffDays(t.due, todayStr(0));
  if (d < 0) return `<span class="badge due-over">逾期 ${-d} 天 · ${fmtShort(t.due)}</span>`;
  if (d === 0) return `<span class="badge due-today">今天截止</span>`;
  if (d === 1) return `<span class="badge due-soon">明天截止</span>`;
  if (d <= 7) return `<span class="badge due-soon">${d} 天后截止</span>`;
  return `<span class="badge due-soon">${fmtShort(t.due)}</span>`;
}
function taskBadges(t) {
  let h = `<span class="badge ${t.priority}">${PRIO_LABEL[t.priority] || '中优先'}</span>`;
  h += dueBadge(t);
  if (t.project) h += `<span class="badge proj">${escapeHtml(t.project)}</span>`;
  (t.tags || []).slice(0, 2).forEach((tag) => { h += `<span class="badge tag">${escapeHtml(tag)}</span>`; });
  if (t.status === 'done') h += `<span class="badge done">已完成</span>`;
  return h;
}
function filteredTasks() {
  const q = ui.taskSearch.trim().toLowerCase();
  return state.tasks.filter((t) => {
    if (ui.hideDone && t.status === 'done') return false;
    if (ui.projectFilter !== 'all' && (t.project || '') !== ui.projectFilter) return false;
    if (ui.priorityFilter !== 'all' && t.priority !== ui.priorityFilter) return false;
    if (q) {
      const hay = `${t.title} ${t.desc || ''} ${t.project || ''} ${(t.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
function allProjects() {
  return Array.from(new Set(state.tasks.map((t) => (t.project || '').trim()).filter(Boolean))).sort();
}
function routineDone(date, rid) { return !!(state.routineChecks[date] && state.routineChecks[date][rid]); }
function routineStreak(rid, asOf) {
  let d = asOf; let n = 0;
  if (!routineDone(d, rid)) d = shiftDateStr(d, -1);
  while (n < 365 && routineDone(d, rid)) { n++; d = shiftDateStr(d, -1); }
  return n;
}

/* ---------- Markdown（安全渲染） ---------- */
function inlineMd(escaped) {
  return escaped
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}
function renderMarkdown(src) {
  const lines = String(src || '').split('\n');
  const out = []; let list = null; let para = [];
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const flushPara = () => { if (para.length) { out.push(`<p>${inlineMd(escapeHtml(para.join(' ')))}</p>`); para = []; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    const check = trimmed.match(/^[-*]\s+\[( |x|X)\]\s+(.*)$/);
    const ul = trimmed.match(/^[-*]\s+(.*)$/);
    const ol = trimmed.match(/^\d+[.)]\s+(.*)$/);
    const h = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (h) { closeList(); flushPara(); const lv = h[1].length; out.push(`<h${lv}>${inlineMd(escapeHtml(h[2]))}</h${lv}>`); }
    else if (/^---+$/.test(trimmed)) { closeList(); flushPara(); out.push('<hr>'); }
    else if (check) {
      flushPara();
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
      const done = check[1].toLowerCase() === 'x';
      out.push(`<li class="md-check"><input type="checkbox" disabled ${done ? 'checked' : ''}>${inlineMd(escapeHtml(check[2]))}</li>`);
    } else if (ul) {
      flushPara();
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li>${inlineMd(escapeHtml(ul[1]))}</li>`);
    } else if (ol) {
      flushPara();
      if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
      out.push(`<li>${inlineMd(escapeHtml(ol[1]))}</li>`);
    } else if (trimmed.startsWith('&gt;') || trimmed.startsWith('>')) {
      closeList(); flushPara();
      out.push(`<blockquote>${inlineMd(escapeHtml(trimmed.replace(/^>\s?/, '')))}</blockquote>`);
    } else if (trimmed === '') { closeList(); flushPara(); }
    else { closeList(); para.push(trimmed); }
  }
  closeList(); flushPara();
  return out.join('\n');
}

/* ---------- 导航 ---------- */
const VIEW_META = {
  overview: () => ['概览', fmtDateCN(todayStr(0))],
  tasks: () => ['任务板', `${state.tasks.filter((t) => t.status !== 'done').length} 项未完成 · 拖动卡片可切换状态`],
  today: () => ['今日', fmtDateCN(ui.todayDate)],
  notes: () => ['笔记', `${state.notes.length} 篇笔记 · 置顶与标签让查找更快`],
  focus: () => ['专注', '番茄钟帮你一次只做一件事'],
};
function showView(name) {
  ui.view = name;
  $$('.nav-item').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  ['overview', 'tasks', 'today', 'notes', 'focus'].forEach((v) => { $('#view-' + v).hidden = v !== name; });
  const [title, sub] = VIEW_META[name]();
  $('#viewTitle').textContent = title;
  $('#viewSub').textContent = sub;
  const labels = { overview: '新建任务', tasks: '新建任务', today: '添加待办', notes: '新建笔记', focus: '开始专注' };
  $('#quickNewLabel').textContent = labels[name];
  if (name === 'notes' && !ui.selectedNoteId && state.notes.length) {
    selectNote(sortedNotes()[0].id, false);
  }
  window.scrollTo({ top: 0 });
}
function renderNavBadges() {
  const undone = state.tasks.filter((t) => t.status !== 'done').length;
  const overdue = state.tasks.filter((t) => t.status !== 'done' && t.due && diffDays(t.due, todayStr(0)) < 0).length;
  const todayUndone = state.dailyItems.filter((i) => i.date === todayStr(0) && !i.done).length
    + state.routines.filter((r) => !routineDone(todayStr(0), r.id)).length;
  const b1 = $('#badgeTasks'); b1.hidden = undone === 0; b1.textContent = undone;
  const b2 = $('#badgeToday'); b2.hidden = todayUndone === 0; b2.textContent = todayUndone;
  b2.classList.toggle('warn', overdue > 0);
}

/* ---------- 概览 ---------- */
function lastNDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(todayStr(-i));
  return out;
}
function barChart(el, values, labels, todayIdx, unit) {
  const max = Math.max(1, ...values);
  el.innerHTML = `<div class="bar-chart">${values.map((v, i) => `
    <div class="bar-col ${v === 0 ? 'zero' : ''} ${i === todayIdx ? 'today' : ''}" title="${escapeHtml(labels[i])}：${v}${unit}">
      <span class="bv">${v || ''}</span>
      <div class="bar" style="height:${Math.max(3, Math.round(v / max * 78))}px"></div>
      <span class="bl">${escapeHtml(labels[i])}</span>
    </div>`).join('')}</div>`;
}
function renderOverview() {
  $('#greetWord').textContent = greetingWord() + '，';
  const nameEl = $('#nameInput');
  if (document.activeElement !== nameEl) nameEl.value = state.settings.name || '';
  const undone = state.tasks.filter((t) => t.status !== 'done').length;
  const overdue = state.tasks.filter((t) => t.status !== 'done' && t.due && diffDays(t.due, todayStr(0)) < 0).length;
  const doing = state.tasks.filter((t) => t.status === 'doing').length;
  const done7 = state.tasks.filter((t) => t.completedAt && dayOf(t.completedAt) >= todayStr(-6)).length;
  $('#greetSub').textContent = `今天是${fmtDateCN(todayStr(0))}。还有 ${undone} 项任务未完成${overdue ? `，其中 ${overdue} 项已逾期` : ''}；近 7 天完成了 ${done7} 项。`;
  if (ui.view === 'overview') $('#viewSub').textContent = fmtDateCN(todayStr(0));

  // 本周条
  const now = new Date();
  const mondayOff = (now.getDay() + 6) % 7;
  const monday = todayStr(-mondayOff);
  $('#weekStrip').innerHTML = Array.from({ length: 7 }, (_, i) => {
    const ds = shiftDateStr(monday, i); const d = dateFromStr(ds);
    const dueN = state.tasks.filter((t) => t.due === ds && t.status !== 'done').length;
    const isToday = ds === todayStr(0);
    return `<button type="button" class="week-day ${isToday ? 'is-today' : ''} ${dueN ? 'has-due' : ''}" data-week-date="${ds}" aria-label="${escapeHtml(fmtDateCN(ds))}">
      <span class="wd">周${WEEK_CN[d.getDay()]}</span><span class="wn">${isToday ? '今' : d.getDate()}</span>
      <span class="wmeta">${dueN ? dueN + ' 项到期' : ''}</span></button>`;
  }).join('');

  // 统计卡
  const todayUndone = state.dailyItems.filter((i) => i.date === todayStr(0) && !i.done).length
    + state.routines.filter((r) => !routineDone(todayStr(0), r.id)).length;
  $('#statsRow').innerHTML = `
    <button type="button" class="stat-card" data-goto="today"><div class="s-num s-accent">${todayUndone}</div><div class="s-lab">${icon('i-cal')}今日清单未完成</div></button>
    <button type="button" class="stat-card" data-goto="tasks"><div class="s-num">${doing}</div><div class="s-lab">${icon('i-kanban')}进行中的任务</div></button>
    <button type="button" class="stat-card" data-goto="tasks"><div class="s-num s-red">${overdue}</div><div class="s-lab">${icon('i-clock')}已逾期的任务</div></button>
    <button type="button" class="stat-card" data-goto="tasks"><div class="s-num s-green">${done7}</div><div class="s-lab">${icon('i-check')}近 7 天已完成</div></button>`;

  // 今日聚焦
  const focus = state.tasks.filter((t) => t.status !== 'done' && (t.due === todayStr(0) || (t.due && diffDays(t.due, todayStr(0)) < 0) || t.status === 'doing'))
    .sort((a, b) => {
      const rank = (t) => (t.due && diffDays(t.due, todayStr(0)) < 0 ? 0 : t.due === todayStr(0) ? 1 : 2);
      return rank(a) - rank(b) || PRIO_W[a.priority] - PRIO_W[b.priority] || String(a.due || '9999').localeCompare(String(b.due || '9999'));
    }).slice(0, 6);
  $('#focusList').innerHTML = focus.length ? focus.map((t) => `
    <div class="mini-item">
      <button type="button" class="check-round" data-task-toggle="${t.id}" aria-label="标记完成：${escapeHtml(t.title)}">${icon('i-check')}</button>
      <div class="mi-text"><button type="button" class="link-btn t" style="color:inherit;text-align:left;padding:0" data-open-task="${t.id}">${escapeHtml(t.title)}</button>
      <span class="s">${escapeHtml([t.project, STATUS_LABEL[t.status], t.due ? '截止 ' + fmtShort(t.due) : ''].filter(Boolean).join(' · '))}</span></div>
      ${dueBadge(t)}<span class="badge ${t.priority}">${PRIO_LABEL[t.priority]}</span>
    </div>`).join('')
    : `<div class="empty"><strong>今天没有紧急任务</strong>去任务板挑一件最重要的小事开始吧。</div>`;

  // 近7天完成
  const days = lastNDays(7);
  const vals = days.map((ds) => state.tasks.filter((t) => t.completedAt && dayOf(t.completedAt) === ds).length);
  barChart($('#weekChart'), vals, days.map((ds) => '周' + WEEK_CN[dateFromStr(ds).getDay()]), 6, ' 项');

  // 今日迷你清单
  renderDailyMini();

  // 最近笔记
  const recents = [...state.notes].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 3);
  $('#recentNotes').innerHTML = recents.length ? recents.map((n) => `
    <button type="button" class="note-mini" data-open-note="${n.id}">
      <span class="nt">${escapeHtml(n.title || '无标题笔记')}</span>
      <span class="ns">${escapeHtml(firstLine(n.content))} · ${fmtTime(n.updatedAt)}</span>
    </button>`).join('')
    : `<div class="empty"><strong>还没有笔记</strong>去笔记页写第一篇吧。</div>`;
}
function dayOf(iso) { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function firstLine(content) {
  const line = String(content || '').split('\n').map((s) => s.trim()).find(Boolean) || '（空）';
  return line.replace(/^#{1,6}\s*/, '').replace(/^[-*]\s+(\[[ xX]\]\s*)?/, '').slice(0, 60);
}
function sortedDaily(date) {
  return state.dailyItems.filter((i) => i.date === date)
    .sort((a, b) => String(a.time || '99:99').localeCompare(String(b.time || '99:99')) || String(a.createdAt).localeCompare(String(b.createdAt)));
}
function renderDailyMini() {
  const items = sortedDaily(todayStr(0));
  $('#todayMiniList').innerHTML = items.length ? items.map((i) => `
    <div class="mini-item ${i.done ? 'is-done' : ''}">
      <button type="button" class="check-round ${i.done ? 'done' : ''}" data-daily-toggle="${i.id}" aria-label="切换完成：${escapeHtml(i.text)}">${icon('i-check')}</button>
      <div class="mi-text"><span class="t">${escapeHtml(i.text)}</span>${i.time ? `<span class="s">${icon('i-clock')} ${escapeHtml(i.time)}</span>` : ''}</div>
      <button type="button" class="icon-btn mini-del" data-daily-del="${i.id}" aria-label="删除：${escapeHtml(i.text)}">${icon('i-x')}</button>
    </div>`).join('')
    : `<div class="empty"><strong>今日清单是空的</strong>用上面的输入框记下第一件小事。</div>`;
}

/* ---------- 任务板 ---------- */
function renderTasks() {
  // 项目筛选
  const projects = allProjects();
  const pf = $('#projectFilter');
  const prev = ui.projectFilter;
  pf.innerHTML = `<option value="all">全部项目</option>` + projects.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  pf.value = projects.includes(prev) ? prev : 'all';
  ui.projectFilter = pf.value;
  $('#projectChips').innerHTML = [`<button type="button" class="chip ${ui.projectFilter === 'all' ? 'on' : ''}" data-proj-chip="all">全部项目</button>`]
    .concat(projects.map((p) => `<button type="button" class="chip ${ui.projectFilter === p ? 'on' : ''}" data-proj-chip="${escapeHtml(p)}">${escapeHtml(p)}</button>`)).join('');
  $('#projectList').innerHTML = projects.map((p) => `<option value="${escapeHtml(p)}">`).join('');

  const list = filteredTasks();
  const isBoard = ui.taskView === 'board';
  $('#taskBoard').hidden = !isBoard;
  $('#taskListWrap').hidden = isBoard;
  $$('[data-taskview]').forEach((b) => b.classList.toggle('on', b.dataset.taskview === ui.taskView));

  if (isBoard) {
    $('#taskBoard').innerHTML = ['todo', 'doing', 'done'].map((st) => {
      const col = list.filter((t) => t.status === st);
      return `<div class="kcol" data-status="${st}">
        <div class="kcol-head"><h3>${STATUS_LABEL[st]}</h3><span class="count">${col.length}</span>
          <button type="button" class="icon-btn add-btn" data-task-add="${st}" aria-label="在${STATUS_LABEL[st]}新建任务">${icon('i-plus')}</button></div>
        <div class="kcol-cards">
          ${col.length ? col.map(taskCardHtml).join('') : `<div class="kcol-empty">暂无任务<br><span class="small">拖动卡片到这里，或点 + 新建</span></div>`}
        </div></div>`;
    }).join('');
  } else {
    $('#taskListWrap').innerHTML = list.length ? `
      <table class="task-table"><thead><tr><th>任务</th><th>项目</th><th>优先级</th><th>截止</th><th>子任务</th><th>状态</th></tr></thead>
      <tbody>${list.sort((a, b) => PRIO_W[a.priority] - PRIO_W[b.priority] || String(a.due || '9999').localeCompare(String(b.due || '9999'))).map((t) => {
        const sp = subtaskProgress(t);
        return `<tr data-open-task="${t.id}">
          <td><strong>${escapeHtml(t.title)}</strong>${t.desc ? `<div class="muted small">${escapeHtml(t.desc.slice(0, 50))}</div>` : ''}</td>
          <td>${t.project ? `<span class="badge proj">${escapeHtml(t.project)}</span>` : '<span class="muted">—</span>'}</td>
          <td><span class="badge ${t.priority}">${PRIO_LABEL[t.priority]}</span></td>
          <td>${t.due ? escapeHtml(fmtShort(t.due)) + ' ' + dueBadge(t) : '<span class="muted">无</span>'}</td>
          <td>${sp.total ? `${sp.done}/${sp.total}` : '<span class="muted">—</span>'}</td>
          <td><select data-task-status="${t.id}" aria-label="状态">
            ${['todo', 'doing', 'done'].map((s) => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}
          </select></td></tr>`;
      }).join('')}</tbody></table>`
      : `<div class="empty"><strong>没有符合条件的任务</strong>换个筛选条件，或新建一个任务。</div>`;
  }
}
function taskCardHtml(t) {
  const sp = subtaskProgress(t);
  return `<article class="task-card ${t.status === 'done' ? 'is-done' : ''}" draggable="true" data-task-card="${t.id}" tabindex="0" role="button" aria-label="打开任务：${escapeHtml(t.title)}">
    <div class="tc-top">
      <button type="button" class="check-round ${t.status === 'done' ? 'done' : ''}" data-task-toggle="${t.id}" aria-label="切换完成状态">${icon('i-check')}</button>
      <span class="tc-title">${escapeHtml(t.title)}</span>
    </div>
    ${t.desc ? `<p class="tc-desc">${escapeHtml(t.desc)}</p>` : ''}
    ${sp.total ? `<div class="tc-subprog"><div class="progress"><span style="width:${sp.pct}%"></span></div><span>${sp.done}/${sp.total} 子任务</span></div>` : ''}
    <div class="tc-badges">${taskBadges(t)}</div>
  </article>`;
}

/* ---------- 任务对话框 ---------- */
let editingTaskId = null;
let editingSubtasks = [];
function renderSubtasks() {
  $('#subtaskList').innerHTML = editingSubtasks.map((s, i) => `
    <div class="subtask-item ${s.done ? 'is-done' : ''}">
      <button type="button" class="check-round ${s.done ? 'done' : ''}" data-sub-toggle="${i}" aria-label="切换子任务">${icon('i-check')}</button>
      <span class="st-text">${escapeHtml(s.title)}</span>
      <button type="button" class="icon-btn" data-sub-del="${i}" aria-label="删除子任务">${icon('i-x')}</button>
    </div>`).join('');
}
function openTask(id, presetStatus) {
  editingTaskId = id || null;
  $('#taskFormError').hidden = true;
  const dlg = $('#taskDialog');
  if (id) {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    $('#taskDialogTitle').textContent = '编辑任务';
    $('#taskTitle').value = t.title; $('#taskDesc').value = t.desc || '';
    $('#taskStatus').value = t.status; $('#taskPriority').value = t.priority || 'med';
    $('#taskDue').value = t.due || ''; $('#taskProject').value = t.project || '';
    $('#taskTags').value = (t.tags || []).join(', ');
    editingSubtasks = (t.subtasks || []).map((s) => ({ ...s }));
    $('#taskDeleteBtn').hidden = false;
  } else {
    $('#taskDialogTitle').textContent = '新建任务';
    $('#taskTitle').value = ''; $('#taskDesc').value = '';
    $('#taskStatus').value = presetStatus || 'todo'; $('#taskPriority').value = 'med';
    $('#taskDue').value = ui.view === 'today' ? ui.todayDate : '';
    $('#taskProject').value = ''; $('#taskTags').value = '';
    editingSubtasks = [];
    $('#taskDeleteBtn').hidden = true;
  }
  $('#subtaskInput').value = '';
  renderSubtasks();
  if (!dlg.open) dlg.showModal();
  const titleEl = $('#taskTitle'); titleEl.focus(); titleEl.select();
}
function closeTaskDialog() { const d = $('#taskDialog'); if (d.open) d.close(); }

/* ---------- 今日 ---------- */
function renderToday() {
  const date = ui.todayDate;
  const rel = date === todayStr(0) ? '今天' : date === todayStr(-1) ? '昨天' : date === todayStr(1) ? '明天' : fmtDateCN(date);
  $('#dayTitle').textContent = rel;
  $('#daySub').textContent = fmtDateCN(date);
  $('#dayPicker').value = date;

  const items = sortedDaily(date);
  const total = items.length + state.routines.length;
  const doneN = items.filter((i) => i.done).length + state.routines.filter((r) => routineDone(date, r.id)).length;
  $('#dayProgressText').textContent = total ? `${doneN}/${total} 已完成` : '';
  $('#dayProgressBar').style.width = total ? Math.round(doneN / total * 100) + '%' : '0%';

  $('#dailyList').innerHTML = items.length ? items.map((i) => `
    <div class="mini-item ${i.done ? 'is-done' : ''}">
      <button type="button" class="check-round ${i.done ? 'done' : ''}" data-daily-toggle="${i.id}" aria-label="切换完成">${icon('i-check')}</button>
      <div class="mi-text"><span class="t">${escapeHtml(i.text)}</span></div>
      ${i.time ? `<span class="badge tag">${icon('i-clock')} ${escapeHtml(i.time)}</span>` : ''}
      <button type="button" class="icon-btn mini-del" data-daily-del="${i.id}" aria-label="删除待办">${icon('i-x')}</button>
    </div>`).join('')
    : `<div class="empty"><strong>这一天还没有待办</strong>在上方输入框添加一项小事。</div>`;

  $('#routineList').innerHTML = state.routines.length ? state.routines.map((r) => {
    const done = routineDone(date, r.id);
    const streak = routineStreak(r.id, date);
    return `<div class="mini-item ${done ? 'is-done' : ''}">
      <button type="button" class="check-round ${done ? 'done' : ''}" data-routine-toggle="${r.id}" aria-label="切换例行完成">${icon('i-check')}</button>
      <div class="mi-text"><span class="t">${escapeHtml(r.text)}</span>${r.time ? `<span class="s">${escapeHtml(r.time)}</span>` : ''}</div>
      ${streak >= 2 ? `<span class="streak">连续 ${streak} 天</span>` : ''}
      <button type="button" class="icon-btn mini-del" data-routine-del="${r.id}" aria-label="删除例行事项">${icon('i-x')}</button>
    </div>`;
  }).join('') : `<p class="muted small">暂无每日例行。在下方添加每天都会重复的事，如晨间阅读。</p>`;

  const dueTasks = state.tasks.filter((t) => t.due === date || (date === todayStr(0) && t.status !== 'done' && t.due && diffDays(t.due, date) < 0))
    .sort((a, b) => PRIO_W[a.priority] - PRIO_W[b.priority]);
  $('#todayTasks').innerHTML = dueTasks.length ? dueTasks.map((t) => `
    <div class="mini-item ${t.status === 'done' ? 'is-done' : ''}">
      <button type="button" class="check-round ${t.status === 'done' ? 'done' : ''}" data-task-toggle="${t.id}" aria-label="切换任务完成">${icon('i-check')}</button>
      <div class="mi-text"><button type="button" class="link-btn t" style="color:inherit;text-align:left;padding:0" data-open-task="${t.id}">${escapeHtml(t.title)}</button>
      <span class="s">${escapeHtml(STATUS_LABEL[t.status])}${t.project ? ' · ' + escapeHtml(t.project) : ''}</span></div>
      ${dueBadge(t)}<span class="badge ${t.priority}">${PRIO_LABEL[t.priority]}</span>
    </div>`).join('')
    : `<div class="empty"><strong>这一天没有到期任务</strong>可以安心处理今日清单。</div>`;

  const dn = $('#dayNote');
  if (document.activeElement !== dn) dn.value = state.dayNotes[date] || '';
}

/* ---------- 笔记 ---------- */
function sortedNotes() {
  return [...state.notes].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
function filteredNotes() {
  const q = ui.noteSearch.trim().toLowerCase();
  return sortedNotes().filter((n) => {
    if (ui.noteTag !== 'all' && !(n.tags || []).includes(ui.noteTag)) return false;
    if (q && !`${n.title} ${n.content} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q)) return false;
    return true;
  });
}
function renderNotesList() {
  const tags = Array.from(new Set(state.notes.flatMap((n) => n.tags || []))).sort();
  if (ui.noteTag !== 'all' && !tags.includes(ui.noteTag)) ui.noteTag = 'all';
  $('#noteTagChips').innerHTML = [`<button type="button" class="chip ${ui.noteTag === 'all' ? 'on' : ''}" data-note-chip="all">全部</button>`]
    .concat(tags.map((t) => `<button type="button" class="chip ${ui.noteTag === t ? 'on' : ''}" data-note-chip="${escapeHtml(t)}">${escapeHtml(t)}</button>`)).join('');
  const list = filteredNotes();
  $('#notesList').innerHTML = list.length ? list.map((n) => `
    <button type="button" class="note-list-item ${n.id === ui.selectedNoteId ? 'on' : ''}" data-note-item="${n.id}">
      <span class="nl-t">${n.pinned ? icon('i-pin') : ''}${escapeHtml(n.title || '无标题笔记')}</span>
      <span class="nl-s">${escapeHtml(firstLine(n.content))}</span>
      <span class="nl-tags">${(n.tags || []).slice(0, 3).map((t) => `<span class="badge tag">${escapeHtml(t)}</span>`).join('')}<span class="muted" style="font-size:11px">${fmtTime(n.updatedAt)}</span></span>
    </button>`).join('')
    : `<div class="empty"><strong>没有符合的笔记</strong>换个关键词，或新建一篇。</div>`;
}
function currentNote() { return state.notes.find((n) => n.id === ui.selectedNoteId) || null; }
function updateNoteMeta() {
  const n = currentNote(); if (!n) return;
  $('#noteMeta').textContent = '更新于 ' + fmtTime(n.updatedAt);
  const chars = (n.content || '').trim().length;
  $('#noteWordCount').textContent = chars ? `${chars} 字` : '';
  $('#pinNoteBtn').classList.toggle('on', !!n.pinned);
  if (ui.notePreview) $('#notePreview').innerHTML = renderMarkdown(n.content || '') || '<p class="muted">（暂无内容）</p>';
}
function setNoteMode(preview) {
  ui.notePreview = preview;
  $('#noteContent').hidden = preview;
  $('#notePreview').hidden = !preview;
  $('#noteEditSeg').classList.toggle('on', !preview);
  $('#notePreviewSeg').classList.toggle('on', preview);
  if (preview) updateNoteMeta();
}
function loadNoteEditor() {
  const n = currentNote();
  $('#noteEmpty').hidden = !!n;
  $('#noteEditorBody').hidden = !n;
  if (!n) return;
  $('#noteTitle').value = n.title || '';
  $('#noteTags').value = (n.tags || []).join(', ');
  $('#noteContent').value = n.content || '';
  setNoteMode(false);
  updateNoteMeta();
}
function selectNote(id, focusEditor) {
  ui.selectedNoteId = id;
  renderNotesList();
  loadNoteEditor();
  if (focusEditor && currentNote()) $('#noteTitle').focus();
}
function createNote() {
  const n = { id: uid('note'), title: '', content: '', tags: [], pinned: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  state.notes.unshift(n);
  save();
  showView('notes');
  selectNote(n.id, true);
  renderNavBadges();
}
const saveNoteDebounced = debounce(() => { save(); }, 400);
function onNoteEdited() {
  const n = currentNote(); if (!n) return;
  n.title = $('#noteTitle').value;
  n.tags = parseTags($('#noteTags').value);
  n.content = $('#noteContent').value;
  n.updatedAt = new Date().toISOString();
  updateNoteMeta();
  renderNotesList();
  saveNoteDebounced();
}

/* ---------- 专注计时 ---------- */
const TIMER_KEY = 'wb-timer-v1';
const timer = { minutes: 25, remaining: 25 * 60, running: false, endAt: null, int: null, taskId: '' };
const RING_C = 2 * Math.PI * 88;
function timerPersist() {
  try { localStorage.setItem(TIMER_KEY, JSON.stringify({ minutes: timer.minutes, remaining: timer.remaining, endAt: timer.endAt, taskId: timer.taskId })); } catch {}
}
function timerClearStore() { try { localStorage.removeItem(TIMER_KEY); } catch {} }
function updateTimerUI() {
  const s = Math.max(0, timer.remaining);
  const txt = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  $('#timerTime').textContent = txt;
  const total = Math.max(1, timer.minutes * 60);
  const frac = Math.min(1, Math.max(0, (total - s) / total));
  $('#ringProg').style.strokeDasharray = RING_C;
  $('#ringProg').style.strokeDashoffset = RING_C * (1 - frac);
  $('#timerState').textContent = timer.running ? '专注中…一次只做一件事'
    : s === 0 ? '完成啦，休息一下'
    : s < total ? '已暂停' : '准备好了就开始';
  $('#timerToggle').innerHTML = timer.running
    ? `${icon('i-pause')}<span>暂停</span>` : `${icon('i-play')}<span>${s > 0 && s < total ? '继续' : '开始专注'}</span>`;
  document.title = timer.running ? `${txt} · 专注中 - 工作台` : '工作台 · 个人工作区';
  $$('#presetRow .preset[data-min]').forEach((b) => b.classList.toggle('on', Number(b.dataset.min) === timer.minutes));
}
function stopTimerInt() { if (timer.int) { clearInterval(timer.int); timer.int = null; } }
function finishTimer(record) {
  stopTimerInt();
  timer.running = false; timer.endAt = null; timer.remaining = 0;
  timerClearStore();
  if (record && timer.minutes > 0) {
    const task = state.tasks.find((t) => t.id === timer.taskId);
    state.focusSessions.push({ id: uid('sess'), minutes: timer.minutes, taskTitle: task ? task.title : '', date: todayStr(0), endedAt: new Date().toISOString() });
    save();
    renderFocus();
    beep();
    toast(`专注完成 ${timer.minutes} 分钟，已记录`);
  }
  updateTimerUI();
}
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [660, 880, 990].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.22);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.22 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.22); o.stop(ctx.currentTime + i * 0.22 + 0.4);
    });
  } catch {}
}
function toggleTimer() {
  if (timer.running) {
    timer.remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
    stopTimerInt(); timer.running = false; timer.endAt = null;
    timerPersist(); updateTimerUI();
    return;
  }
  if (timer.remaining <= 0) timer.remaining = timer.minutes * 60;
  timer.endAt = Date.now() + timer.remaining * 1000;
  timer.running = true;
  timerPersist(); updateTimerUI();
  timer.int = setInterval(() => {
    timer.remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
    if (timer.remaining <= 0) finishTimer(true);
    else { updateTimerUI(); timerPersist(); }
  }, 250);
}
function resetTimer() {
  stopTimerInt(); timer.running = false; timer.endAt = null;
  timer.remaining = timer.minutes * 60;
  timerClearStore(); updateTimerUI();
}
function setTimerMinutes(m) {
  if (timer.running) return;
  m = Math.min(480, Math.max(1, Math.round(m) || 25));
  timer.minutes = m; timer.remaining = m * 60;
  $('#customMin').value = m;
  timerPersist(); updateTimerUI();
}
function restoreTimer() {
  try {
    const raw = localStorage.getItem(TIMER_KEY); if (!raw) return;
    const s = JSON.parse(raw);
    if (s.minutes) timer.minutes = s.minutes;
    if (s.taskId) timer.taskId = s.taskId;
    if (s.endAt) {
      const left = Math.ceil((s.endAt - Date.now()) / 1000);
      if (left > 0) {
        timer.remaining = left; timer.endAt = s.endAt; timer.running = true;
        timer.int = setInterval(() => {
          timer.remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
          if (timer.remaining <= 0) finishTimer(true); else updateTimerUI();
        }, 250);
      } else {
        timer.remaining = 0;
        // 离开期间已完成：补记一次（调用时 state 已就绪）
        setTimeout(() => finishTimer(true), 600);
      }
    } else if (typeof s.remaining === 'number') {
      timer.remaining = s.remaining;
    } else timer.remaining = timer.minutes * 60;
  } catch {}
  $('#customMin').value = timer.minutes;
}
function renderFocus() {
  // 关联任务下拉
  const sel = $('#timerTask');
  const cur = timer.taskId;
  const open = state.tasks.filter((t) => t.status !== 'done');
  sel.innerHTML = `<option value="">不关联任务（自由专注）</option>` + open.map((t) => `<option value="${t.id}">${escapeHtml(t.title)}</option>`).join('');
  sel.value = open.some((t) => t.id === cur) ? cur : '';
  timer.taskId = sel.value;

  const todayMin = state.focusSessions.filter((s) => s.date === todayStr(0)).reduce((a, s) => a + (s.minutes || 0), 0);
  const todayCnt = state.focusSessions.filter((s) => s.date === todayStr(0)).length;
  const weekMin = state.focusSessions.filter((s) => s.date >= todayStr(-6)).reduce((a, s) => a + (s.minutes || 0), 0);
  $('#focusStats').innerHTML = `
    <div class="stat-card"><div class="s-num s-accent">${todayMin}</div><div class="s-lab">今日专注（分钟）</div></div>
    <div class="stat-card"><div class="s-num">${todayCnt}</div><div class="s-lab">今日完成轮次</div></div>
    <div class="stat-card"><div class="s-num s-green">${weekMin}</div><div class="s-lab">近 7 天总分钟</div></div>`;

  const days = lastNDays(7);
  const vals = days.map((ds) => state.focusSessions.filter((s) => s.date === ds).reduce((a, s) => a + (s.minutes || 0), 0));
  barChart($('#focusChart'), vals, days.map((ds) => '周' + WEEK_CN[dateFromStr(ds).getDay()]), 6, ' 分钟');

  const recents = [...state.focusSessions].sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt))).slice(0, 8);
  $('#focusSessions').innerHTML = recents.length ? recents.map((s) => `
    <div class="session-item"><span class="si-min">${s.minutes} 分钟</span><span style="flex:1">${escapeHtml(s.taskTitle || '自由专注')}</span><span class="muted small">${fmtTime(s.endedAt)}</span></div>`).join('')
    : `<div class="empty"><strong>还没有专注记录</strong>完成第一轮番茄钟后会出现在这里。</div>`;
}

/* ---------- 确认对话框 ---------- */
let confirmResolve = null;
function askConfirm(title, msg, okLabel) {
  return new Promise((resolve) => {
    confirmResolve = resolve;
    $('#confirmTitle').textContent = title;
    $('#confirmMsg').textContent = msg;
    $('#confirmOk').textContent = okLabel || '确认删除';
    const d = $('#confirmDialog');
    d.returnValue = '';
    if (!d.open) d.showModal();
    $('#confirmCancel').focus();
  });
}
function bindConfirm() {
  const d = $('#confirmDialog');
  $('#confirmOk').addEventListener('click', () => d.close('ok'));
  $('#confirmCancel').addEventListener('click', () => d.close('cancel'));
  d.addEventListener('close', () => {
    const v = d.returnValue; d.returnValue = '';
    if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(v === 'ok'); }
  });
}

/* ---------- 搜索面板（⌘K） ---------- */
function paletteItems(qRaw) {
  const q = qRaw.trim().toLowerCase();
  const items = [];
  if (!q) {
    return [
      { type: '快捷操作', title: '新建任务', run: () => openTask() },
      { type: '快捷操作', title: '新建笔记', run: () => { showView('notes'); createNote(); } },
      { type: '快捷操作', title: '查看今日清单', run: () => showView('today') },
      { type: '快捷操作', title: '去专注计时', run: () => showView('focus') },
    ];
  }
  state.tasks.forEach((t) => {
    if (`${t.title} ${t.desc || ''} ${(t.tags || []).join(' ')} ${t.project || ''}`.toLowerCase().includes(q))
      items.push({ type: '任务', title: t.title, sub: [t.project, STATUS_LABEL[t.status]].filter(Boolean).join(' · '), run: () => { showView('tasks'); openTask(t.id); } });
  });
  state.notes.forEach((n) => {
    if (`${n.title} ${n.content} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q))
      items.push({ type: '笔记', title: n.title || '无标题笔记', sub: fmtTime(n.updatedAt), run: () => { showView('notes'); selectNote(n.id, false); } });
  });
  state.dailyItems.forEach((i) => {
    if (i.text.toLowerCase().includes(q))
      items.push({ type: '待办', title: i.text, sub: fmtShort(i.date), run: () => { ui.todayDate = i.date; renderToday(); showView('today'); } });
  });
  return items.slice(0, 12);
}
let paletteCache = [];
function renderPalette() {
  const q = $('#paletteInput').value;
  paletteCache = paletteItems(q);
  $('#paletteResults').innerHTML = paletteCache.length ? paletteCache.map((it, idx) => `
    <button type="button" class="palette-item ${idx === 0 ? 'sel' : ''}" data-pal="${idx}">
      <span class="badge proj">${escapeHtml(it.type)}</span>
      <span class="pt">${escapeHtml(it.title)}</span>
      ${it.sub ? `<span class="muted small">${escapeHtml(it.sub)}</span>` : ''}
    </button>`).join('')
    : `<div class="empty" style="margin:8px"><strong>没有找到结果</strong>换个关键词试试。</div>`;
}
function openPalette() {
  const d = $('#paletteDialog');
  $('#paletteInput').value = '';
  renderPalette();
  if (!d.open) d.showModal();
  $('#paletteInput').focus();
}

/* ---------- 事件绑定 ---------- */
function toggleTaskDone(id) {
  const t = state.tasks.find((x) => x.id === id); if (!t) return;
  setTaskStatus(t, t.status === 'done' ? 'todo' : 'done');
  save(); renderAll();
  toast(t.status === 'done' ? '已完成，做得好' : '已移回待处理');
}
function deleteDaily(id) {
  state.dailyItems = state.dailyItems.filter((i) => i.id !== id);
  save(); renderAll();
}
function renderAll() {
  if (!state) return;
  renderNavBadges();
  renderOverview();
  renderTasks();
  renderToday();
  renderNotesList();
  renderFocus();
  if (ui.view === 'tasks' || ui.view === 'today' || ui.view === 'overview') {
    const [t, s] = VIEW_META[ui.view](); $('#viewTitle').textContent = t; $('#viewSub').textContent = s;
  }
}

function bindEvents() {
  // 导航
  $('#mainNav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]'); if (b) showView(b.dataset.view);
  });
  document.addEventListener('click', (e) => {
    const tog = e.target.closest('[data-task-toggle]');
    if (tog) { toggleTaskDone(tog.dataset.taskToggle); return; }
    const g = e.target.closest('[data-goto]'); if (g) { showView(g.dataset.goto); return; }
    const wk = e.target.closest('[data-week-date]');
    if (wk) { ui.todayDate = wk.dataset.weekDate; renderToday(); showView('today'); return; }
    const ot = e.target.closest('[data-open-task]');
    if (ot && !e.target.closest('[data-task-toggle]') && !e.target.closest('select')) { openTask(ot.dataset.openTask); return; }
    const on = e.target.closest('[data-open-note]');
    if (on) { showView('notes'); selectNote(on.dataset.openNote, false); return; }
  });

  // 顶部新建
  $('#quickNewBtn').addEventListener('click', () => {
    if (ui.view === 'notes') createNote();
    else if (ui.view === 'today') { showView('today'); $('#dailyAddInput').focus(); }
    else if (ui.view === 'focus') toggleTimer();
    else openTask();
  });

  // 主题
  $('#themeSelect').addEventListener('change', (e) => applyTheme(e.target.value, true));

  // 导出 / 导入 / 清空
  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const now = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `工作台备份-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
    a.click(); URL.revokeObjectURL(a.href);
    toast('备份已下载');
  });
  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.tasks) && !Array.isArray(parsed.notes)))
        throw new Error('格式不正确');
      if (!(await askConfirm('导入备份？', '这将用所选文件的内容替换当前全部数据（任务、笔记、待办都会替换），且无法自动恢复。确定继续吗？', '替换并导入'))) return;
      state = normalizeState(parsed);
      applyTheme(state.settings.theme, false);
      ui.selectedNoteId = state.notes[0] ? sortedNotes()[0].id : null;
      ui.projectFilter = 'all'; ui.noteTag = 'all'; ui.todayDate = todayStr(0);
      save(); loadNoteEditor(); renderAll();
      toast('导入成功');
    } catch (err) { toast('导入失败：' + err.message); }
  });
  $('#resetBtn').addEventListener('click', async () => {
    if (!(await askConfirm('清空全部数据？', '任务、笔记、待办和专注记录都将被删除，此操作不可恢复。建议先导出一份备份。', '继续清空'))) return;
    if (!(await askConfirm('再次确认', '真的要清空全部数据吗？清空后工作台将是空的。', '确定清空'))) return;
    state = emptyState();
    ui.selectedNoteId = null; ui.projectFilter = 'all'; ui.noteTag = 'all';
    save(); loadNoteEditor(); renderAll();
    toast('已清空，工作台重新开始');
  });

  // 名字
  const saveName = debounce(() => save(), 400);
  $('#nameInput').addEventListener('input', (e) => { if (state) { state.settings.name = e.target.value.trim().slice(0, 20); saveName(); } });

  // 概览快速记录
  $('#quickAddForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#quickAddInput').value.trim(); if (!v) return;
    state.dailyItems.push({ id: uid('day'), date: todayStr(0), text: v, time: '', done: false, createdAt: new Date().toISOString() });
    $('#quickAddInput').value = '';
    save(); renderAll();
  });

  // 任务筛选
  $('#taskSearch').addEventListener('input', debounce((e) => { ui.taskSearch = e.target.value; renderTasks(); }, 150));
  $('#projectFilter').addEventListener('change', (e) => { ui.projectFilter = e.target.value; renderTasks(); });
  $('#priorityFilter').addEventListener('change', (e) => { ui.priorityFilter = e.target.value; renderTasks(); });
  $('#hideDone').addEventListener('change', (e) => { ui.hideDone = e.target.checked; renderTasks(); });
  $$('[data-taskview]').forEach((b) => b.addEventListener('click', () => { ui.taskView = b.dataset.taskview; renderTasks(); }));
  $('#projectChips').addEventListener('click', (e) => {
    const c = e.target.closest('[data-proj-chip]'); if (!c) return;
    ui.projectFilter = c.dataset.projChip; renderTasks();
  });

  // 任务板：点击 / 勾选 / 拖拽 / 列表状态
  const board = $('#taskBoard');
  board.addEventListener('click', (e) => {
    const tog = e.target.closest('[data-task-toggle]');
    if (tog) { e.stopPropagation(); toggleTaskDone(tog.dataset.taskToggle); return; }
    const add = e.target.closest('[data-task-add]');
    if (add) { openTask(null, add.dataset.taskAdd); return; }
    const card = e.target.closest('[data-task-card]');
    if (card) openTask(card.dataset.taskCard);
  });
  board.addEventListener('keydown', (e) => {
    if (e.target.closest('button')) return;
    const card = e.target.closest('[data-task-card]');
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTask(card.dataset.taskCard); }
  });
  let dragId = null;
  board.addEventListener('dragstart', (e) => {
    const card = e.target.closest('[data-task-card]'); if (!card) return;
    dragId = card.dataset.taskCard;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch {}
  });
  board.addEventListener('dragend', (e) => {
    const card = e.target.closest('[data-task-card]'); if (card) card.classList.remove('dragging');
    $$('.kcol.drag-over').forEach((c) => c.classList.remove('drag-over'));
  });
  board.addEventListener('dragover', (e) => {
    const col = e.target.closest('.kcol'); if (!col || !dragId) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    $$('.kcol.drag-over').forEach((c) => { if (c !== col) c.classList.remove('drag-over'); });
    col.classList.add('drag-over');
  });
  board.addEventListener('dragleave', (e) => {
    const col = e.target.closest('.kcol');
    if (col && !col.contains(e.relatedTarget)) col.classList.remove('drag-over');
  });
  board.addEventListener('drop', (e) => {
    const col = e.target.closest('.kcol'); if (!col || !dragId) return;
    e.preventDefault();
    const t = state.tasks.find((x) => x.id === dragId);
    const target = col.dataset.status;
    $$('.kcol.drag-over').forEach((c) => c.classList.remove('drag-over'));
    if (t && t.status !== target) { setTaskStatus(t, target); save(); renderAll(); toast(`已移到「${STATUS_LABEL[target]}」`); }
    dragId = null;
  });
  $('#taskListWrap').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-task-status]'); if (!sel) return;
    const t = state.tasks.find((x) => x.id === sel.dataset.taskStatus); if (!t) return;
    setTaskStatus(t, sel.value); save(); renderAll(); toast(`已移到「${STATUS_LABEL[sel.value]}」`);
  });

  // 任务对话框
  $('#taskCloseBtn').addEventListener('click', () => closeTaskDialog());
  $('#taskCancelBtn').addEventListener('click', () => closeTaskDialog());
  $('#subtaskList').addEventListener('click', (e) => {
    const tog = e.target.closest('[data-sub-toggle]');
    if (tog) { const s = editingSubtasks[Number(tog.dataset.subToggle)]; if (s) s.done = !s.done; renderSubtasks(); return; }
    const del = e.target.closest('[data-sub-del]');
    if (del) { editingSubtasks.splice(Number(del.dataset.subDel), 1); renderSubtasks(); }
  });
  const addSubtask = () => {
    const v = $('#subtaskInput').value.trim(); if (!v) return;
    editingSubtasks.push({ id: uid('sub'), title: v, done: false });
    $('#subtaskInput').value = '';
    renderSubtasks(); $('#subtaskInput').focus();
  };
  $('#subtaskAddBtn').addEventListener('click', addSubtask);
  $('#subtaskInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addSubtask(); }
  });
  $('#taskDeleteBtn').addEventListener('click', async () => {
    const t = state.tasks.find((x) => x.id === editingTaskId); if (!t) return;
    if (!(await askConfirm('删除任务？', `将永久删除「${t.title}」，此操作不可恢复。`, '确认删除'))) return;
    state.tasks = state.tasks.filter((x) => x.id !== t.id);
    if (timer.taskId === t.id) timer.taskId = '';
    closeTaskDialog(); save(); renderAll(); toast('任务已删除');
  });
  $('#taskForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = $('#taskTitle').value.trim();
    if (!title) {
      const err = $('#taskFormError'); err.textContent = '请填写任务标题。'; err.hidden = false;
      $('#taskTitle').focus(); return;
    }
    const status = $('#taskStatus').value;
    const fields = {
      title, desc: $('#taskDesc').value.trim(), status,
      priority: $('#taskPriority').value, due: $('#taskDue').value,
      project: $('#taskProject').value.trim(), tags: parseTags($('#taskTags').value),
      subtasks: editingSubtasks.map((s) => ({ ...s })),
    };
    if (editingTaskId) {
      const t = state.tasks.find((x) => x.id === editingTaskId);
      if (t) { Object.assign(t, fields); setTaskStatus(t, status); }
      toast('任务已保存');
    } else {
      const t = { id: uid('task'), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), completedAt: null, ...fields };
      if (status === 'done') t.completedAt = new Date().toISOString();
      state.tasks.push(t);
      toast('任务已创建');
    }
    closeTaskDialog(); save(); renderAll();
  });

  // 今日视图
  $('#dayPrev').addEventListener('click', () => { ui.todayDate = shiftDateStr(ui.todayDate, -1); renderToday(); });
  $('#dayNext').addEventListener('click', () => { ui.todayDate = shiftDateStr(ui.todayDate, 1); renderToday(); });
  $('#dayTodayBtn').addEventListener('click', () => { ui.todayDate = todayStr(0); renderToday(); });
  $('#dayPicker').addEventListener('change', (e) => { if (e.target.value) { ui.todayDate = e.target.value; renderToday(); } });
  $('#dailyAddForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#dailyAddInput').value.trim(); if (!v) return;
    state.dailyItems.push({ id: uid('day'), date: ui.todayDate, text: v, time: $('#dailyAddTime').value, done: false, createdAt: new Date().toISOString() });
    $('#dailyAddInput').value = ''; $('#dailyAddTime').value = '';
    save(); renderAll();
    $('#dailyAddInput').focus();
  });
  $('#routineAddForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#routineAddInput').value.trim(); if (!v) return;
    state.routines.push({ id: uid('r'), text: v, time: $('#routineAddTime').value });
    $('#routineAddInput').value = ''; $('#routineAddTime').value = '';
    save(); renderAll(); toast('例行事项已添加，每天都会出现');
  });
  const saveDayNote = debounce(() => save(), 400);
  $('#dayNote').addEventListener('input', (e) => {
    state.dayNotes[ui.todayDate] = e.target.value;
    saveDayNote();
  });
  // 今日/概览 共用列表的勾选与删除（事件委托到 document，data 属性区分）
  document.addEventListener('click', (e) => {
    const dt = e.target.closest('[data-daily-toggle]');
    if (dt) { const i = state.dailyItems.find((x) => x.id === dt.dataset.dailyToggle); if (i) { i.done = !i.done; save(); renderAll(); } return; }
    const dd = e.target.closest('[data-daily-del]');
    if (dd) { deleteDaily(dd.dataset.dailyDel); return; }
    const rt = e.target.closest('[data-routine-toggle]');
    if (rt) {
      const rid = rt.dataset.routineToggle;
      state.routineChecks[ui.todayDate] = state.routineChecks[ui.todayDate] || {};
      const cur = !!state.routineChecks[ui.todayDate][rid];
      if (cur) delete state.routineChecks[ui.todayDate][rid]; else state.routineChecks[ui.todayDate][rid] = true;
      save(); renderAll(); return;
    }
    const rd = e.target.closest('[data-routine-del]');
    if (rd) {
      const r = state.routines.find((x) => x.id === rd.dataset.routineDel);
      if (r) {
        state.routines = state.routines.filter((x) => x.id !== r.id);
        Object.values(state.routineChecks).forEach((m) => { if (m) delete m[r.id]; });
        save(); renderAll(); toast('例行事项已删除');
      }
    }
  });

  // 笔记
  $('#noteSearch').addEventListener('input', debounce((e) => { ui.noteSearch = e.target.value; renderNotesList(); }, 150));
  $('#noteTagChips').addEventListener('click', (e) => {
    const c = e.target.closest('[data-note-chip]'); if (!c) return;
    ui.noteTag = c.dataset.noteChip; renderNotesList();
  });
  $('#notesList').addEventListener('click', (e) => {
    const item = e.target.closest('[data-note-item]'); if (!item) return;
    selectNote(item.dataset.noteItem, false);
  });
  $('#emptyNewNote').addEventListener('click', createNote);
  ['noteTitle', 'noteTags', 'noteContent'].forEach((id) => {
    $('#' + id).addEventListener('input', onNoteEdited);
  });
  $('#pinNoteBtn').addEventListener('click', () => {
    const n = currentNote(); if (!n) return;
    n.pinned = !n.pinned; n.updatedAt = new Date().toISOString();
    save(); renderNotesList(); updateNoteMeta();
    toast(n.pinned ? '已置顶' : '已取消置顶');
  });
  $('#dupNoteBtn').addEventListener('click', () => {
    const n = currentNote(); if (!n) return;
    const copy = { ...n, id: uid('note'), title: (n.title || '无标题笔记') + '（副本）', pinned: false, tags: [...(n.tags || [])], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    state.notes.unshift(copy); save(); selectNote(copy.id, false); toast('已复制一份');
  });
  $('#deleteNoteBtn').addEventListener('click', async () => {
    const n = currentNote(); if (!n) return;
    if (!(await askConfirm('删除笔记？', `将永久删除「${n.title || '无标题笔记'}」，此操作不可恢复。`, '确认删除'))) return;
    state.notes = state.notes.filter((x) => x.id !== n.id);
    ui.selectedNoteId = null;
    save(); renderNotesList();
    const first = filteredNotes()[0];
    if (first) selectNote(first.id, false); else loadNoteEditor();
    toast('笔记已删除');
  });
  $('#noteEditSeg').addEventListener('click', () => setNoteMode(false));
  $('#notePreviewSeg').addEventListener('click', () => setNoteMode(true));

  // 专注
  $('#presetRow').addEventListener('click', (e) => {
    const b = e.target.closest('[data-min]'); if (b) setTimerMinutes(Number(b.dataset.min));
  });
  $('#customMin').addEventListener('change', (e) => setTimerMinutes(Number(e.target.value)));
  $('#timerTask').addEventListener('change', (e) => { timer.taskId = e.target.value; timerPersist(); });
  $('#timerToggle').addEventListener('click', toggleTimer);
  $('#timerReset').addEventListener('click', resetTimer);

  // 搜索面板
  $('#openPalette').addEventListener('click', openPalette);
  $('#paletteInput').addEventListener('input', renderPalette);
  $('#paletteInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const first = paletteCache[0];
      if (first) { const d = $('#paletteDialog'); if (d.open) d.close(); first.run(); }
    }
  });
  $('#paletteResults').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pal]'); if (!b) return;
    const it = paletteCache[Number(b.dataset.pal)];
    const d = $('#paletteDialog'); if (d.open) d.close();
    if (it) it.run();
  });

  // 快捷键
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault(); openPalette();
    }
  });
}

/* ---------- 初始化 ---------- */
async function init() {
  bindConfirm();
  try {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    state = normalizeState(await res.json());
  } catch (e) {
    state = normalizeState(null);
    setTimeout(() => toast('无法连接本地服务读取数据，请用 npm start 启动后再刷新页面'), 300);
  }
  applyTheme(state.settings.theme || 'auto', false);
  bindEvents();
  // 预选第一篇笔记（置顶优先）
  if (state.notes.length && !ui.selectedNoteId) ui.selectedNoteId = sortedNotes()[0].id;
  loadNoteEditor();
  restoreTimer();
  renderAll();
  updateTimerUI();
  showView('overview');
}
init();
