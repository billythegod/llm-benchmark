/* 任务视图：搜索、筛选、分组、行内操作 */

import { store, activeTasks } from '../store.js';
import { esc, icon, todayKey, relativeDue, addDays } from '../util.js';
import { toast, emptyState, projectChip, priorityDot, tagList, confirmDialog } from '../ui.js';
import { openTaskModal } from '../actions.js';

const ui = {
  q: '',
  filter: 'active', // active | all | done | overdue | today
  project: '',
  sort: 'due', // due | priority | updated
  projectsOpen: false,
};

const FILTERS = [
  ['active', '进行中'],
  ['today', '今天'],
  ['overdue', '已逾期'],
  ['all', '全部'],
  ['done', '已完成'],
];

function matchesFilter(task) {
  const today = todayKey();
  switch (ui.filter) {
    case 'active':
      return task.status !== 'done';
    case 'today':
      return task.status !== 'done' && task.due && task.due <= today;
    case 'overdue':
      return task.status !== 'done' && task.due && task.due < today;
    case 'done':
      return task.status === 'done';
    default:
      return true;
  }
}

function matchesQuery(task) {
  if (!ui.q) return true;
  const q = ui.q.toLowerCase();
  const project = store.project(task.projectId);
  return (
    task.title.toLowerCase().includes(q) ||
    (task.notes || '').toLowerCase().includes(q) ||
    (task.tags || []).some((t) => t.toLowerCase().includes(q)) ||
    (project?.name || '').toLowerCase().includes(q)
  );
}

function matchesProject(task) {
  if (!ui.project) return true;
  return task.projectId === ui.project;
}

function sortTasks(list) {
  const sorted = [...list];
  if (ui.sort === 'priority') {
    sorted.sort((a, b) => b.priority - a.priority || (a.due || '9999').localeCompare(b.due || '9999'));
  } else if (ui.sort === 'updated') {
    sorted.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } else {
    sorted.sort((a, b) => {
      if (a.status === 'done' && b.status !== 'done') return 1;
      if (b.status === 'done' && a.status !== 'done') return -1;
      return (a.due || '9999').localeCompare(b.due || '9999') || b.priority - a.priority;
    });
  }
  return sorted;
}

function groupTasks(list) {
  const today = todayKey();
  const groups = new Map();
  for (const task of list) {
    let key;
    let label;
    let cls = '';
    if (task.status === 'done') {
      key = 'done';
      label = '已完成';
      cls = 'done';
    } else if (!task.due) {
      key = 'none';
      label = '无日期';
    } else if (task.due < today) {
      key = 'overdue';
      label = '已逾期';
      cls = 'overdue';
    } else if (task.due === today) {
      key = 'today';
      label = '今天';
      cls = 'today';
    } else if (task.due <= addDays(today, 2)) {
      key = 'soon';
      label = '这两天';
    } else {
      key = 'later';
      label = '更晚';
    }
    if (!groups.has(key)) groups.set(key, { key, label, cls, items: [] });
    groups.get(key).items.push(task);
  }
  const order = ['overdue', 'today', 'soon', 'none', 'later', 'done'];
  return order.filter((k) => groups.has(k)).map((k) => groups.get(k));
}

function taskRow(task) {
  const project = store.project(task.projectId);
  const due = relativeDue(task.due);
  const done = task.status === 'done';
  return `
    <div class="task-row ${done ? 'done' : ''}" data-id="${esc(task.id)}">
      <button class="check ${done ? 'on green' : ''}" data-toggle="${esc(task.id)}" aria-label="切换完成">${icon('check')}</button>
      <div class="body">
        <div class="title" data-open="${esc(task.id)}">${esc(task.title)}</div>
        <div class="meta">
          ${priorityDot(task.priority)}
          ${project ? projectChip(project) : '<span style="opacity:.6">无项目</span>'}
          ${task.due ? `<span class="due ${due.cls}">${icon('calendar')}${esc(due.label)}</span>` : ''}
          ${task.status === 'doing' ? `<span class="tag" style="color:var(--blue);border-color:transparent;background:var(--blue-soft)">进行中</span>` : ''}
          ${tagList(task.tags || [])}
        </div>
      </div>
      <div class="row-actions">
        <button class="icon-btn" data-open="${esc(task.id)}" aria-label="编辑">${icon('edit')}</button>
        <button class="icon-btn" data-del="${esc(task.id)}" aria-label="删除">${icon('trash')}</button>
      </div>
    </div>`;
}

function toolbar() {
  const projects = store.projects;
  return `
    <div class="toolbar">
      <div class="search-box">
        ${icon('search')}
        <input data-focus="task-search" placeholder="搜索标题、描述、标签…" value="${esc(ui.q)}" />
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap">
        ${FILTERS.map(
          ([k, label]) => `<button class="chip ${ui.filter === k ? 'active' : ''}" data-filter="${k}">${label}</button>`
        ).join('')}
      </div>
      <div class="select-wrap">
        <button class="btn ${ui.project ? 'primary' : ''}" data-projects-toggle>${icon('folder')}${ui.project ? esc(store.project(ui.project)?.name || '项目') : '项目'}${icon('down')}</button>
        ${
          ui.projectsOpen
            ? `<div class="select-menu">
                <button data-project-pick="">所有项目</button>
                ${projects
                  .map(
                    (p) =>
                      `<button data-project-pick="${esc(p.id)}" class="${ui.project === p.id ? 'on' : ''}"><i style="background:${esc(p.color)}"></i>${esc(p.name)}</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>
      <span class="spacer"></span>
      <select class="select" data-sort title="排序">
        <option value="due"${ui.sort === 'due' ? ' selected' : ''}>按截止</option>
        <option value="priority"${ui.sort === 'priority' ? ' selected' : ''}>按优先级</option>
        <option value="updated"${ui.sort === 'updated' ? ' selected' : ''}>按更新</option>
      </select>
      <button class="btn primary" data-new>${icon('plus')}新建任务</button>
    </div>`;
}

export function render() {
  const tasks = sortTasks(store.tasks.filter((t) => matchesFilter(t) && matchesQuery(t) && matchesProject(t)));
  const groups = groupTasks(tasks);
  const total = tasks.length;

  return `
    ${toolbar()}
    ${
      total === 0
        ? emptyState(
            ui.q ? 'search' : 'tasks',
            ui.q ? '没有匹配的任务' : '这里空空如也',
            ui.q ? '换个关键词，或者清空搜索条件。' : '点击右上角「新建任务」，把脑子里的事先放进来。'
          )
        : groups
            .map(
              (g) => `
      <div class="group">
        <div class="group-head ${g.cls}"><span class="bar"></span>${g.label}<span class="count">${g.items.length}</span></div>
        <div class="task-list">${g.items.map(taskRow).join('')}</div>
      </div>`
            )
            .join('')
    }`;
}

export function mount(root) {
  root.innerHTML = render();

  const search = root.querySelector('[data-focus="task-search"]');
  search?.addEventListener('input', (e) => {
    ui.q = e.target.value;
    const pos = e.target.selectionStart;
    mount(root);
    const next = root.querySelector('[data-focus="task-search"]');
    next?.focus();
    next?.setSelectionRange(pos, pos);
  });

  root.querySelectorAll('[data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.filter = b.dataset.filter;
      mount(root);
    })
  );

  root.querySelector('[data-projects-toggle]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    ui.projectsOpen = !ui.projectsOpen;
    mount(root);
  });

  root.querySelectorAll('[data-project-pick]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.project = b.dataset.projectPick;
      ui.projectsOpen = false;
      mount(root);
    })
  );

  if (ui.projectsOpen) {
    const closeMenu = (ev) => {
      if (!ev.target.closest('.select-wrap')) {
        ui.projectsOpen = false;
        mount(root);
      }
    };
    setTimeout(() => document.addEventListener('mousedown', closeMenu), 0);
  }
  root.querySelector('[data-sort]')?.addEventListener('change', (e) => {
    ui.sort = e.target.value;
    mount(root);
  });

  root.querySelector('[data-new]')?.addEventListener('click', () => {
    const preset = {};
    if (ui.project) preset.projectId = ui.project;
    openTaskModal(null, preset);
  });

  root.querySelectorAll('[data-toggle]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await store.toggleTask(b.dataset.toggle);
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );

  root.querySelectorAll('[data-open]').forEach((el) =>
    el.addEventListener('click', () => openTaskModal(el.dataset.open))
  );

  root.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = b.dataset.del;
      const task = store.tasks.find((t) => t.id === id);
      const ok = await confirmDialog({
        title: '删除任务',
        message: `确定删除「<b>${esc(task?.title || '任务')}</b>」吗？此操作不可撤销。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      try {
        await store.deleteTask(id);
        toast('任务已删除');
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );
}

export function resetFilters() {
  ui.q = '';
  ui.filter = 'active';
  ui.project = '';
}

export function setProjectFilter(id) {
  ui.project = id || '';
  ui.filter = 'active';
}

export function clearProjectFilter() {
  ui.project = '';
}