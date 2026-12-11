// Global search palette (⌘K / Ctrl+K). Searches tasks, to-dos and notes at once.

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { createNote, getState } from '../core/store.js';
import { navigate } from '../core/router.js';
import { registerOverlay, reportError } from '../core/feedback.js';
import { STATUS_LABEL } from '../lib/domain.js';
import { dayLabel } from '../lib/dates.js';
import { matchesTerms, parseTerms, snippet } from '../lib/text.js';

let palette = null;

export function openSearch() {
  if (palette) {
    palette.input.focus();
    return;
  }
  palette = createPalette();
}

function quickActions() {
  return [
    {
      icon: 'check-square',
      title: '新建任务',
      meta: '打开任务页并开始输入标题',
      run: () => navigate('#/tasks?new=1'),
    },
    {
      icon: 'file-text',
      title: '新建笔记',
      meta: '创建一篇空白笔记',
      run: async () => {
        try {
          const note = await createNote({});
          navigate(`#/notes/${note.id}`);
        } catch (err) {
          reportError(err);
        }
      },
    },
    { icon: 'calendar', title: '今天', meta: '今日待办与需要关注的任务', run: () => navigate('#/today') },
    { icon: 'list-checks', title: '待办', meta: '按日期查看每日待办', run: () => navigate('#/todos') },
  ];
}

function buildGroups(query) {
  const state = getState();
  const terms = parseTerms(query);
  if (terms.length === 0) return [{ label: '快速操作', items: quickActions() }];

  const tasks = state.tasks
    .filter((task) => matchesTerms(terms, [task.title, task.description, task.project, ...task.tags]))
    .slice(0, 8)
    .map((task) => ({
      icon: 'check-square',
      title: task.title,
      meta: [STATUS_LABEL[task.status], task.project].filter(Boolean).join(' · '),
      run: () => navigate(`#/tasks/${task.id}`),
    }));

  const todos = state.todos
    .filter((todo) => matchesTerms(terms, [todo.text]))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6)
    .map((todo) => ({
      icon: 'list-checks',
      title: todo.text,
      meta: `${dayLabel(todo.date)} · ${todo.done ? '已完成' : '未完成'}`,
      run: () => navigate(`#/todos/${todo.date}`),
    }));

  const notes = state.notes
    .filter((note) => matchesTerms(terms, [note.title, note.body, note.project, ...note.tags]))
    .slice(0, 8)
    .map((note) => ({
      icon: 'file-text',
      title: note.title || '无标题',
      meta: snippet(note.body, 70) || note.project || '空白笔记',
      run: () => navigate(`#/notes/${note.id}`),
    }));

  return [
    { label: '任务', items: tasks },
    { label: '待办', items: todos },
    { label: '笔记', items: notes },
  ].filter((group) => group.items.length > 0);
}

function createPalette() {
  const previouslyFocused = document.activeElement;
  let entries = [];
  let activeIndex = 0;
  let closed = false;

  const input = h('input', {
    type: 'search',
    class: 'palette-input',
    placeholder: '搜索任务、待办、笔记……',
    'aria-label': '搜索工作台',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const results = h('div', { class: 'palette-results', role: 'listbox', 'aria-label': '搜索结果' });

  const setActive = (index) => {
    activeIndex = index;
    for (const el of results.querySelectorAll('.palette-item')) {
      const on = Number(el.dataset.index) === index;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-selected', String(on));
      if (on) el.scrollIntoView({ block: 'nearest' });
    }
  };

  const run = (entry) => {
    close();
    entry.run();
  };

  const render = () => {
    const groups = buildGroups(input.value);
    entries = groups.flatMap((group) => group.items);
    activeIndex = Math.min(activeIndex, Math.max(0, entries.length - 1));

    if (entries.length === 0) {
      results.replaceChildren(h('div', { class: 'palette-empty' }, '没有找到相关内容'));
      return;
    }

    let index = 0;
    results.replaceChildren(
      ...groups.map((group) =>
        h(
          'div',
          { class: 'palette-group' },
          h('div', { class: 'palette-group-title' }, group.label),
          ...group.items.map((item) => {
            const position = index;
            index += 1;
            return h(
              'button',
              {
                type: 'button',
                class: `palette-item${position === activeIndex ? ' is-active' : ''}`,
                role: 'option',
                'aria-selected': String(position === activeIndex),
                'data-index': position,
                onmousemove: () => {
                  if (activeIndex !== position) setActive(position);
                },
                onclick: () => run(item),
              },
              icon(item.icon, 'icon'),
              h(
                'span',
                { class: 'palette-text' },
                h('span', { class: 'palette-title' }, item.title),
                item.meta ? h('span', { class: 'palette-meta' }, item.meta) : null,
              ),
            );
          }),
        ),
      ),
    );
  };

  input.addEventListener('input', () => {
    activeIndex = 0;
    render();
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(Math.min(activeIndex + 1, Math.max(0, entries.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(Math.max(activeIndex - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (entries[activeIndex]) run(entries[activeIndex]);
    }
  });

  const panel = h(
    'div',
    { class: 'palette', role: 'dialog', 'aria-label': '搜索' },
    h('div', { class: 'palette-head' }, icon('search', 'icon palette-search-icon'), input),
    results,
    h(
      'div',
      { class: 'palette-foot' },
      h('span', null, '↑ ↓ 选择'),
      h('span', null, 'Enter 打开'),
      h('span', null, 'Esc 关闭'),
    ),
  );

  const backdrop = h('div', { class: 'palette-backdrop' }, panel);
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) close();
  });

  const unregister = registerOverlay({ close: () => close() });

  function close() {
    if (closed) return;
    closed = true;
    unregister();
    backdrop.remove();
    palette = null;
    if (previouslyFocused && previouslyFocused.isConnected) previouslyFocused.focus({ preventScroll: true });
  }

  document.body.append(backdrop);
  render();
  input.focus();
  return { input, close };
}
