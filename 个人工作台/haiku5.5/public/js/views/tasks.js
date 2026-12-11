// Tasks: a kanban board or a list, with filters and quick add.

import { h, rebuild } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { getState, loadAll, subscribe, createTask, reorderTasks, updateTask } from '../core/store.js';
import { getPrefs, setPref } from '../core/prefs.js';
import { reportError } from '../core/feedback.js';
import { NEW_ITEM_EVENT } from '../core/events.js';
import { makeDraggable, makeDropZone } from '../core/sortable.js';
import { closeTaskDrawer, openTaskDrawer } from '../components/drawer.js';
import { checkCircle, dueBadge, emptyState, priorityTag, progressBar, segmented, statusPill, tagChip } from '../components/ui.js';
import { PRIORITY_LABEL, STATUS_LABEL, STATUS_ORDER, compareTasks, isTaskOverdue, taskProgress } from '../lib/domain.js';
import { todayISO } from '../lib/dates.js';
import { matchesTerms, parseTerms } from '../lib/text.js';

// Filters survive navigation within the session. Only the project comes from the URL.
const filters = { query: '', project: '', priority: '' };

const allProjects = (tasks) => [...new Set(tasks.map((task) => task.project).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

function applyRoute(route) {
  if (route.query.has('project')) {
    filters.project = route.query.get('project');
  } else if (!route.param) {
    // A plain visit to #/tasks shows every project. Opening one task keeps the current filter.
    filters.project = '';
  }
}

function matchesFilters(task) {
  if (filters.project && task.project !== filters.project) return false;
  if (filters.priority && task.priority !== filters.priority) return false;
  return matchesTerms(parseTerms(filters.query), [task.title, task.description, task.project, ...task.tags]);
}

export const tasksView = {
  mount(root, route) {
    applyRoute(route);
    const page = h('div', { class: 'page page-tasks' });
    const summary = h('p', { class: 'page-subtitle' });
    const viewSlot = h('div', { class: 'toolbar-slot' });
    const projectSlot = h('div', { class: 'toolbar-slot' });
    const body = h('div', { class: 'tasks-body' });
    let projectKey = '';

    const searchInput = h('input', {
      type: 'search',
      class: 'search-field',
      placeholder: '搜索标题、描述、标签、项目',
      'aria-label': '搜索任务',
      value: filters.query,
      'data-focus-key': 'task-search',
      oninput: (event) => {
        filters.query = event.target.value;
        draw();
      },
    });

    const priorityInput = h(
      'select',
      {
        class: 'select',
        'aria-label': '按优先级筛选',
        onchange: (event) => {
          filters.priority = event.target.value;
          draw();
        },
      },
      h('option', { value: '', selected: !filters.priority }, '所有优先级'),
      ['high', 'medium', 'low', 'none'].map((key) =>
        h('option', { value: key, selected: filters.priority === key }, `优先级：${PRIORITY_LABEL[key]}`),
      ),
    );

    const doneInput = h('input', {
      type: 'checkbox',
      checked: getPrefs().showDone,
      onchange: (event) => {
        setPref('showDone', event.target.checked);
        draw();
      },
    });
    const doneSwitch = h(
      'label',
      { class: 'switch' },
      doneInput,
      h('span', { class: 'switch-track', 'aria-hidden': 'true' }),
      h('span', null, '显示已完成'),
    );

    const quickInput = h('input', {
      type: 'text',
      class: 'quick-input',
      placeholder: '输入任务标题，按回车创建（已选项目时自动归入该项目）',
      maxlength: 200,
      'aria-label': '快速创建任务',
      'data-focus-key': 'task-add',
      onkeydown: (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          quickAdd(event.target);
        }
      },
    });

    const renderViewToggle = () => {
      viewSlot.replaceChildren(
        segmented({
          label: '视图方式',
          value: getPrefs().taskView,
          options: [
            { value: 'board', label: '看板', icon: 'columns' },
            { value: 'list', label: '列表', icon: 'rows' },
          ],
          onChange: (value) => {
            setPref('taskView', value);
            renderViewToggle();
            draw();
          },
        }),
      );
    };

    const renderProjectSelect = () => {
      const names = allProjects(getState().tasks);
      if (filters.project && !names.includes(filters.project)) filters.project = '';
      const key = `${names.join('\u0001')}\u0002${filters.project}`;
      if (key === projectKey) return;
      projectKey = key;
      rebuild(projectSlot, () =>
        projectSlot.replaceChildren(
          h(
            'select',
            {
              class: 'select',
              'aria-label': '按项目筛选',
              'data-focus-key': 'task-project',
              onchange: (event) => {
                filters.project = event.target.value;
                draw();
              },
            },
            h('option', { value: '', selected: !filters.project }, '所有项目'),
            names.map((name) => h('option', { value: name, selected: filters.project === name }, name)),
          ),
        ),
      );
    };

    const syncControls = () => {
      searchInput.value = filters.query;
      priorityInput.value = filters.priority;
    };

    const reset = () => {
      filters.query = '';
      filters.project = '';
      filters.priority = '';
      syncControls();
      draw();
    };

    const ctx = { draw, reset };

    function draw() {
      renderProjectSelect();
      doneInput.checked = getPrefs().showDone;
      const tasks = getState().tasks;
      const counts = STATUS_ORDER.map((status) => tasks.filter((task) => task.status === status).length);
      summary.textContent = `${counts[1]} 个进行中 · ${counts[0]} 个待开始 · ${counts[2]} 个已完成`;
      rebuild(body, () => body.replaceChildren(...renderBody(ctx)));
    }

    page.append(
      h(
        'header',
        { class: 'page-header' },
        h('div', { class: 'page-title' }, h('h1', null, '任务'), summary),
        h(
          'div',
          { class: 'page-actions' },
          viewSlot,
          h(
            'button',
            { type: 'button', class: 'btn btn-primary', onclick: () => quickInput.focus() },
            icon('plus', 'icon icon-sm'),
            '新建任务',
          ),
        ),
      ),
      h(
        'div',
        { class: 'toolbar' },
        h('div', { class: 'search-wrap' }, icon('search', 'icon icon-sm search-icon'), searchInput),
        projectSlot,
        priorityInput,
        doneSwitch,
      ),
      h('div', { class: 'quick-add' }, icon('plus', 'icon icon-sm'), quickInput),
      body,
    );
    root.append(page);

    renderViewToggle();
    const unsubscribe = subscribe(draw);
    const onNew = () => quickInput.focus();
    window.addEventListener(NEW_ITEM_EVENT, onNew);
    draw();
    if (route.query.has('new')) quickInput.focus();
    if (route.param) openTaskDrawer(route.param);

    return {
      update(next) {
        applyRoute(next);
        syncControls();
        draw();
        if (next.query.has('new')) quickInput.focus();
        if (next.param) openTaskDrawer(next.param);
      },
      destroy() {
        unsubscribe();
        window.removeEventListener(NEW_ITEM_EVENT, onNew);
        closeTaskDrawer();
      },
    };
  },
};

async function quickAdd(input) {
  const title = input.value.trim();
  if (!title) return;
  input.value = '';
  try {
    await createTask(filters.project ? { title, project: filters.project } : { title });
  } catch (err) {
    input.value = title;
    reportError(err);
  }
}

function setStatus(taskId, status) {
  updateTask(taskId, { status }).catch(reportError);
}

function renderBody(ctx) {
  const tasks = getState().tasks;
  const today = todayISO();
  const visible = tasks.filter(matchesFilters);

  if (tasks.length > 0 && visible.length === 0) {
    return [
      emptyState({
        iconName: 'search',
        title: '没有符合条件的任务',
        text: '换个关键词，或者清除筛选条件。',
        action: h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: ctx.reset }, '清除筛选'),
      }),
    ];
  }

  if (getPrefs().taskView === 'list') {
    if (tasks.length === 0) {
      return [
        emptyState({
          iconName: 'check-square',
          title: '还没有任务',
          text: '在上方输入任务标题，按回车就能创建。任务可以设置优先级、截止日期、项目、标签和检查项。',
        }),
      ];
    }
    return [renderList(visible, today, ctx)];
  }

  // The board also shows its three empty columns, so a new user sees the workflow before the first task.
  return [renderBoard(visible, today, ctx)];
}

const EMPTY_COLUMN_HINT = {
  todo: '新任务先放在这里，也可以拖到这里',
  doing: '把任务拖到这里，表示正在处理',
  done: '完成的任务会放在这里',
};

function renderBoard(tasks, today, ctx) {
  const showDone = getPrefs().showDone;
  return h(
    'div',
    { class: 'board' },
    STATUS_ORDER.map((status) => {
      const list = tasks.filter((task) => task.status === status).sort((a, b) => a.position - b.position);
      const visibleIds = list.map((task) => task.id);
      const collapsed = status === 'done' && !showDone;

      let content;
      if (collapsed) {
        content = h(
          'button',
          {
            type: 'button',
            class: 'collapsed-btn',
            onclick: () => {
              setPref('showDone', true);
              ctx.draw();
            },
          },
          `已完成 ${list.length} 项，点击展开`,
        );
      } else if (list.length === 0) {
        content = h('p', { class: 'column-empty' }, EMPTY_COLUMN_HINT[status]);
      } else {
        content = list.map((task) => taskCard(task, today));
      }
      const zone = h('div', { class: `column-body${collapsed ? ' is-collapsed' : ''}` }, content);
      makeDropZone(zone, {
        key: status,
        group: 'tasks',
        itemSelector: '.task-card',
        onDrop: (drop) => moveCard(drop, visibleIds),
      });

      return h(
        'section',
        { class: `column column-${status}` },
        h(
          'header',
          { class: 'column-head' },
          h('span', { class: `status-dot status-${status}`, 'aria-hidden': 'true' }),
          h('h2', { class: 'column-title' }, STATUS_LABEL[status]),
          h('span', { class: 'column-count' }, String(list.length)),
        ),
        zone,
      );
    }),
  );
}

async function moveCard({ id, toKey, index }, visibleIds) {
  const order = visibleIds.filter((taskId) => taskId !== id);
  order.splice(Math.min(index, order.length), 0, id);
  try {
    await reorderTasks(toKey, order);
  } catch (err) {
    reportError(err);
    loadAll().catch(reportError); // show the saved order again
  }
}

function taskCard(task, today) {
  const progress = taskProgress(task);
  const done = task.status === 'done';
  const card = h(
    'article',
    {
      class: `task-card${isTaskOverdue(task, today) ? ' is-overdue' : ''}`,
      'data-id': task.id,
      tabindex: '0',
      role: 'button',
      'aria-label': `任务：${task.title}`,
      onclick: () => openTaskDrawer(task.id),
      onkeydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openTaskDrawer(task.id);
        }
      },
    },
    h(
      'div',
      { class: 'task-card-top' },
      priorityTag(task.priority),
      task.project ? h('span', { class: 'project-chip' }, task.project) : null,
    ),
    h('h3', { class: 'task-card-title' }, task.title),
    task.tags.length ? h('div', { class: 'tag-row' }, task.tags.slice(0, 3).map((tag) => tagChip(tag))) : null,
    h(
      'div',
      { class: 'task-card-foot' },
      dueBadge(task.dueDate, today, done),
      progress.total
        ? h(
            'div',
            { class: 'mini-progress', title: `检查项 ${progress.done}/${progress.total}` },
            progressBar((progress.done / progress.total) * 100),
            h('span', null, `${progress.done}/${progress.total}`),
          )
        : null,
    ),
  );
  makeDraggable(card, { id: task.id, group: 'tasks' });
  return card;
}

function renderList(tasks, today, ctx) {
  const showDone = getPrefs().showDone;
  return h(
    'div',
    { class: 'task-list' },
    STATUS_ORDER.map((status) => {
      const list = tasks.filter((task) => task.status === status).sort(compareTasks);
      const collapsed = status === 'done' && !showDone;
      return h(
        'section',
        { class: 'list-group' },
        h(
          'header',
          { class: 'list-head' },
          h('span', { class: `status-dot status-${status}`, 'aria-hidden': 'true' }),
          h('h2', null, STATUS_LABEL[status]),
          h('span', { class: 'column-count' }, String(list.length)),
          status === 'done' && list.length
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'link-btn',
                  onclick: () => {
                    setPref('showDone', !showDone);
                    ctx.draw();
                  },
                },
                showDone ? '收起' : '展开',
              )
            : null,
        ),
        collapsed
          ? null
          : list.length
            ? h('div', { class: 'list-rows' }, list.map((task) => taskRow(task, today)))
            : h('p', { class: 'list-empty' }, '这里还没有任务'),
      );
    }),
  );
}

function taskRow(task, today) {
  const progress = taskProgress(task);
  const done = task.status === 'done';
  return h(
    'div',
    { class: `task-row${done ? ' is-done' : ''}`, 'data-id': task.id },
    checkCircle({
      checked: done,
      label: done ? '标记为未完成' : '标记为已完成',
      onToggle: (checked) => setStatus(task.id, checked ? 'done' : 'todo'),
    }),
    h(
      'button',
      { type: 'button', class: 'task-row-main', onclick: () => openTaskDrawer(task.id) },
      h('span', { class: 'task-row-title' }, task.title),
      h(
        'span',
        { class: 'task-row-sub' },
        task.project ? h('span', { class: 'project-chip' }, task.project) : null,
        task.tags.slice(0, 3).map((tag) => tagChip(tag)),
      ),
    ),
    h(
      'div',
      { class: 'task-row-meta' },
      done ? null : statusPill(task.status),
      priorityTag(task.priority),
      dueBadge(task.dueDate, today, done),
      progress.total ? h('span', { class: 'mini-count' }, `${progress.done}/${progress.total}`) : null,
    ),
  );
}
