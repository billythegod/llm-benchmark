// One to-do line, shared by the Today page and the To-dos page.

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { makeDraggable } from '../core/sortable.js';
import { deleteTodo, updateTodo } from '../core/store.js';
import { reportError } from '../core/feedback.js';
import { checkCircle } from './ui.js';

export async function setTodoDone(todo, done) {
  try {
    await updateTodo(todo.id, { done });
  } catch (err) {
    reportError(err);
  }
}

export async function removeTodo(todo) {
  try {
    await deleteTodo(todo.id);
  } catch (err) {
    reportError(err);
  }
}

/**
 * ctx = { editingId, startEdit(id), stopEdit(), sortable, group }
 * Double-click or the text itself starts an inline edit. Enter saves, Escape cancels.
 */
export function todoRow(todo, ctx) {
  const editing = ctx.editingId === todo.id;

  const save = (input) => {
    if (ctx.editingId !== todo.id) return;
    const text = input.value.trim();
    ctx.stopEdit();
    if (!text) {
      ctx.refresh();
      return;
    }
    if (text === todo.text) {
      ctx.refresh();
      return;
    }
    updateTodo(todo.id, { text }).catch(reportError);
  };

  const cancel = () => {
    ctx.stopEdit();
    ctx.refresh();
  };

  const textEl = editing
    ? h('input', {
        type: 'text',
        class: 'todo-edit',
        value: todo.text,
        maxlength: 300,
        'aria-label': '编辑待办',
        'data-focus-key': `todo-edit-${todo.id}`,
        onkeydown: (event) => {
          if (event.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            save(event.target);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }
        },
        onblur: (event) => save(event.target),
      })
    : h(
        'button',
        {
          type: 'button',
          class: 'todo-text',
          title: '点击编辑',
          onclick: () => ctx.startEdit(todo.id),
        },
        todo.text,
      );

  const row = h(
    'li',
    { class: `todo-row${todo.done ? ' is-done' : ''}${editing ? ' is-editing' : ''}`, 'data-id': todo.id },
    ctx.sortable && !editing
      ? h('span', { class: 'drag-handle', title: '拖动排序', 'aria-hidden': 'true' }, icon('grip', 'icon icon-sm'))
      : h('span', { class: 'drag-spacer', 'aria-hidden': 'true' }),
    checkCircle({
      checked: todo.done,
      label: todo.done ? '标记为未完成' : '标记为已完成',
      onToggle: (done) => setTodoDone(todo, done),
    }),
    textEl,
    h(
      'button',
      {
        type: 'button',
        class: 'icon-btn row-action',
        'aria-label': '删除待办',
        title: '删除',
        onclick: () => removeTodo(todo),
      },
      icon('trash', 'icon icon-sm'),
    ),
  );

  if (ctx.sortable && !editing) makeDraggable(row, { id: todo.id, group: ctx.group });
  return row;
}
