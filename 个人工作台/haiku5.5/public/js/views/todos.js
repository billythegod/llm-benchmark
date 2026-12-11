// To-dos: one list per calendar day, with carry-over of unfinished items and manual ordering.

import { h, rebuild } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { getState, loadAll, subscribe, createTodo, reorderTodos } from '../core/store.js';
import { navigate } from '../core/router.js';
import { reportError } from '../core/feedback.js';
import { NEW_ITEM_EVENT } from '../core/events.js';
import { makeDropZone } from '../core/sortable.js';
import { carryCard } from '../components/carry-card.js';
import { todoRow } from '../components/todo-row.js';
import { emptyState, progressBar } from '../components/ui.js';
import { carryOverTodos, todosForDay } from '../lib/domain.js';
import { addDays, dayLabel, isISODate, longDate, todayISO } from '../lib/dates.js';

const state = { day: todayISO(), editingId: null, focusEdit: false };

const dayFromRoute = (route) => (route.param && isISODate(route.param) ? route.param : todayISO());

export const todosView = {
  mount(root, route) {
    state.day = dayFromRoute(route);
    state.editingId = null;

    const page = h('div', { class: 'page page-todos' });
    const head = h('div', { class: 'todos-head' });
    const body = h('div', { class: 'todos-body' });
    const addInput = h('input', {
      type: 'text',
      class: 'todo-add',
      placeholder: '添加待办，按回车保存',
      maxlength: 300,
      'aria-label': '添加待办',
      'data-focus-key': 'todo-add',
      onkeydown: (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          addTodo(event.target);
        }
      },
    });

    const todoContext = {
      get editingId() {
        return state.editingId;
      },
      sortable: true,
      group: 'todos',
      startEdit(id) {
        state.editingId = id;
        state.focusEdit = true;
        draw();
      },
      stopEdit() {
        state.editingId = null;
      },
      refresh: () => draw(),
    };

    function draw() {
      const data = getState();
      const today = todayISO();
      const items = todosForDay(data.todos, state.day);
      const doneCount = items.filter((todo) => todo.done).length;
      const percent = items.length ? (doneCount / items.length) * 100 : 0;

      head.replaceChildren(
        h(
          'header',
          { class: 'page-header' },
          h(
            'div',
            { class: 'page-title' },
            h('h1', null, '待办'),
            h('p', { class: 'page-subtitle' }, `${dayLabel(state.day, today)} · ${longDate(state.day)}`),
          ),
          h(
            'div',
            { class: 'page-actions day-nav' },
            h(
              'button',
              { type: 'button', class: 'icon-btn', 'aria-label': '前一天', title: '前一天', onclick: () => go(addDays(state.day, -1)) },
              icon('chevron-left'),
            ),
            h('input', {
              type: 'date',
              class: 'date-input',
              value: state.day,
              'aria-label': '选择日期',
              onchange: (event) => {
                if (isISODate(event.target.value)) go(event.target.value);
              },
            }),
            h(
              'button',
              { type: 'button', class: 'icon-btn', 'aria-label': '后一天', title: '后一天', onclick: () => go(addDays(state.day, 1)) },
              icon('chevron-right'),
            ),
            state.day !== today
              ? h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => go(today) }, '回到今天')
              : null,
          ),
        ),
        h(
          'div',
          { class: 'todo-progress' },
          progressBar(percent),
          h('span', null, items.length ? `已完成 ${doneCount} / ${items.length}` : '这一天还没有待办'),
        ),
      );

      rebuild(body, () => body.replaceChildren(...renderBody(items, today, todoContext)));

      if (state.focusEdit && state.editingId) {
        state.focusEdit = false;
        const input = body.querySelector(`[data-focus-key="todo-edit-${state.editingId}"]`);
        if (input) {
          input.focus();
          input.select();
        }
      }
    }

    page.append(head, h('div', { class: 'todo-add-row' }, icon('plus', 'icon icon-sm'), addInput), body);
    root.append(page);

    const unsubscribe = subscribe(draw);
    const onNew = () => addInput.focus();
    window.addEventListener(NEW_ITEM_EVENT, onNew);
    draw();

    return {
      update(next) {
        const day = dayFromRoute(next);
        if (day !== state.day) {
          state.day = day;
          state.editingId = null;
        }
        draw();
      },
      destroy() {
        unsubscribe();
        window.removeEventListener(NEW_ITEM_EVENT, onNew);
      },
    };
  },
};

function go(day) {
  navigate(day === todayISO() ? '#/todos' : `#/todos/${day}`);
}

async function addTodo(input) {
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  try {
    await createTodo({ text, date: state.day });
  } catch (err) {
    input.value = text;
    reportError(err);
  }
}

function renderBody(items, today, ctx) {
  const parts = [];

  const data = getState();
  if (state.day === today) {
    const carry = carryOverTodos(data.todos, today);
    if (carry.length) {
      parts.push(
        carryCard({
          todos: carry,
          today,
          title: '之前没完成的待办',
          subtitle: `共 ${carry.length} 项，来自之前的日子`,
          actionLabel: '全部移到今天',
        }),
      );
    }
  } else if (state.day < today) {
    const open = items.filter((todo) => !todo.done);
    if (open.length) {
      parts.push(
        carryCard({
          todos: open,
          today,
          title: '这一天还有未完成的待办',
          subtitle: `共 ${open.length} 项，可以移到今天继续处理`,
          actionLabel: '移到今天',
          showMoreLink: false,
        }),
      );
    }
  }

  if (items.length === 0) {
    parts.push(
      emptyState({
        iconName: 'list-checks',
        title: state.day === today ? '今天还没有待办' : '这一天没有待办',
        text: '在上方输入框写下要做的事，回车即可保存。拖动左侧手柄可以调整顺序。',
      }),
    );
    return parts;
  }

  const visibleIds = items.map((todo) => todo.id);
  const list = h('ul', { class: 'todo-list todo-list-page' }, items.map((todo) => todoRow(todo, ctx)));
  const day = state.day;
  makeDropZone(list, {
    key: 'day',
    group: 'todos',
    itemSelector: '.todo-row',
    onDrop: ({ id, index }) => reorder(day, visibleIds, id, index),
  });
  parts.push(list);
  return parts;
}

async function reorder(day, visibleIds, id, index) {
  const order = visibleIds.filter((todoId) => todoId !== id);
  order.splice(Math.min(index, order.length), 0, id);
  try {
    await reorderTodos(day, order);
  } catch (err) {
    reportError(err);
    loadAll().catch(reportError); // show the saved order again
  }
}
