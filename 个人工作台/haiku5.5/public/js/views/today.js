// Today: a dashboard with the day's to-dos, tasks that need attention, and recent notes.

import { h, rebuild } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { getState, subscribe, createTodo, updateTask } from '../core/store.js';
import { reportError } from '../core/feedback.js';
import { NEW_ITEM_EVENT } from '../core/events.js';
import { openTaskDrawer } from '../components/drawer.js';
import { carryCard } from '../components/carry-card.js';
import { todoRow } from '../components/todo-row.js';
import { checkCircle, dueBadge, emptyState, progressRing, statusPill, tagChip } from '../components/ui.js';
import { attentionTasks, carryOverTodos, isTaskOverdue, sortNotes, taskProgress, todosForDay } from '../lib/domain.js';
import { greeting, longDate, relativeTime, todayISO } from '../lib/dates.js';
import { snippet } from '../lib/text.js';

export const todayView = {
  mount(root) {
    const ui = { editingId: null, focusEdit: false };
    const body = h('div', { class: 'page page-today' });
    root.append(body);

    const todoContext = {
      get editingId() {
        return ui.editingId;
      },
      sortable: false,
      group: 'today',
      startEdit(id) {
        ui.editingId = id;
        ui.focusEdit = true;
        draw();
      },
      stopEdit() {
        ui.editingId = null;
      },
      refresh: () => draw(),
    };

    function draw() {
      rebuild(body, () => {
        body.replaceChildren(...renderToday(todoContext));
        if (ui.focusEdit && ui.editingId) {
          ui.focusEdit = false;
          const input = body.querySelector(`[data-focus-key="todo-edit-${ui.editingId}"]`);
          if (input) {
            input.focus();
            input.select();
          }
        }
      });
    }

    const unsubscribe = subscribe(draw);
    const onNew = () => body.querySelector('[data-focus-key="today-add"]')?.focus();
    window.addEventListener(NEW_ITEM_EVENT, onNew);
    draw();

    return {
      destroy() {
        unsubscribe();
        window.removeEventListener(NEW_ITEM_EVENT, onNew);
      },
    };
  },
};

function renderToday(ctx) {
  const state = getState();
  const today = todayISO();
  const todos = todosForDay(state.todos, today);
  const doneCount = todos.filter((todo) => todo.done).length;
  const openCount = todos.length - doneCount;
  const percent = todos.length ? (doneCount / todos.length) * 100 : 0;
  const attention = attentionTasks(state.tasks, today);
  const overdueCount = attention.filter((task) => isTaskOverdue(task, today)).length;
  const inProgress = state.tasks.filter((task) => task.status === 'doing').length;
  const carry = carryOverTodos(state.todos, today);
  const recentNotes = sortNotes(state.notes).slice(0, 4);

  return [
    h(
      'header',
      { class: 'today-hero' },
      h(
        'div',
        { class: 'today-hero-text' },
        h('p', { class: 'eyebrow' }, longDate(today)),
        h('h1', { class: 'hero-title' }, greeting()),
        h('p', { class: 'hero-sub' }, heroSummary(todos.length, openCount, attention.length, overdueCount)),
      ),
      h(
        'div',
        { class: 'stat-row' },
        stat('今日待办', `${doneCount}/${todos.length}`),
        stat('需要关注', String(attention.length), overdueCount ? 'is-warn' : ''),
        stat('进行中', String(inProgress)),
      ),
    ),
    carry.length
      ? carryCard({
          todos: carry,
          today,
          title: '之前没完成的待办',
          subtitle: `共 ${carry.length} 项，来自之前的日子`,
          actionLabel: '全部移到今天',
        })
      : null,
    h(
      'div',
      { class: 'today-grid' },
      todoCard(todos, doneCount, percent, ctx, today),
      attentionCard(attention, today),
    ),
    notesCard(recentNotes),
  ];
}

function heroSummary(total, openCount, attentionCount, overdueCount) {
  if (total === 0 && attentionCount === 0) return '今天还没有安排。在下面的输入框里添加第一项待办。';
  const parts = [];
  if (openCount > 0) parts.push(`还有 ${openCount} 项待办`);
  if (overdueCount > 0) parts.push(`${overdueCount} 个任务已逾期`);
  else if (attentionCount > 0) parts.push(`${attentionCount} 个任务需要关注`);
  return parts.length ? `${parts.join('，')}。` : '今天的待办已全部完成。';
}

const stat = (label, value, tone = '') =>
  h('div', { class: `stat ${tone}`.trim() }, h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label));

async function addTodo(input, date) {
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  try {
    await createTodo({ text, date });
  } catch (err) {
    input.value = text;
    reportError(err);
  }
}

function todoCard(todos, doneCount, percent, ctx, today) {
  return h(
    'section',
    { class: 'card card-todo' },
    h(
      'div',
      { class: 'card-head' },
      h(
        'div',
        null,
        h('h2', null, '今日待办'),
        h('p', { class: 'card-sub' }, todos.length ? `已完成 ${doneCount} / ${todos.length}` : '添加今天要做的小事'),
      ),
      todos.length ? progressRing(percent, { size: 44, stroke: 4 }) : null,
    ),
    h(
      'div',
      { class: 'inline-add' },
      icon('plus', 'icon icon-sm'),
      h('input', {
        type: 'text',
        placeholder: '添加今天要做的事，按回车保存',
        maxlength: 300,
        'aria-label': '添加今日待办',
        'data-focus-key': 'today-add',
        onkeydown: (event) => {
          if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            addTodo(event.target, today);
          }
        },
      }),
    ),
    todos.length ? h('ul', { class: 'todo-list' }, todos.map((todo) => todoRow(todo, ctx))) : null,
  );
}

function attentionCard(tasks, today) {
  const shown = tasks.slice(0, 8);
  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card-head' },
      h(
        'div',
        null,
        h('h2', null, '需要关注的任务'),
        h(
          'p',
          { class: 'card-sub' },
          tasks.length ? `逾期、今天到期或进行中，共 ${tasks.length} 个` : '没有逾期、今天到期或进行中的任务',
        ),
      ),
    ),
    shown.length
      ? h('ul', { class: 'attention-list' }, shown.map((task) => attentionRow(task, today)))
      : emptyState({
          iconName: 'check',
          title: '暂时没有需要处理的任务',
          text: '逾期、今天到期和进行中的任务会出现在这里。',
        }),
    tasks.length > shown.length
      ? h('a', { class: 'card-link', href: '#/tasks' }, `还有 ${tasks.length - shown.length} 个，去任务页查看`)
      : null,
  );
}

function attentionRow(task, today) {
  const progress = taskProgress(task);
  return h(
    'li',
    { class: 'attention-row' },
    checkCircle({
      checked: false,
      label: '标记为已完成',
      onToggle: () => {
        updateTask(task.id, { status: 'done' }).catch(reportError);
      },
    }),
    h(
      'button',
      { type: 'button', class: 'attention-title', onclick: () => openTaskDrawer(task.id) },
      task.title,
    ),
    h(
      'div',
      { class: 'attention-meta' },
      task.status === 'doing' ? statusPill('doing') : null,
      dueBadge(task.dueDate, today),
      progress.total ? h('span', { class: 'mini-count' }, `${progress.done}/${progress.total}`) : null,
      task.project ? h('span', { class: 'project-chip' }, task.project) : null,
    ),
  );
}

function notesCard(notes) {
  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card-head' },
      h(
        'div',
        null,
        h('h2', null, '最近的笔记'),
        h('p', { class: 'card-sub' }, notes.length ? '置顶的笔记排在前面' : '记录想法、会议纪要和资料'),
      ),
      h('a', { class: 'btn btn-ghost btn-sm', href: '#/notes' }, '全部笔记'),
    ),
    notes.length
      ? h('div', { class: 'note-cards' }, notes.map(noteCard))
      : emptyState({
          iconName: 'file-text',
          title: '还没有笔记',
          text: '新建一篇笔记，内容会自动保存。',
          action: h('a', { class: 'btn btn-primary btn-sm', href: '#/notes?new=1' }, icon('plus', 'icon icon-sm'), '新建笔记'),
        }),
  );
}

function noteCard(note) {
  return h(
    'a',
    { class: 'note-card', href: `#/notes/${note.id}` },
    h(
      'div',
      { class: 'note-card-head' },
      h('span', { class: 'note-card-title' }, note.title || '无标题'),
      note.pinned ? icon('pin', 'icon icon-xs pin-icon') : null,
    ),
    h('p', { class: 'note-card-snippet' }, snippet(note.body, 110) || '空白笔记'),
    h(
      'div',
      { class: 'note-card-foot' },
      note.project ? h('span', { class: 'project-chip' }, note.project) : null,
      note.tags.slice(0, 2).map(tagChip),
      h('span', null, relativeTime(note.updatedAt)),
    ),
  );
}
