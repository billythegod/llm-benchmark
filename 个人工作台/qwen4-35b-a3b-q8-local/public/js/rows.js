/* 任务行 / 待办行 —— 列表型视图共用 */
import { h, today, humanDate, diffDays, relTime } from './util.js';
import { icon } from './icons.js';
import { checkbox, prioChip, dueChip, projectChip, tagChips, repeatChip } from './components.js';

/**
 * 任务行
 * @param {object} task
 * @param {{onToggle, onOpen, onDelete, selected, draggable, showProject, compact}} o
 */
export function taskRow(task, o = {}) {
  const done = task.status === 'done';
  const overdue = !done && task.due && task.due < today();

  const meta = h('div', { class: 'meta' });
  const showMeta = o.showProject !== false;
  if (showMeta) {
    if (task.project) meta.append(projectChip(task.project));
    const dc = dueChip(task.due, { done });
    if (dc) meta.append(dc);
    if (task.priority) meta.append(prioChip(task.priority));
    for (const c of tagChips(task.tags_list?.length ? task.tags_list : splitTags(task.tags), o.onTag)) meta.append(c);
    const items = task.items || [];
    const dn = items.filter((i) => i.done).length;
    if (items.length) {
      meta.append(h('span', { class: 'chip' }, icon('checks'), `${dn}/${items.length}`));
    }
    if (done && task.done_at) meta.append(h('span', { class: 'add-hint' }, relTime(task.done_at) + '完成'));
  }

  const titleBtn = h('button', {
    class: 'ttl', type: 'button',
    onclick: (e) => { e.stopPropagation(); o.onOpen?.(task); },
    ondblclick: () => o.onQuickToggle?.(task),
  }, task.title || '（无标题）');

  const row = h('div', {
    class: `row${done ? ' done' : ''}${o.selected ? ' selected' : ''}`,
    dataset: { id: String(task.id) },
    onclick: (e) => { if (!e.target.closest('button, .cb')) o.onOpen?.(task); },
  },
    o.draggable ? h('span', { class: 'grip' }, icon('grip')) : null,
    checkbox(done, () => o.onToggle?.(task), { label: done ? '标记为未完成' : '标记为完成' }),
    h('div', { class: 'body' }, titleBtn, meta.children.length ? meta : null),
    h('div', { class: 'row-actions' },
      overdue ? h('button', { title: '已逾期，顺延到明天', onclick: (e) => { e.stopPropagation(); o.onSnooze?.(task); } }, icon('clock')) : null,
      o.onEdit ? h('button', { title: '编辑', onclick: (e) => { e.stopPropagation(); o.onEdit(task); } }, icon('pencil')) : null,
      h('button', { title: '删除', onclick: (e) => { e.stopPropagation(); o.onDelete?.(task); } }, icon('trashSm'))
    )
  );

  if (o.draggable) row.draggable = true;
  return row;
}

/**
 * 待办行
 */
export function todoRow(todo, o = {}) {
  const done = !!todo.done;
  const body = h('div', { class: 'body' });

  const title = h('button', {
    class: 'ttl', type: 'button',
    onclick: () => o.onToggle?.(todo),
    title: done ? '标记为未完成' : '标记为完成',
  }, todo.title || '（无标题）');

  body.append(title);

  const meta = h('div', { class: 'meta' });
  if (todo.note) meta.append(h('span', { class: 'add-hint', style: { whiteSpace: 'pre-wrap' } }, todo.note));
  if (o.showDate) {
    const d = diffDays(todo.todo_date, today());
    const cls = !done && d < 0 ? 'chip due over' : 'chip due';
    meta.append(h('span', { class: cls }, icon('calendar'), humanDate(todo.todo_date)));
  }
  if (todo.repeat_rule) meta.append(repeatChip(todo.repeat_rule));
  if (meta.children.length) body.append(meta);

  const row = h('div', {
    class: `row todo-row${done ? ' done' : ''}`,
    dataset: { id: String(todo.id) },
  },
    o.draggable ? h('span', { class: 'grip' }, icon('grip')) : null,
    checkbox(done, () => o.onToggle?.(todo), { round: true }),
    body,
    h('div', { class: 'row-actions' },
      h('button', { title: '编辑', onclick: (e) => { e.stopPropagation(); o.onEdit?.(todo); } }, icon('pencil')),
      h('button', { title: '删除', onclick: (e) => { e.stopPropagation(); o.onDelete?.(todo); } }, icon('trashSm'))
    )
  );
  if (o.draggable) row.draggable = true;
  return row;
}

export function splitTags(s) {
  return String(s || '').split(/[,，\s]+/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
}