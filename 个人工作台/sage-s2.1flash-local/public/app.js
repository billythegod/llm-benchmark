'use strict';

/* =====================================================================
 * 案头 · 个人工作台 — 前端核心
 * 状态管理、路由、全局搜索（Ctrl+K）、弹窗、Toast、快捷键、主题
 * ===================================================================== */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const state = {
  lists: [],
  tasks: [],
  notes: [],
  engine: 'json',
  dataDir: '',
  route: { name: 'today', listId: null, noteId: null },
  ui: {
    filters: lsGet('filters', { status: 'active', sort: 'manual', tag: null }),
    noteSearch: '',
    trashTab: 'task',
    doneCollapsed: false,
    palette: null,
  },
};

(function normalizeFilters() {
  const d = { status: 'active', sort: 'manual', tag: null };
  state.ui.filters = Object.assign(d, lsGet('filters', {}));
  if (!['active', 'completed', 'all'].includes(state.ui.filters.status)) state.ui.filters.status = 'active';
  if (!['manual', 'due', 'priority', 'created'].includes(state.ui.filters.sort)) state.ui.filters.sort = 'manual';
  if (typeof state.ui.filters.tag !== 'string') state.ui.filters.tag = null;
})();

/* ---------------- 通用工具 ---------------- */

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const trunc = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; };
const snippet = (s, n = 60) => String(s || '').replace(/[#>*`~[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

function lsGet(key, fallback) {
  try {
    const v = localStorage.getItem('antou.' + key);
    return v === null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
function lsSet(key, value) {
  try { localStorage.setItem('antou.' + key, JSON.stringify(value)); } catch { /* 忽略 */ }
}

async function api(method, path, body) {
  const opts = { method };
  if (body !== undefined) {
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON 响应 */ }
  if (!res.ok) throw new Error((data && data.error) || `请求失败 (${res.status})`);
  return data;
}

/* ---------------- 日期工具 ---------------- */

const parseLocalDate = s => new Date(s + 'T00:00:00');
const dateToStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayStr = () => dateToStr(new Date());
function addDays(dateStr, n) { const d = parseLocalDate(dateStr); d.setDate(d.getDate() + n); return dateToStr(d); }
function diffDays(a, b) { return Math.round((parseLocalDate(a) - parseLocalDate(b)) / 86400000); }
function weekdayCn(s) { return '周' + '日一二三四五六'[parseLocalDate(s).getDay()]; }
const fmtTime = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function fmtDateCN(dateStr, withYear = false) {
  const d = parseLocalDate(dateStr);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${withYear && !sameYear ? d.getFullYear() + '年' : ''}${d.getMonth() + 1}月${d.getDate()}日`;
}

function fmtDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${sameYear ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日 ${fmtTime(d)}`;
}

function relTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 172800) return '昨天';
  return fmtDateCN(dateToStr(d));
}

/* ---------------- 实体工具 ---------------- */

const listById = id => state.lists.find(l => l.id === id);
const inboxList = () => state.lists.find(l => l.is_inbox) || state.lists[0];
const taskById = id => state.tasks.find(t => t.id === id);
const noteById = id => state.notes.find(n => n.id === id);
const activeTasks = () => state.tasks.filter(t => !t.deleted);
const activeNotes = () => state.notes.filter(n => !n.deleted);

function mergeTask(t) {
  const i = state.tasks.findIndex(x => x.id === t.id);
  if (i >= 0) state.tasks[i] = t; else state.tasks.push(t);
}
function mergeNote(n) {
  const i = state.notes.findIndex(x => x.id === n.id);
  if (i >= 0) state.notes[i] = n; else state.notes.push(n);
}
function mergeList(l) {
  const i = state.lists.findIndex(x => x.id === l.id);
  if (i >= 0) state.lists[i] = l; else state.lists.push(l);
}

/* ---------------- 图标 ---------------- */

const ICON_PATHS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  checkSquare: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  pencil: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  pin: '<line x1="12" y1="17" x2="12" y2="22"/><path d="M7 3h10l-1.5 6L18 12H6l2.5-3z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="3" x2="12" y2="15"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
  chevron: '<polyline points="6 9 12 15 18 9"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
};

function svgIcon(name, size = 18, cls = '') {
  const extra = name === 'grip' ? ' fill="currentColor" stroke="none"' : '';
  return `<svg class="icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${ICON_PATHS[name] || ''}</svg>`;
}

ICON_PATHS.grip = '<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>';

/* ---------------- 主题 ---------------- */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  lsSet('theme', theme);
  const dark = theme === 'dark';
  const btn = $('#btn-theme');
  if (btn) btn.innerHTML = svgIcon(dark ? 'sun' : 'moon', 15) + `<span>${dark ? '浅色模式' : '深色模式'}</span>`;
}
function toggleTheme() {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}

/* ---------------- Toast ---------------- */

function toast(msg, opts = {}) {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="toast-msg">${esc(msg)}</span>` +
    (opts.action ? `<button class="toast-action">${esc(opts.action)}</button>` : '');
  root.appendChild(el);
  let done = false;
  const kill = () => {
    if (done) return;
    done = true;
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  };
  if (opts.action) {
    el.querySelector('.toast-action').addEventListener('click', () => {
      kill();
      try { opts.onAction && opts.onAction(); } catch (e) { toast(e.message); }
    });
  }
  setTimeout(kill, opts.duration || 5000);
}

/* ---------------- 弹窗 ---------------- */

function openModal(build, opts = {}) {
  const root = $('#overlay-root');
  const backdrop = document.createElement('div');
  backdrop.className = 'overlay';
  const modal = document.createElement('div');
  modal.className = 'modal';
  backdrop.appendChild(modal);
  root.appendChild(backdrop);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    if (opts.onClose) opts.onClose();
  };
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
  modal.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  build(modal, close);
  const f = modal.querySelector('input, textarea, select');
  if (f) f.focus();
  return close;
}

function confirmDialog(title, text, opts = {}) {
  return new Promise(resolve => {
    let settled = false;
    const settle = v => { if (!settled) { settled = true; resolve(v); } };
    openModal((body, close) => {
      body.innerHTML = `
        <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close>${svgIcon('x')}</button></div>
        <div class="modal-body"><p class="confirm-text">${esc(text)}</p></div>
        <div class="modal-foot"><span></span><div class="modal-foot-right">
          <button class="btn" data-close>取消</button>
          <button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" id="cf-ok">${esc(opts.confirmText || '确定')}</button>
        </div></div>`;
      $('#cf-ok', body).addEventListener('click', () => { settle(true); close(); });
    }, { onClose: () => settle(false) });
  });
}

/* ---------------- 任务弹窗 ---------------- */

function quickNewTask() {
  const defaults = {};
  if (state.route.name === 'today') defaults.due = todayStr();
  if (state.route.name === 'tasks' && state.route.listId !== 'all') defaults.list_id = state.route.listId;
  openTaskModal(null, defaults);
}

function openTaskModal(task, defaults = {}) {
  const isNew = !task;
  const t = {
    title: task ? task.title : '',
    note: task ? task.note : '',
    list_id: (defaults.list_id) || (task && task.list_id) || inboxList().id,
    due: defaults.due !== undefined ? defaults.due : (task ? task.due : null),
    priority: task ? task.priority : 0,
    tags: task ? [...task.tags] : [],
  };

  openModal((body, close) => {
    body.innerHTML = `
      <div class="modal-head">
        <h3>${isNew ? '新建任务' : '任务详情'}</h3>
        <button class="icon-btn" data-close>${svgIcon('x')}</button>
      </div>
      <div class="modal-body">
        <input id="tm-title" class="input input-lg" placeholder="要做点什么？" value="${esc(t.title)}" maxlength="500">
        <textarea id="tm-note" class="input" rows="3" placeholder="备注（可选）">${esc(t.note)}</textarea>
        <div class="field-grid">
          <label class="field"><span>清单</span><select id="tm-list" class="input">
            ${state.lists.map(l => `<option value="${l.id}" ${l.id === t.list_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
          </select></label>
          <label class="field"><span>截止日期</span><input type="date" id="tm-due" class="input" value="${t.due || ''}"></label>
        </div>
        <div class="due-quick">
          <button class="chip" data-due="${todayStr()}">今天</button>
          <button class="chip" data-due="${addDays(todayStr(), 1)}">明天</button>
          <button class="chip" data-due="${addDays(todayStr(), 2)}">后天</button>
          <button class="chip" data-due="">清除</button>
        </div>
        <div class="field"><span>优先级</span><div class="seg" id="tm-prio">
          ${[['无', 0], ['低', 1], ['中', 2], ['高', 3]].map(([label, v]) =>
            `<button class="seg-item prio-${v} ${t.priority === v ? 'on' : ''}" data-v="${v}">${label}</button>`).join('')}
        </div></div>
        <label class="field"><span>标签</span><input id="tm-tags" class="input" placeholder="用逗号分隔，如：工作, 深度" value="${esc(t.tags.join(', '))}"></label>
        ${!isNew ? `<div class="modal-meta">创建于 ${fmtDateTime(task.created_at)}${task.completed_at ? ` · 完成于 ${fmtDateTime(task.completed_at)}` : ''}</div>` : ''}
      </div>
      <div class="modal-foot">
        ${!isNew ? `<button class="btn btn-danger-ghost" id="tm-delete">${svgIcon('trash', 14)}删除</button>` : '<span></span>'}
        <div class="modal-foot-right">
          <button class="btn" data-close>取消</button>
          <button class="btn btn-primary" id="tm-save">${isNew ? '添加' : '保存'}</button>
        </div>
      </div>`;

    const prio = $('#tm-prio', body);
    prio.addEventListener('click', e => {
      const b = e.target.closest('.seg-item');
      if (!b) return;
      $$('.seg-item', prio).forEach(x => x.classList.remove('on'));
      b.classList.add('on');
    });
    $('.due-quick', body).addEventListener('click', e => {
      const b = e.target.closest('[data-due]');
      if (b) $('#tm-due', body).value = b.dataset.due;
    });

    $('#tm-save', body).addEventListener('click', async () => {
      const title = $('#tm-title', body).value.trim();
      if (!title) { $('#tm-title', body).focus(); toast('先给任务起个名字'); return; }
      const payload = {
        title,
        note: $('#tm-note', body).value,
        list_id: $('#tm-list', body).value,
        due: $('#tm-due', body).value || null,
        priority: Number($('#tm-prio .seg-item.on', body).dataset.v),
        tags: $('#tm-tags', body).value.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean),
      };
      try {
        const data = isNew
          ? await api('POST', '/api/tasks', payload)
          : await api('PATCH', '/api/tasks/' + task.id, payload);
        mergeTask(data.task);
        close();
        renderAll();
        if (isNew) toast('已添加');
      } catch (err) { toast(err.message); }
    });

    const del = $('#tm-delete', body);
    if (del) del.addEventListener('click', () => { close(); deleteTaskFlow(task.id); });

    const titleEl = $('#tm-title', body);
    titleEl.focus();
    if (!isNew) titleEl.select();
  });
}

/* ---------------- 清单弹窗 ---------------- */

const LIST_COLORS = ['#8a93a3', '#b4552d', '#b07517', '#35785a', '#35618f', '#7d5ba6', '#c2577f', '#4e8d6e'];

function openListModal(list) {
  const isNew = !list;
  let color = list ? list.color : LIST_COLORS[1];

  openModal((body, close) => {
    body.innerHTML = `
      <div class="modal-head"><h3>${isNew ? '新建清单' : '编辑清单'}</h3><button class="icon-btn" data-close>${svgIcon('x')}</button></div>
      <div class="modal-body">
        <input id="lm-name" class="input input-lg" placeholder="清单名称，如：工作、读书" value="${esc(list ? list.name : '')}" maxlength="60">
        <div class="field"><span>颜色</span><div class="color-row">
          ${LIST_COLORS.map(c => `<button class="color-dot ${c === color ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}
        </div></div>
      </div>
      <div class="modal-foot">
        ${!isNew && !list.is_inbox ? `<button class="btn btn-danger-ghost" id="lm-delete">${svgIcon('trash', 14)}删除清单</button>` : '<span></span>'}
        <div class="modal-foot-right"><button class="btn" data-close>取消</button><button class="btn btn-primary" id="lm-save">${isNew ? '创建' : '保存'}</button></div>
      </div>`;

    $('.color-row', body).addEventListener('click', e => {
      const d = e.target.closest('.color-dot');
      if (!d) return;
      color = d.dataset.c;
      $$('.color-dot', body).forEach(x => x.classList.toggle('on', x === d));
    });

    $('#lm-save', body).addEventListener('click', async () => {
      const name = $('#lm-name', body).value.trim();
      if (!name) { $('#lm-name', body).focus(); toast('先给清单起个名字'); return; }
      try {
        const data = isNew
          ? await api('POST', '/api/lists', { name, color })
          : await api('PATCH', '/api/lists/' + list.id, { name, color });
        mergeList(data.list);
        close();
        renderAll();
      } catch (err) { toast(err.message); }
    });

    const del = $('#lm-delete', body);
    if (del) del.addEventListener('click', async () => {
      const ok = await confirmDialog(`删除清单「${list.name}」？`, '清单里的任务会移到「收件箱」，不会丢失。', { danger: true, confirmText: '删除' });
      if (!ok) return;
      try {
        await api('DELETE', '/api/lists/' + list.id);
        state.lists = state.lists.filter(x => x.id !== list.id);
        const boot = await api('GET', '/api/bootstrap');
        state.tasks = boot.tasks;
        if (state.route.name === 'tasks' && state.route.listId === list.id) location.hash = '#/tasks';
        close();
        renderAll();
        toast('清单已删除');
      } catch (err) { toast(err.message); }
    });

    $('#lm-name', body).focus();
  });
}

/* ---------------- 数据弹窗 / 快捷键弹窗 ---------------- */

function openDataModal() {
  openModal((body, close) => {
    body.innerHTML = `
      <div class="modal-head"><h3>数据与备份</h3><button class="icon-btn" data-close>${svgIcon('x')}</button></div>
      <div class="modal-body">
        <div class="data-facts">
          <div><span>存储引擎</span><b>${state.engine === 'sqlite' ? 'SQLite（Node 内置）' : 'JSON 文件'}</b></div>
          <div><span>数据位置</span><code>${esc(state.dataDir || 'data/')}</code></div>
          <div><span>当前规模</span><b>${activeTasks().length} 个任务 · ${activeNotes().length} 条笔记 · ${state.lists.length} 个清单</b></div>
        </div>
        <p class="modal-tip">数据只保存在本机。建议定期导出备份；导入会覆盖当前数据，导入前会自动备份到 data 目录。</p>
        <div class="btn-row">
          <button class="btn" id="dm-export">${svgIcon('download', 15)}导出备份</button>
          <button class="btn" id="dm-import">${svgIcon('upload', 15)}导入备份</button>
          <input type="file" id="dm-file" accept=".json,application/json" hidden>
        </div>
        <div class="btn-row"><button class="btn" data-action="shortcuts">${svgIcon('keyboard', 15)}查看快捷键</button></div>
      </div>
      <div class="modal-foot"><span></span><div class="modal-foot-right"><button class="btn btn-primary" data-close>完成</button></div></div>`;

    $('#dm-export', body).addEventListener('click', exportData);
    $('#dm-import', body).addEventListener('click', () => $('#dm-file', body).click());
    $('#dm-file', body).addEventListener('change', e => onImportFile(e, close));
  });
}

async function exportData() {
  try {
    const res = await fetch('/api/export');
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `案头备份-${todayStr()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('已导出备份');
  } catch (err) { toast(err.message); }
}

async function onImportFile(e, close) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('文件不是有效的 JSON'); return; }
  const ok = await confirmDialog('导入备份？', '导入会覆盖当前的全部数据。当前数据会先自动备份到 data 目录。', { danger: true, confirmText: '导入' });
  if (!ok) return;
  try {
    const r = await api('POST', '/api/import', { data });
    const boot = await api('GET', '/api/bootstrap');
    state.lists = boot.lists;
    state.tasks = boot.tasks;
    state.notes = boot.notes;
    if (close) close();
    renderAll();
    toast(`已导入：${r.counts.lists} 个清单、${r.counts.tasks} 个任务、${r.counts.notes} 条笔记`);
  } catch (err) { toast(err.message); }
}

function openShortcutsModal() {
  openModal((body) => {
    body.innerHTML = `
      <div class="modal-head"><h3>快捷键</h3><button class="icon-btn" data-close>${svgIcon('x')}</button></div>
      <div class="modal-body">
        <div class="kbd-list">
          ${[['Ctrl / ⌘ + K', '搜索或随手创建'], ['n', '新建任务'], ['/', '打开搜索'], ['?', '查看快捷键'], ['Ctrl / ⌘ + Enter', '立即保存笔记'], ['Esc', '关闭弹窗、搜索']]
            .map(([k, v]) => `<div class="kbd-row"><kbd>${k}</kbd><span>${v}</span></div>`).join('')}
        </div>
      </div>
      <div class="modal-foot"><span></span><div class="modal-foot-right"><button class="btn btn-primary" data-close>知道了</button></div></div>`;
  });
}

/* ---------------- 全局搜索（Ctrl+K） ---------------- */

function openPalette() {
  if (state.ui.palette) return;
  const root = $('#overlay-root');
  const backdrop = document.createElement('div');
  backdrop.className = 'palette-overlay';
  backdrop.innerHTML = `
    <div class="palette">
      <div class="palette-input-row">${svgIcon('search', 18)}<input id="palette-input" placeholder="搜索任务、笔记，或输入内容直接创建…" autocomplete="off" spellcheck="false"></div>
      <div class="palette-results" id="palette-results"></div>
      <div class="palette-foot"><span>↑↓ 选择</span><span>Enter 确认</span><span>Esc 关闭</span></div>
    </div>`;
  root.appendChild(backdrop);

  const input = $('#palette-input', backdrop);
  const resultsEl = $('#palette-results', backdrop);
  let items = [];
  let idx = 0;

  const close = () => {
    if (!state.ui.palette) return;
    state.ui.palette = null;
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  state.ui.palette = { close };

  function buildItems(q) {
    const query = q.trim();
    const ql = query.toLowerCase();
    const out = [];
    if (!ql) {
      out.push(
        { icon: svgIcon('sun'), label: '今日', hint: '今天的安排', run: () => { location.hash = '#/today'; } },
        { icon: svgIcon('checkSquare'), label: '全部任务', hint: '所有清单', run: () => { location.hash = '#/tasks'; } },
        { icon: svgIcon('fileText'), label: '笔记', hint: '全部笔记', run: () => { location.hash = '#/notes'; } },
        { icon: svgIcon('plus'), label: '新建任务', hint: '快捷键 n', run: quickNewTask },
        { icon: svgIcon('fileText'), label: '新建笔记', hint: '', run: createNote },
      );
      return out;
    }
    for (const t of activeTasks()) {
      const hay = (t.title + ' ' + (t.note || '') + ' ' + t.tags.join(' ')).toLowerCase();
      if (hay.includes(ql)) {
        const list = listById(t.list_id);
        out.push({
          icon: svgIcon('checkSquare'), label: t.title,
          hint: `${list ? list.name : ''}${t.due ? ' · ' + dueText(t) : ''}`,
          run: () => openTaskModal(t),
        });
        if (out.length >= 8) break;
      }
    }
    for (const n of activeNotes()) {
      if ((n.title + '\n' + n.content).toLowerCase().includes(ql)) {
        out.push({
          icon: svgIcon('fileText'), label: n.title || '无题',
          hint: snippet(n.content, 30),
          run: () => { location.hash = '#/notes/' + n.id; },
        });
        if (out.length >= 16) break;
      }
    }
    out.push({
      icon: svgIcon('plus'), label: `创建任务「${trunc(query, 24)}」`, hint: '回车执行',
      run: async () => {
        const listId = (state.route.name === 'tasks' && state.route.listId !== 'all') ? state.route.listId : inboxList().id;
        const data = await api('POST', '/api/tasks', {
          title: query, list_id: listId,
          due: state.route.name === 'today' ? todayStr() : null,
        });
        mergeTask(data.task);
        renderAll();
        toast('已创建任务');
      },
    });
    out.push({
      icon: svgIcon('fileText'), label: `创建笔记「${trunc(query, 24)}」`, hint: '回车执行',
      run: async () => {
        const data = await api('POST', '/api/notes', { title: query, content: '' });
        mergeNote(data.note);
        location.hash = '#/notes/' + data.note.id;
      },
    });
    return out;
  }

  function renderList() {
    if (!items.length) {
      resultsEl.innerHTML = `<div class="palette-empty">没有找到，换个关键词试试</div>`;
      return;
    }
    resultsEl.innerHTML = items.map((it, i) => `
      <div class="palette-item ${i === idx ? 'on' : ''}" data-idx="${i}">
        <span class="palette-item-icon">${it.icon}</span>
        <span class="palette-item-label">${esc(it.label)}</span>
        <span class="palette-item-hint">${esc(it.hint || '')}</span>
      </div>`).join('');
    const on = $('.palette-item.on', resultsEl);
    if (on) on.scrollIntoView({ block: 'nearest' });
  }

  function run(i) {
    const it = items[i];
    if (!it) return;
    close();
    try { it.run(); } catch (e) { toast(e.message); }
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { idx = (idx + 1) % items.length; renderList(); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { idx = (idx - 1 + items.length) % items.length; renderList(); } }
    else if (e.key === 'Enter') { e.preventDefault(); run(idx); }
  }
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
  resultsEl.addEventListener('click', e => {
    const it = e.target.closest('[data-idx]');
    if (it) run(Number(it.dataset.idx));
  });
  resultsEl.addEventListener('mousemove', e => {
    const it = e.target.closest('[data-idx]');
    if (it && Number(it.dataset.idx) !== idx) { idx = Number(it.dataset.idx); renderList(); }
  });
  input.addEventListener('input', () => { items = buildItems(input.value); idx = 0; renderList(); });

  items = buildItems('');
  renderList();
  input.focus();
}

function closePalette() {
  if (state.ui.palette) state.ui.palette.close();
}

/* ---------------- 侧栏与顶栏 ---------------- */

function renderSidebar() {
  const today = todayStr();
  const act = activeTasks();

  const todayCount = act.filter(t => !t.completed && t.due && t.due <= today).length;
  const tc = $('#nav-today-count');
  if (tc) tc.textContent = todayCount ? (todayCount > 99 ? '99+' : todayCount) : '';
  const kc = $('#nav-tasks-count');
  if (kc) { const n = act.filter(t => !t.completed).length; kc.textContent = n ? (n > 99 ? '99+' : n) : ''; }
  const nc = $('#nav-notes-count');
  if (nc) { const n = activeNotes().length; nc.textContent = n ? (n > 99 ? '99+' : n) : ''; }

  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.nav === state.route.name));

  const el = $('#list-nav');
  if (!el) return;
  el.innerHTML = state.lists.map(l => {
    const c = act.filter(t => t.list_id === l.id && !t.completed).length;
    const on = state.route.name === 'tasks' && state.route.listId === l.id;
    return `<a class="list-item ${on ? 'on' : ''}" href="#/tasks/${l.id}">
      <i class="list-dot" style="background:${esc(l.color)}"></i><span class="list-name">${esc(l.name)}</span>
      ${c ? `<b class="list-count">${c > 99 ? '99+' : c}</b>` : ''}
      <button class="list-edit" data-action="edit-list" data-id="${l.id}" title="编辑清单">${svgIcon('pencil', 13)}</button>
    </a>`;
  }).join('');
}

function renderTopbar() {
  const r = state.route;
  let title = '今日';
  if (r.name === 'tasks') {
    const l = r.listId === 'all' ? null : listById(r.listId);
    title = l ? l.name : '全部任务';
  } else if (r.name === 'notes') title = '笔记';
  else if (r.name === 'trash') title = '回收站';
  const el = $('#topbar-title');
  if (el) el.textContent = title;
  document.title = title + ' · 案头';
}

/* ---------------- 路由 ---------------- */

function parseRoute() {
  const h = location.hash || '#/today';
  const seg = h.replace(/^#\/?/, '').split('/');
  if (seg[0] === 'tasks') return { name: 'tasks', listId: seg[1] || 'all' };
  if (seg[0] === 'notes') return { name: 'notes', noteId: seg[1] || null };
  if (seg[0] === 'trash') return { name: 'trash', tab: seg[1] || 'task' };
  return { name: 'today' };
}

async function onRoute() {
  const next = parseRoute();
  if (typeof pendingNote !== 'undefined' && pendingNote && (next.name !== 'notes' || next.noteId !== pendingNote.id)) {
    await flushNoteSave();
  }
  closePalette();
  state.route = next;
  if (next.name === 'trash' && next.tab) state.ui.trashTab = next.tab;
  lsSet('lastRoute', location.hash || '#/today');
  document.body.classList.remove('side-open');
  renderAll();
  const view = $('#view');
  if (view) {
    view.classList.remove('view-enter');
    void view.offsetWidth;
    view.classList.add('view-enter');
  }
  const main = $('.main');
  if (main) main.scrollTop = 0;
}

function renderView() {
  const view = $('#view');
  view.className = 'view view-' + state.route.name;
  if (state.route.name === 'today') renderToday();
  else if (state.route.name === 'tasks') renderTasks();
  else if (state.route.name === 'notes') renderNotes();
  else if (state.route.name === 'trash') renderTrash();
}

function renderAll() {
  renderSidebar();
  renderTopbar();
  renderView();
}

/* ---------------- 全局事件 ---------------- */

const ACTIONS = {
  'palette': () => openPalette(),
  'quick-add': () => quickNewTask(),
  'theme': () => toggleTheme(),
  'data': () => openDataModal(),
  'shortcuts': () => openShortcutsModal(),
  'menu': () => document.body.classList.toggle('side-open'),
  'add-list': () => openListModal(null),
  'edit-list': el => { const l = listById(el.dataset.id); if (l) openListModal(l); },
};

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  try { await fn(el, e); } catch (err) { toast(err.message || String(err)); }
});

document.addEventListener('change', e => {
  if (e.target.id === 'sort-select') {
    state.ui.filters.sort = e.target.value;
    lsSet('filters', state.ui.filters);
    renderView();
  }
});

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (state.ui.palette) state.ui.palette.close();
    else openPalette();
    return;
  }
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;
  if (typing) return;
  if (state.ui.palette) return;
  if (document.querySelector('.overlay')) return;
  if (e.key === '/') { e.preventDefault(); openPalette(); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); quickNewTask(); }
  else if (e.key === '?') { e.preventDefault(); openShortcutsModal(); }
});

window.addEventListener('pagehide', () => {
  if (typeof pendingNote === 'undefined' || !pendingNote) return;
  const p = pendingNote;
  pendingNote = null;
  try {
    navigator.sendBeacon('/api/notes/' + p.id,
      new Blob([JSON.stringify({ title: p.title, content: p.content })], { type: 'application/json' }));
  } catch { /* 忽略 */ }
});

/* ---------------- 初始化 ---------------- */

async function init() {
  applyTheme(lsGet('theme', null) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  try {
    const data = await api('GET', '/api/bootstrap');
    state.lists = data.lists;
    state.tasks = data.tasks;
    state.notes = data.notes;
    state.engine = data.engine;
    state.dataDir = data.dataDir;
  } catch (err) {
    $('#view').innerHTML = `<div class="empty"><p>加载失败：${esc(err.message)}。请确认服务已启动（node server.js）。</p></div>`;
    return;
  }
  window.addEventListener('hashchange', onRoute);
  if (!location.hash) location.hash = lsGet('lastRoute', '#/today');
  else onRoute();
}