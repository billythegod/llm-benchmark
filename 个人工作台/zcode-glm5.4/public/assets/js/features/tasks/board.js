// 看板（路由 #/tasks/board）：待办 / 进行中 / 已完成三列，卡片可以在列内排序，也可以拖到别的列。
// 地址里的查询参数沿用任务列表的筛选条件：project=<id>|none   tag=<名称>   priority=<值>
// （status 参数在这里不起作用：三列总是都显示，只是原样留在地址里，切回列表时还能用）
import { h, on } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { href } from '../../core/router.js';
import { getState, reorder, sel, subscribe, update } from '../../core/store.js';
import { button, dueLabel, emptyState, page, tagEl } from '../../core/ui.js';
import { sortable } from '../../core/drag.js';
import { menu } from '../../core/popover.js';
import { cx } from '../../core/util.js';
import { taskComposer } from './composer.js';
import { openTaskDrawer } from './drawer.js';
import { PRIORITY_NAME, byOrder, taskMenu } from './row.js';
import { defaultProject, filterQuery, readFilters, viewSwitch } from './tasks.js';

const COLUMNS = [
  { status: 'todo', label: '待办' },
  { status: 'doing', label: '进行中' },
  { status: 'done', label: '已完成' },
];
const PRIORITY_OPTIONS = [
  { value: 'all', label: '全部优先级' },
  { value: 'high', label: '高优先级' },
  { value: 'medium', label: '中优先级' },
  { value: 'low', label: '低优先级' },
  { value: 'none', label: '无优先级' },
];
const dotOf = (color) => h('i', { class: 'dot', style: { '--dot': `var(--pc-${color || 'slate'})` } });
// 未完成的两列按手动顺序（order 相同的按创建时间先后）；已完成的一列最近完成的在最上面
const byManual = (a, b) => byOrder(a, b) || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
const byCompleted = (a, b) => String(b.completedAt ?? '').localeCompare(String(a.completedAt ?? '')) || byManual(a, b);

export function mount(root, ctx) {
  let filters = readFilters(ctx);
  let destroyers = []; // 三个列身上登记的拖拽，重画列表前先卸掉
  let composer = null; // 当前展开着的列内录入框
  let collapseTimer = 0;
  const offs = [];

  /* ---------- 页头与筛选 ---------- */
  const sub = h('div', { class: 'page-sub' });
  const switchBox = h('div');
  const priorityButton = h('button', { class: 'chip filter-button', type: 'button', onClick: (event) => pickMenu(event.currentTarget, 'priority', PRIORITY_OPTIONS, '优先级') });
  const projectButton = h('button', { class: 'chip filter-button', type: 'button', onClick: (event) => projectMenu(event.currentTarget) });
  const tagFilter = h('span', { class: 'filter-tag hidden' });
  const newButton = button('新建任务', { icon: 'plus', kind: 'primary', onClick: () => openTaskDrawer({ defaults: { projectId: defaultProject(filters) } }) });
  const head = h(
    'div',
    { class: 'page-head board-head' },
    h('div', { class: 'grow' }, h('h1', { class: 'page-title' }, '看板'), sub),
    h('div', { class: 'page-actions' }, switchBox, priorityButton, projectButton, tagFilter, newButton),
  );

  function setFilter(key, value) {
    filters = { ...filters, [key]: value };
    syncUrl();
    render();
  }

  function clearFilters() {
    filters = { ...filters, status: 'open', projectId: null, tag: null, priority: 'all', sort: 'due' };
    syncUrl();
    render();
  }

  // 筛选状态同步到地址：在列表和看板之间切换、或者刷新页面时条件都还在
  function syncUrl() {
    history.replaceState(null, '', href('/tasks/board', filterQuery(filters)));
  }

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
          icon: dotOf(project.color),
          checked: filters.projectId === project.id,
          onClick: () => setFilter('projectId', project.id),
        })),
      ],
    });
  }

  function paintFilters() {
    // 切换控件里的「列表」带着当前的筛选条件
    switchBox.replaceChildren(viewSwitch('board', filterQuery(filters)));
    priorityButton.replaceChildren(
      icon('flag', { size: 14 }),
      PRIORITY_OPTIONS.find((option) => option.value === filters.priority).label,
      icon('chevron-down', { size: 13 }),
    );
    priorityButton.classList.toggle('on', filters.priority !== 'all');
    const project = filters.projectId && filters.projectId !== 'none' ? getState().projects.find((item) => item.id === filters.projectId) : null;
    projectButton.replaceChildren(
      project ? dotOf(project.color) : icon('folder', { size: 14 }),
      project?.name ?? (filters.projectId === 'none' ? '无项目' : '全部项目'),
      icon('chevron-down', { size: 13 }),
    );
    projectButton.classList.toggle('on', Boolean(filters.projectId));
    const hasTag = Boolean(filters.tag);
    tagFilter.classList.toggle('hidden', !hasTag);
    const parts = [icon('hash', { size: 13 }), filters.tag ?? ''];
    if (hasTag) {
      parts.push(h('button', { class: 'filter-tag-remove', type: 'button', 'aria-label': '取消标签筛选', onClick: () => setFilter('tag', null) }, icon('x', { size: 12 })));
    }
    tagFilter.replaceChildren(...parts);
  }

  /* ---------- 三列 ---------- */
  const columns = COLUMNS.map((column) => {
    const count = h('span', { class: 'badge board-count tnum' }, '0');
    // sortable 的 onDrop 拿到的 to 是这个列身元素，所以状态要标在它身上
    const list = h('div', { class: 'board-list', dataset: { status: column.status } });
    const add = h('button', { class: 'board-add', type: 'button', onClick: () => openComposer(column.status) }, icon('plus', { size: 15 }), '添加任务');
    const slot = h('div', { class: 'board-composer hidden' });
    const el = h(
      'section',
      { class: 'board-column', dataset: { status: column.status }, 'aria-label': column.label },
      h('header', { class: 'board-column-head' }, h('i', { class: 'board-dot', 'aria-hidden': 'true' }), h('span', { class: 'board-column-title' }, column.label), count),
      list,
      h('div', { class: 'board-foot' }, add, slot),
    );
    return { ...column, el, count, list, add, slot };
  });

  /* ---------- 列底的快速录入 ---------- */
  function openComposer(status) {
    const owner = columns.find((column) => column.status === status);
    // 同一时刻只展开一列
    hideComposer();
    composer = taskComposer({
      projectId: defaultProject(filters),
      placeholder: status === 'done' ? '添加已完成的任务，回车保存' : '添加任务，回车保存',
      // 新建的任务默认是待办：在哪一列录入，就归到哪一列
      onCreated: (task) => {
        if (task.status !== status) update('tasks', task.id, { status }).catch(() => {});
      },
    });
    composer.owner = owner;
    composer.el.addEventListener('focusout', scheduleCollapse);
    owner.slot.append(composer.el);
    owner.slot.classList.remove('hidden');
    owner.add.classList.add('hidden');
    composer.focus();
  }

  function hideComposer() {
    clearTimeout(collapseTimer);
    if (composer) {
      composer.el.remove();
      composer.owner.slot.classList.add('hidden');
      composer.owner.add.classList.remove('hidden');
    }
    composer = null;
  }

  // 焦点离开了录入框：输入框还是空的就收起。焦点挪到它自己的语法按钮上、或者有菜单开着时先不动
  function scheduleCollapse() {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => {
      if (!composer) return;
      const popoverOpen = Boolean(document.querySelector('#popover-root .popover'));
      if (composer.el.contains(document.activeElement) || popoverOpen) return;
      if (composer.el.querySelector('.composer-input').value.trim()) return;
      hideComposer();
    }, 120);
  }

  // 有的浏览器点页面空白处不会让输入框失焦，所以点到录入框外面也算离开
  offs.push(
    on(
      document,
      'pointerdown',
      (event) => {
        if (!composer || composer.el.contains(event.target) || event.target.closest?.('#popover-root')) return;
        scheduleCollapse();
      },
      true,
    ),
  );

  /* ---------- 筛选、卡片 ---------- */
  function visible() {
    return getState().tasks.filter((task) => {
      if (task.deletedAt) return false;
      if (filters.projectId && (filters.projectId === 'none' ? Boolean(task.projectId) : task.projectId !== filters.projectId)) return false;
      if (filters.tag && !(task.tags ?? []).includes(filters.tag)) return false;
      if (filters.priority !== 'all' && (task.priority ?? 'none') !== filters.priority) return false;
      return true;
    });
  }

  function card(task) {
    const state = getState();
    const done = task.status === 'done';
    const tags = Array.isArray(task.tags) ? task.tags : [];
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
    const flagged = Boolean(task.priority) && task.priority !== 'none';
    // 按项目筛选时每一张卡都属于同一个项目，就不用再标出来了
    const project = !filters.projectId && task.projectId ? state.projects.find((item) => item.id === task.projectId) : null;
    const node = h(
      'div',
      { class: cx('board-card', done && 'is-done'), dataset: { id: task.id }, tabindex: '0', role: 'button', 'aria-label': done ? `${task.title}（已完成）` : task.title },
      h(
        'button',
        {
          class: 'btn btn-ghost btn-icon btn-xs board-card-more',
          type: 'button',
          'aria-label': '更多操作',
          onClick: (event) => {
            event.stopPropagation();
            taskMenu(task, event.currentTarget);
          },
        },
        icon('more-horizontal', { size: 16 }),
      ),
      h(
        'div',
        { class: 'board-card-top' },
        flagged ? h('span', { class: 'flag', dataset: { priority: task.priority }, title: `${PRIORITY_NAME[task.priority] ?? ''}优先级` }, icon('flag')) : null,
        h('div', { class: 'board-card-title clamp-2', title: task.title }, task.title),
      ),
      // 标签和到期时间排在同一行，卡片更紧凑
      h(
        'div',
        { class: 'board-card-line' },
        tags.length
          ? h(
              'div',
              { class: 'board-card-tags' },
              ...tags.map((tag) => tagEl(tag, { onClick: (event) => { event.stopPropagation(); setFilter('tag', tag); } })),
            )
          : null,
        h(
          'div',
          { class: 'board-card-meta' },
          task.due ? dueLabel(task.due, state.today) : null,
          task.due && task.dueTime ? h('span', { class: 'task-due-time' }, task.dueTime) : null,
        ),
      ),
      h(
        'div',
        { class: 'board-card-foot' },
        project ? h('span', { class: 'board-card-project' }, dotOf(project.color), project.name) : null,
        subtasks.length
          ? h('span', { class: 'board-card-subtasks', title: '子任务完成情况' }, icon('list-checks', { size: 13 }), `${subtasks.filter((sub) => sub.done).length}/${subtasks.length}`)
          : null,
      ),
    );
    const open = () => openTaskDrawer({ taskId: task.id });
    node.addEventListener('click', (event) => {
      if (event.target.closest('button, a, .tag')) return;
      open();
    });
    node.addEventListener('keydown', (event) => {
      if (event.target !== node || event.isComposing) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      open();
    });
    return node;
  }

  function onDrop({ item, to, before }) {
    // drag.js 在回调前把界面恢复了原样，所以新顺序要用 before 算出来
    const id = item.dataset.id;
    const status = to.dataset.status;
    const rest = [...to.querySelectorAll('.board-card')].map((node) => node.dataset.id).filter((value) => value !== id);
    const at = before ? rest.indexOf(before.dataset.id) : rest.length;
    rest.splice(at < 0 ? rest.length : at, 0, id);
    // 换了列就先改状态，写完再排顺序。两个请求并行时谁先到服务端不确定，
    // 后到的响应会带着旧的 order 把界面盖回去，卡片会闪一下
    const task = getState().tasks.find((entry) => entry.id === id);
    const moved = task && task.status !== status ? update('tasks', id, { status }).then(() => true, () => false) : Promise.resolve(true);
    moved.then((ok) => {
      if (ok) return reorder('tasks', rest).catch(() => {});
      return undefined;
    });
  }

  /* ---------- 画出来 ---------- */
  const notice = h('div', { class: 'board-notice hidden' });

  function render() {
    const state = getState();
    const tasks = visible();
    sub.textContent = `未完成 ${state.tasks.filter((task) => !task.deletedAt && task.status !== 'done').length} 个`;
    paintFilters();
    composer?.setDefaults({ projectId: defaultProject(filters) });

    // 每次重画列表都是新元素：先把上一次登记的拖拽卸掉，画完再重新登记
    for (const destroy of destroyers) destroy();
    destroyers = [];
    for (const column of columns) {
      const items = tasks.filter((task) => task.status === column.status).sort(column.status === 'done' ? byCompleted : byManual);
      const nodes = items.map(card);
      if (!items.length) nodes.push(h('div', { class: 'board-empty' }, '把任务拖到这里'));
      column.count.textContent = String(items.length);
      column.list.replaceChildren(...nodes);
      destroyers.push(sortable(column.list, { itemSelector: '.board-card', group: 'board', onDrop }));
    }

    // 空状态：一个任务都没有，还是只是筛不出东西
    const anyTasks = state.tasks.some((task) => !task.deletedAt);
    const filtered = Boolean(filters.projectId || filters.tag || filters.priority !== 'all');
    notice.classList.toggle('hidden', tasks.length > 0);
    if (!tasks.length) {
      notice.replaceChildren(
        anyTasks || filtered
          ? emptyState({ icon: 'search', title: '没有符合条件的任务', text: '换个条件试试，或者清除筛选。', action: button('清除筛选', { onClick: clearFilters }) })
          : emptyState({ icon: 'kanban', title: '还没有任务', text: '点右上角的「新建任务」，或者在任意一列的底部直接添加。' }),
      );
    }
  }

  const board = h('div', { class: 'board' }, ...columns.map((column) => column.el));
  root.append(page({ cls: 'board-page' }, head, notice, board));
  offs.push(subscribe([() => getState().tasks, () => getState().projects], render));
  render();

  return {
    // 地址参数变了（比如从侧边栏点了标签、项目）：按新的条件重新筛选
    update(next) {
      const latest = readFilters(next);
      if (JSON.stringify(latest) !== JSON.stringify(filters)) filters = latest;
      render();
    },
    unmount() {
      for (const off of offs) off();
      destroyers.forEach((destroy) => destroy());
      hideComposer();
    },
  };
}
