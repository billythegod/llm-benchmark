// 任务列表页（路由 #/tasks）。
// 地址里的查询参数就是筛选状态，方便从侧边栏的标签、项目直接带着条件跳过来：
//   status=open|todo|doing|done|all   project=<id>|none   tag=<名称>   priority=<值>   sort=due|priority|manual|created
import { h, isTyping } from '../../core/dom.js';
import { addDays, diffDays } from '../../core/dates.js';
import { icon } from '../../core/icons.js';
import { href, navigate } from '../../core/router.js';
import { getState, remove, reorder, restore, sel, subscribe } from '../../core/store.js';
import { button, chip, emptyState, iconButton, page } from '../../core/ui.js';
import { toast } from '../../core/toast.js';
import { cx } from '../../core/util.js';
import { sortable } from '../../core/drag.js';
import { menu } from '../../core/popover.js';
import { confirmDialog } from '../../core/dialog.js';
import { taskComposer } from './composer.js';
import { openTaskDrawer } from './drawer.js';
import { byOrder, byPriority, taskRow } from './row.js';

const STATUS_OPTIONS = [
  { value: 'open', label: '未完成' },
  { value: 'todo', label: '待办' },
  { value: 'doing', label: '进行中' },
  { value: 'done', label: '已完成' },
  { value: 'all', label: '全部' },
];
const PRIORITY_OPTIONS = [
  { value: 'all', label: '全部优先级' },
  { value: 'high', label: '高优先级' },
  { value: 'medium', label: '中优先级' },
  { value: 'low', label: '低优先级' },
  { value: 'none', label: '无优先级' },
];
const SORT_OPTIONS = [
  { value: 'due', label: '按到期时间' },
  { value: 'priority', label: '按优先级' },
  { value: 'manual', label: '手动顺序' },
  { value: 'created', label: '按创建时间' },
];

/** 列表 / 看板切换，看板页也用 */
export function viewSwitch(current, query = {}) {
  const item = (name, iconName, label, path) =>
    h(
      'a',
      { class: cx('view-switch-item', current === name && 'on'), href: href(path, query), 'aria-current': current === name ? 'page' : null },
      icon(iconName, { size: 15 }),
      label,
    );
  return h('div', { class: 'view-switch', role: 'tablist', 'aria-label': '任务视图' }, item('list', 'list', '列表', '/tasks'), item('board', 'kanban', '看板', '/tasks/board'));
}

/** 把地址里的查询参数读成筛选状态；认不出的值回落到默认 */
export function readFilters(ctx) {
  const query = ctx.query;
  const pick = (options, key, fallback) => (options.some((option) => option.value === query.get(key)) ? query.get(key) : fallback);
  return {
    status: pick(STATUS_OPTIONS, 'status', 'open'),
    projectId: query.get('project') || null,
    tag: query.get('tag') || null,
    priority: pick(PRIORITY_OPTIONS, 'priority', 'all'),
    sort: pick(SORT_OPTIONS, 'sort', 'due'),
  };
}

/** 筛选状态里真正有效的条件（用于同步到地址） */
export function filterQuery(filters) {
  return {
    status: filters.status !== 'open' ? filters.status : null,
    project: filters.projectId,
    tag: filters.tag,
    priority: filters.priority !== 'all' ? filters.priority : null,
    sort: filters.sort !== 'due' ? filters.sort : null,
  };
}

/** 当前筛选条件下能看到的项目 id（'none' 表示"无项目"） */
export const defaultProject = (filters) => (filters.projectId && filters.projectId !== 'none' ? filters.projectId : null);

export function mount(root, ctx) {
  let filters = readFilters(ctx);
  let cursorId = null;
  let destroySort = null;
  const offs = [];

  /* ---------- 页头 ---------- */
  const sub = h('div', { class: 'page-sub' });
  const newButton = button('新建任务', {
    icon: 'plus',
    kind: 'primary',
    onClick: () => openTaskDrawer({ defaults: { projectId: defaultProject(filters) } }),
  });
  const head = h(
    'div',
    { class: 'page-head' },
    h('div', { class: 'grow' }, h('h1', { class: 'page-title' }, '任务'), sub),
    h('div', { class: 'page-actions' }, viewSwitch('list'), newButton, iconButton('more-horizontal', { label: '更多操作', onClick: (event) => pageMenu(event.currentTarget) })),
  );

  function pageMenu(anchor) {
    const done = getState().tasks.filter((task) => !task.deletedAt && task.status === 'done');
    const filtered = Boolean(filters.projectId || filters.tag || filters.priority !== 'all' || filters.status !== 'open' || filters.sort !== 'due');
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        { label: done.length ? `清除已完成的任务（${done.length}）` : '没有已完成的任务', icon: 'circle-check', disabled: !done.length, onClick: clearCompleted },
        { label: '清除筛选条件', icon: 'x', disabled: !filtered, onClick: clearFilters },
      ],
    });
  }

  async function clearCompleted() {
    const tasks = getState().tasks.filter((task) => !task.deletedAt && task.status === 'done');
    const ok = await confirmDialog({
      title: `清除 ${tasks.length} 个已完成的任务？`,
      message: '它们会移入回收站，需要的话可以再恢复。',
      confirmText: '移入回收站',
    });
    if (!ok) return;
    const ids = tasks.map((task) => task.id);
    for (const id of ids) await remove('tasks', id).catch(() => {});
    toast.undo(`已把 ${ids.length} 个已完成任务移入回收站`, () => ids.forEach((id) => restore('tasks', id).catch(() => {})));
  }

  function clearFilters() {
    filters = { ...filters, status: 'open', projectId: null, tag: null, priority: 'all', sort: 'due' };
    syncUrl();
    render();
  }

  /* ---------- 工具条 ---------- */
  const search = h('input', { class: 'input', type: 'search', placeholder: '搜索任务…', 'aria-label': '搜索任务' });
  const clearSearch = h('button', { class: 'search-clear hidden', type: 'button', 'aria-label': '清除搜索', onClick: () => { search.value = ''; onSearch(''); } }, icon('x', { size: 14 }));
  search.addEventListener('input', () => onSearch(search.value));
  function onSearch(text) {
    clearSearch.classList.toggle('hidden', !text);
    cursorId = null;
    render();
  }

  const statusChips = STATUS_OPTIONS.map((option) => chip({ label: option.label, onClick: () => setFilter('status', option.value) }));
  const priorityButton = h('button', { class: 'chip filter-button', type: 'button', onClick: (event) => pickMenu(event.currentTarget, 'priority', PRIORITY_OPTIONS, '优先级') });
  const projectButton = h('button', { class: 'chip filter-button', type: 'button', onClick: (event) => projectMenu(event.currentTarget) });
  const sortButton = h('button', { class: 'chip filter-button', type: 'button', onClick: (event) => pickMenu(event.currentTarget, 'sort', SORT_OPTIONS, '排序') });
  const tagFilter = h('span', { class: 'filter-tag hidden' });

  function pickMenu(anchor, key, options, title) {
    menu({
      anchor,
      placement: 'bottom-start',
      minWidth: 0,
      items: [{ type: 'label', label: title }, ...options.map((option) => ({ label: option.label, checked: filters[key] === option.value, onClick: () => setFilter(key, option.value) }))],
    });
  }

  function projectMenu(anchor) {
    const projects = sel.activeProjects(getState());
    menu({
      anchor,
      placement: 'bottom-start',
      minWidth: 0,
      items: [
        { type: 'label', label: '项目' },
        { label: '全部项目', checked: !filters.projectId, onClick: () => setFilter('projectId', null) },
        { label: '无项目', checked: filters.projectId === 'none', onClick: () => setFilter('projectId', 'none') },
        ...(projects.length ? [{ type: 'separator' }] : []),
        ...projects.map((project) => ({
          label: project.name,
          icon: h('i', { class: 'dot', style: { '--dot': `var(--pc-${project.color || 'slate'})` } }),
          checked: filters.projectId === project.id,
          onClick: () => setFilter('projectId', project.id),
        })),
      ],
    });
  }

  function setFilter(key, value) {
    filters = { ...filters, [key]: value };
    cursorId = null;
    syncUrl();
    render();
  }

  function syncUrl() {
    history.replaceState(null, '', href('/tasks', filterQuery(filters)));
  }

  const toolbar = h(
    'div',
    { class: 'tasks-toolbar' },
    h('div', { class: 'search tasks-search' }, icon('search'), search, clearSearch),
    h('div', { class: 'tasks-filters' }, ...statusChips.map((item) => item.el), priorityButton, projectButton, tagFilter),
    sortButton,
  );

  function paintToolbar() {
    STATUS_OPTIONS.forEach((option, index) => statusChips[index].set(filters.status === option.value));
    priorityButton.replaceChildren(icon('flag', { size: 14 }), PRIORITY_OPTIONS.find((option) => option.value === filters.priority).label, icon('chevron-down', { size: 13 }));
    priorityButton.classList.toggle('on', filters.priority !== 'all');
    const project = filters.projectId && filters.projectId !== 'none' ? getState().projects.find((item) => item.id === filters.projectId) : null;
    projectButton.replaceChildren(
      project ? h('i', { class: 'dot', style: { '--dot': `var(--pc-${project.color || 'slate'})` } }) : icon('folder', { size: 14 }),
      project?.name ?? (filters.projectId === 'none' ? '无项目' : '全部项目'),
      icon('chevron-down', { size: 13 }),
    );
    projectButton.classList.toggle('on', Boolean(filters.projectId));
    sortButton.replaceChildren(icon('arrow-up-down', { size: 14 }), SORT_OPTIONS.find((option) => option.value === filters.sort).label, icon('chevron-down', { size: 13 }));
    sortButton.classList.toggle('on', filters.sort !== 'due');
    const hasTag = Boolean(filters.tag);
    tagFilter.classList.toggle('hidden', !hasTag);
    tagFilter.replaceChildren(
      icon('hash', { size: 13 }),
      filters.tag ?? '',
      hasTag ? h('button', { class: 'filter-tag-remove', type: 'button', 'aria-label': '取消标签筛选', onClick: () => setFilter('tag', null) }, icon('x', { size: 12 })) : null,
    );
  }

  /* ---------- 列表 ---------- */
  const composer = taskComposer({ projectId: defaultProject(filters) });
  const listArea = h('div', { class: 'tasks-list' });
  const emptyBox = h('div', { class: 'tasks-empty hidden' });

  function visible() {
    const text = search.value.trim().toLowerCase();
    return getState().tasks.filter((task) => {
      if (task.deletedAt) return false;
      if (filters.status === 'open' ? task.status === 'done' : filters.status !== 'all' && task.status !== filters.status) return false;
      if (filters.projectId && (filters.projectId === 'none' ? Boolean(task.projectId) : task.projectId !== filters.projectId)) return false;
      if (filters.tag && !(task.tags ?? []).includes(filters.tag)) return false;
      if (filters.priority !== 'all' && (task.priority ?? 'none') !== filters.priority) return false;
      if (text && ![task.title, task.desc, ...(task.tags ?? [])].some((field) => (field ?? '').toLowerCase().includes(text))) return false;
      return true;
    });
  }

  function groups() {
    const list = visible();
    const today = getState().today;
    const byDue = (a, b) => (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31') || byPriority(a, b) || byOrder(a, b);
    if (filters.sort === 'priority') {
      return ['high', 'medium', 'low', 'none']
        .map((priority) => ({ key: priority, title: PRIORITY_OPTIONS.find((option) => option.value === priority).label, tone: priority === 'high' ? 'danger' : priority === 'medium' ? 'warning' : '', items: list.filter((task) => (task.priority ?? 'none') === priority).sort(byOrder) }))
        .filter((group) => group.items.length);
    }
    if (filters.sort === 'manual') return [{ key: 'manual', title: '手动顺序', items: [...list].sort(byOrder) }];
    if (filters.sort === 'created') return [{ key: 'created', title: '全部任务', items: [...list].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')) }];
    if (filters.status === 'done') return [{ key: 'done', title: '已完成', items: [...list].sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')) }];
    const tomorrow = addDays(today, 1);
    return [
      { key: 'overdue', title: '已逾期', tone: 'danger', items: list.filter((task) => task.due && task.due < today).sort(byDue) },
      { key: 'today', title: '今天', tone: 'warning', items: list.filter((task) => task.due === today).sort(byPriority) },
      { key: 'tomorrow', title: '明天', items: list.filter((task) => task.due === tomorrow).sort(byPriority) },
      { key: 'week', title: '未来 7 天', items: list.filter((task) => task.due && task.due > tomorrow && diffDays(task.due, today) < 7).sort(byDue) },
      { key: 'later', title: '更晚', items: list.filter((task) => task.due && diffDays(task.due, today) >= 7).sort(byDue) },
      { key: 'none', title: '没有日期', items: list.filter((task) => !task.due).sort(byPriority) },
    ].filter((group) => group.items.length);
  }

  function render() {
    const state = getState();
    const open = state.tasks.filter((task) => !task.deletedAt && task.status !== 'done');
    const dueSoon = open.filter((task) => task.due && task.due <= state.today).length;
    sub.textContent = `未完成 ${open.length} · 今天及之前到期 ${dueSoon}`;
    paintToolbar();
    composer.setDefaults({ projectId: defaultProject(filters) });

    destroySort?.();
    destroySort = null;
    const parts = groups();
    const manual = filters.sort === 'manual';
    const cards = [];
    listArea.replaceChildren(
      ...parts.map((group) => {
        const card = h('div', { class: 'list-card' });
        card.append(...group.items.map((task) => taskRow(task, { draggable: manual, showProject: !filters.projectId })));
        if (manual) cards.push(card);
        return h(
          'section',
          { class: 'section tasks-group' },
          h(
            'div',
            { class: cx('section-head', group.tone && `is-${group.tone}`) },
            h('div', { class: 'section-title' }, group.tone === 'danger' ? icon('alert-circle', { size: 15 }) : null, group.title, h('span', { class: 'section-count' }, String(group.items.length))),
            manual ? h('span', { class: 'tiny muted' }, '拖动行首的手柄排序') : null,
          ),
          card,
        );
      }),
    );
    if (cards.length) {
      const destroyers = cards.map((card) =>
        sortable(card, {
          itemSelector: '.task-row',
          handleSelector: '.grip',
          onDrop: ({ item, to, before }) => {
            // drag.js 在回调前把界面恢复了原样，所以新顺序要用 before 算出来
            const ids = [...to.querySelectorAll('.task-row')].map((node) => node.dataset.id);
            const id = item.dataset.id;
            const rest = ids.filter((value) => value !== id);
            rest.splice(before ? rest.indexOf(before.dataset.id) : rest.length, 0, id);
            reorder('tasks', rest).catch(() => {});
          },
        }),
      );
      destroySort = () => destroyers.forEach((destroy) => destroy());
    }

    // 空状态：完全没有任务，还是只是筛不出东西
    const anyTasks = state.tasks.some((task) => !task.deletedAt);
    const filtered = Boolean(filters.projectId || filters.tag || filters.priority !== 'all' || filters.status !== 'open' || search.value.trim());
    emptyBox.classList.toggle('hidden', parts.length > 0);
    if (!parts.length) {
      emptyBox.replaceChildren(
        anyTasks || filtered
          ? emptyState({ icon: 'search', title: '没有符合条件的任务', text: '换个条件试试，或者清除筛选。', action: button('清除筛选', { onClick: () => { search.value = ''; clearFilters(); } }) })
          : emptyState({ icon: 'check-square', title: '还没有任务', text: '在上面输入一行就能创建，试试：交周报 #工作 !高 ^明天' }),
      );
    }
  }

  /* ---------- 键盘：上下选择，行内回车打开、空格切换完成 ---------- */
  function onKeydown(event) {
    if (event.isComposing || isTyping(event.target)) return;
    const rows = [...listArea.querySelectorAll('.task-row')];
    if (!rows.length) return;
    const index = rows.findIndex((row) => row.dataset.id === cursorId);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = index < 0 ? (step > 0 ? rows[0] : rows[rows.length - 1]) : rows[(index + step + rows.length) % rows.length];
      cursorId = next.dataset.id;
      next.focus();
    } else if (event.key === 'Escape' && index >= 0) {
      rows[index].blur();
      cursorId = null;
    }
  }

  const main = page({ cls: 'tasks-page' }, head, toolbar, composer.el, listArea, emptyBox);
  main.addEventListener('keydown', onKeydown);
  root.append(main);

  offs.push(subscribe([() => getState().tasks, () => getState().projects], render));
  render();

  return {
    // 地址参数变了（比如从侧边栏点了标签）：按新的条件重新筛选
    update(next) {
      const latest = readFilters(next);
      if (JSON.stringify(latest) !== JSON.stringify(filters)) {
        filters = latest;
        cursorId = null;
      }
      render();
    },
    unmount() {
      for (const off of offs) off();
      destroySort?.();
    },
  };
}
