// Card that lists unfinished to-dos from another day, with a button to move them to a chosen day.

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { moveTodos } from '../core/store.js';
import { reportError, toast } from '../core/feedback.js';
import { dayLabel } from '../lib/dates.js';

export function carryCard({ todos, today, title, subtitle, actionLabel, targetDay = today, showMoreLink = true }) {
  const shown = todos.slice(0, 5);

  const move = async () => {
    try {
      await moveTodos(
        todos.map((todo) => todo.id),
        targetDay,
      );
      toast(`已移到${targetDay === today ? '今天' : '这一天'}：${todos.length} 项`);
    } catch (err) {
      reportError(err);
    }
  };

  return h(
    'section',
    { class: 'card card-notice' },
    h(
      'div',
      { class: 'card-head' },
      h('div', null, h('h2', null, title), h('p', { class: 'card-sub' }, subtitle)),
      h(
        'button',
        { type: 'button', class: 'btn btn-secondary', onclick: move },
        icon('arrow-right', 'icon icon-sm'),
        actionLabel,
      ),
    ),
    h(
      'ul',
      { class: 'carry-list' },
      shown.map((todo) =>
        h(
          'li',
          null,
          h('span', { class: 'carry-date' }, dayLabel(todo.date, today)),
          h('span', { class: 'carry-text' }, todo.text),
        ),
      ),
    ),
    showMoreLink && todos.length > shown.length
      ? h('a', { class: 'card-link', href: '#/todos' }, `还有 ${todos.length - shown.length} 项，去待办页查看`)
      : null,
  );
}
