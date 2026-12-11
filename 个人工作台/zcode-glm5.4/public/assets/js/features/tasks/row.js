// 任务行：任务列表、项目页、「今日」页的到期区共用。
//
//   taskRow(task, { onOpen, showProject, showTags, draggable })
//     onOpen(task)   点击行时的动作，默认打开任务抽屉
//     draggable      在行首显示拖动手柄（配合 core/drag.js 的 sortable）
// 列表用 reconcile() 复用节点时，把 paintRow 作为 update 传进去。
import { h } from '../../core/dom.js';
import { addDays, fmtTime } from '../../core/dates.js';
import { icon } from '../../core/icons.js';
import { href, navigate } from '../../core/router.js';
import { getState, remove, restore, sel, update } from '../../core/store.js';
import { checkbox, dueLabel, tagEl } from '../../core/ui.js';
import { toast } from '../../core/toast.js';
import { menu } from '../../core/popover.js';
import { cx } from '../../core/util.js';
import { copyTask, openTaskDrawer } from './drawer.js';

export const PRIORITY_RANK = { high: 0, medium: 1, none: 2, low: 3 };
export const PRIORITY_NAME = { high: '高', medium: '中', low: '低' };
export const byPriority = (a, b) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2);
export const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

const todayKey = () => getState().today;
const openTask = (task) => openTaskDrawer({ taskId: task.id });

/** 下周一（today 是 'YYYY-MM-DD'） */
export function nextMonday(today) {
  const day = new Date(`${today}T00:00:00`).getDay() || 7;
  return addDays(today, 8 - day);
}

/** 勾选完成：先播一段划掉的动画，再真正写入 */
export function completeWithAnimation(task, node) {
  if (!node) {
    update('tasks', task.id, { status: 'done' }).catch(() => {});
    return;
  }
  node.classList.add('is-completing');
  const commit = () => update('tasks', task.id, { status: 'done' }).catch(() => node.classList.remove('is-completing'));
  setTimeout(commit, 320);
}

function moveToProjectMenu(anchor, task) {
  const projects = sel.activeProjects(getState());
  menu({
    anchor,
    placement: 'bottom-end',
    items: [
      { type: 'label', label: '移动到项目' },
      { label: '无项目', checked: !task.projectId, onClick: () => update('tasks', task.id, { projectId: null }).catch(() => {}) },
      ...(projects.length ? [{ type: 'separator' }] : []),
      ...projects.map((project) => ({
        label: project.name,
        icon: h('i', { class: 'dot', style: { '--dot': `var(--pc-${project.color || 'slate'})` } }),
        checked: project.id === task.projectId,
        onClick: () => update('tasks', task.id, { projectId: project.id }).catch(() => {}),
      })),
    ],
  });
}

/** 行尾"⋯"和看板卡片共用的操作菜单 */
export function taskMenu(task, anchor) {
  const today = todayKey();
  const dateItem = (label, key) => ({
    label,
    icon: 'calendar',
    checked: (task.due ?? null) === key,
    onClick: () => update('tasks', task.id, { due: key }).catch(() => {}),
  });
  menu({
    anchor,
    placement: 'bottom-end',
    items: [
      { type: 'label', label: '到期' },
      dateItem('今天', today),
      dateItem('明天', addDays(today, 1)),
      dateItem('下周一', nextMonday(today)),
      dateItem('无日期', null),
      { type: 'separator' },
      {
        label: task.status === 'done' ? '重新打开' : '标记完成',
        icon: task.status === 'done' ? 'rotate-ccw' : 'check',
        onClick: () => update('tasks', task.id, { status: task.status === 'done' ? 'todo' : 'done' }).catch(() => {}),
      },
      // 等这个菜单开始淡出后，再在同一个按钮上弹出项目列表
      { label: '移动到项目…', icon: 'folder', onClick: () => setTimeout(() => moveToProjectMenu(anchor, task), 140) },
      { label: '复制任务', icon: 'copy', onClick: () => copyTask(task) },
      { type: 'separator' },
      {
        label: '删除',
        icon: 'trash',
        danger: true,
        onClick: () =>
          remove('tasks', task.id)
            .then(() => toast.undo(`已删除「${task.title}」`, () => restore('tasks', task.id).catch(() => {})))
            .catch(() => {}),
      },
    ],
  });
}

/** 把任务数据画到行上 */
export function paintRow(node, task) {
  const { box, flag, title, meta } = node._parts;
  const { showProject = true, showTags = true } = node._opts;
  const state = getState();
  const today = state.today;
  const done = task.status === 'done';

  node._task = task;
  node.toggleAttribute('data-done', done);
  node.setAttribute('aria-label', done ? `${task.title}（已完成）` : task.title);
  box.set(done);
  box.el.setAttribute('aria-label', done ? '重新打开' : '完成');
  title.textContent = task.title;
  title.title = task.title;
  flag.hidden = !task.priority || task.priority === 'none';
  flag.dataset.priority = task.priority ?? 'none';
  flag.title = flag.hidden ? '' : `${PRIORITY_NAME[task.priority] ?? ''}优先级`;

  const parts = [];
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  if (subtasks.length) {
    parts.push(h('span', { class: 'task-subtasks', title: '子任务完成情况' }, icon('list-checks', { size: 13 }), `${subtasks.filter((sub) => sub.done).length}/${subtasks.length}`));
  }
  if (task.due) {
    parts.push(h('span', { class: 'task-due' }, dueLabel(task.due, today), task.dueTime ? h('span', { class: 'task-due-time' }, fmtTime(task.dueTime)) : null));
  }
  if (showProject && task.projectId) {
    const project = state.projects.find((item) => item.id === task.projectId);
    if (project) {
      parts.push(
        h(
          'a',
          { class: 'task-project', href: href(`/project/${encodeURIComponent(project.id)}`), onClick: (event) => event.stopPropagation() },
          h('i', { class: 'dot', style: { '--dot': `var(--pc-${project.color || 'slate'})` } }),
          project.name,
        ),
      );
    }
  }
  if (showTags) {
    for (const tag of task.tags ?? []) {
      parts.push(tagEl(tag, { onClick: (event) => { event.stopPropagation(); navigate(href('/tasks', { tag })); } }));
    }
  }
  meta.replaceChildren(...parts);
  meta.hidden = parts.length === 0;
}

export function taskRow(task, opts = {}) {
  const { onOpen = openTask, draggable = false, cls = '' } = opts;
  const node = h('div', { class: cx('list-row task-row', cls), dataset: { id: task.id }, tabindex: '0', role: 'button' });
  const grip = draggable ? h('span', { class: 'grip', title: '拖动排序' }, icon('grip', { size: 15 })) : null;
  const box = checkbox({ onChange: (next) => (next ? completeWithAnimation(node._task, node) : update('tasks', node._task.id, { status: 'todo' }).catch(() => {})) });
  const flag = h('span', { class: 'flag' }, icon('flag', { size: 15 }));
  const title = h('span', { class: 'task-title' });
  const meta = h('span', { class: 'task-meta' });
  const more = h(
    'button',
    {
      class: 'btn btn-ghost btn-icon btn-xs task-more',
      type: 'button',
      'aria-label': '更多操作',
      onClick: (event) => {
        event.stopPropagation();
        taskMenu(node._task, event.currentTarget);
      },
    },
    icon('more-horizontal', { size: 16 }),
  );
  node._parts = { box, flag, title, meta };
  node._opts = opts;
  node.append(...[grip, box.el, flag, h('div', { class: 'task-body' }, title, meta), h('div', { class: 'row-actions' }, more)].filter(Boolean));

  node.addEventListener('click', (event) => {
    if (event.target.closest('button, a')) return;
    (opts.onOpen ?? openTask)(node._task);
  });
  node.addEventListener('keydown', (event) => {
    if (event.target !== node || event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      (opts.onOpen ?? openTask)(node._task);
    } else if (event.key === ' ') {
      event.preventDefault();
      box.el.click();
    }
  });

  paintRow(node, task);
  return node;
}
