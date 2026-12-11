// 项目详情（路由 #/project/:id）：项目名、描述和完成进度，快速录入，以及这个项目下的任务。
// 在项目页之间切换（比如从侧边栏点到另一个项目）不重建页面，只换数据。
import { h, autoGrow } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { href, navigate } from '../../core/router.js';
import { getState, reorder, sel, subscribe, update } from '../../core/store.js';
import { button, chip, dot, emptyState, iconButton, page, progressRing } from '../../core/ui.js';
import { sortable } from '../../core/drag.js';
import { menu } from '../../core/popover.js';
import { percent } from '../../core/util.js';
import { taskComposer } from '../tasks/composer.js';
import { byOrder, taskRow } from '../tasks/row.js';
import { deleteProject, projectDialog, setArchived } from './projects.js';

const FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'todo', label: '待办' },
  { value: 'doing', label: '进行中' },
  { value: 'done', label: '已完成' },
];
const colorOf = (project) => `var(--pc-${project.color || 'slate'})`;
// 手动顺序；order 相同的按创建时间先后
const byManual = (a, b) => byOrder(a, b) || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
// 折叠区里的已完成任务：最近完成的排在最上面
const byCompleted = (a, b) => String(b.completedAt ?? '').localeCompare(String(a.completedAt ?? '')) || byManual(a, b);

export function mount(root, ctx) {
  let projectId = ctx.params.id;
  let filter = 'all';
  let doneOpen = false;
  let editingDesc = false;
  let destroySort = null;
  const offs = [];
  const projectOf = () => sel.project(getState(), projectId);

  /* ---------- 描述：点一下就地编辑 ---------- */
  const descView = h('div', { class: 'project-detail-desc-text', title: '点击编辑描述' });
  const descAdd = h('button', { class: 'project-detail-desc-add', type: 'button' }, '添加描述…');
  const descInput = h('textarea', {
    class: 'project-detail-desc-input',
    rows: '1',
    maxlength: 2000,
    spellcheck: false,
    placeholder: '写几句这个项目是做什么的…',
    'aria-label': '项目描述',
  });
  const descBox = h('div', { class: 'project-detail-desc' }, descView, descAdd, descInput);

  function editDesc() {
    const project = projectOf();
    if (!project || editingDesc) return;
    editingDesc = true;
    descInput.value = project.desc ?? '';
    render();
    autoGrow(descInput);
    descInput.focus();
    descInput.setSelectionRange(descInput.value.length, descInput.value.length);
  }

  // 失焦或 ⌘/Ctrl + Enter 时保存；没有改动就不发请求
  function commitDesc() {
    if (!editingDesc) return;
    editingDesc = false;
    const project = projectOf();
    const value = descInput.value.trim();
    if (project && value !== (project.desc ?? '')) update('projects', project.id, { desc: value }).catch(() => {});
    render();
  }

  descAdd.addEventListener('click', editDesc);
  descView.addEventListener('click', editDesc);
  descInput.addEventListener('input', () => autoGrow(descInput));
  descInput.addEventListener('blur', commitDesc);
  descInput.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      commitDesc();
    } else if (event.key === 'Escape') {
      // 放弃这次的修改
      event.preventDefault();
      editingDesc = false;
      render();
    }
  });

  /* ---------- 页头 ---------- */
  const titleDot = dot('slate', { lg: true });
  const titleName = h('span', { class: 'project-detail-name truncate' });
  const archivedBadge = h('span', { class: 'badge project-detail-badge hidden' }, '已归档');
  const ring = progressRing(0, { size: 46, stroke: 4 });
  const ringText = h('span', { class: 'project-detail-ring-text tnum' });
  const ringBox = h('div', { class: 'project-detail-ring' }, ring.el, ringText);
  const composer = taskComposer({ projectId });
  composer.el.classList.add('project-detail-composer');
  const newButton = button('新建任务', { icon: 'plus', onClick: () => composer.focus() });
  const moreButton = iconButton('more-horizontal', { label: '更多操作', onClick: (event) => pageMenu(event.currentTarget) });
  const head = h(
    'div',
    { class: 'page-head project-detail-head' },
    h('div', { class: 'grow' }, h('h1', { class: 'page-title' }, titleDot, titleName, archivedBadge), descBox),
    h('div', { class: 'page-actions' }, ringBox, newButton, moreButton),
  );

  function pageMenu(anchor) {
    const project = projectOf();
    if (!project) return;
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        { label: '编辑项目', icon: 'pencil', onClick: () => projectDialog(project) },
        { type: 'separator' },
        { label: project.archived ? '取消归档' : '归档项目', icon: project.archived ? 'rotate-ccw' : 'archive', onClick: () => toggleArchive(project) },
        {
          label: '删除项目',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            if (await deleteProject(project)) navigate(href('/projects'));
          },
        },
      ],
    });
  }

  async function toggleArchive(project) {
    const archived = !project.archived;
    if (!(await setArchived(project, archived))) return;
    // 归档后回到项目总览；取消归档就留在当前页
    if (archived) navigate(href('/projects'));
  }

  /* ---------- 筛选、录入、列表 ---------- */
  const chips = FILTERS.map((option) => chip({ label: option.label, onClick: () => setFilter(option.value) }));
  const totalText = h('span', { class: 'project-detail-total tiny muted tnum' });
  const filterBar = h('div', { class: 'project-detail-filters' }, ...chips.map((item) => item.el), totalText);
  const listCard = h('div', { class: 'list-card project-detail-list' });
  const emptyBox = h('div', { class: 'project-detail-empty hidden' });
  const doneHead = h('button', { class: 'project-detail-done-head', type: 'button' });
  const doneList = h('div', { class: 'list-card project-detail-done-list' });
  const doneBox = h('div', { class: 'project-detail-done hidden' }, doneHead, doneList);
  const content = h('div', { class: 'project-detail-content' }, head, filterBar, composer.el, listCard, emptyBox, doneBox);
  const missingBox = h('div', { class: 'project-detail-missing hidden' });

  function setFilter(value) {
    filter = value;
    render();
  }
  doneHead.addEventListener('click', () => {
    doneOpen = !doneOpen;
    render();
  });

  function onDrop({ item, to, before }) {
    // drag.js 在回调前把界面恢复了原样，所以新顺序要用 before 算出来
    const id = item.dataset.id;
    const rest = [...to.querySelectorAll('.task-row')].map((node) => node.dataset.id).filter((value) => value !== id);
    const at = before ? rest.indexOf(before.dataset.id) : rest.length;
    rest.splice(at < 0 ? rest.length : at, 0, id);
    reorder('tasks', rest).catch(() => {});
  }

  function render() {
    const state = getState();
    const project = projectOf();
    destroySort?.();
    destroySort = null;

    // 地址里的 id 对不上：项目被删了，或者链接写错了
    const missing = !project;
    content.classList.toggle('hidden', missing);
    missingBox.classList.toggle('hidden', !missing);
    if (missing) {
      missingBox.replaceChildren(
        emptyState({ icon: 'layers', title: '这个项目不存在或已被删除', action: button('返回项目列表', { onClick: () => navigate(href('/projects')) }) }),
      );
      return;
    }

    const own = state.tasks.filter((task) => !task.deletedAt && task.projectId === project.id);
    const doneTasks = own.filter((task) => task.status === 'done');
    const openTasks = own.filter((task) => task.status !== 'done');

    // 页头
    titleDot.style.setProperty('--dot', colorOf(project));
    titleName.textContent = project.name;
    titleName.title = project.name;
    archivedBadge.classList.toggle('hidden', !project.archived);
    ring.set(own.length ? doneTasks.length / own.length : 0);
    ringText.textContent = `${percent(doneTasks.length, own.length)}%`;
    ringBox.title = own.length ? `已完成 ${doneTasks.length}/${own.length}` : '还没有任务';
    descBox.classList.toggle('is-editing', editingDesc);
    descBox.classList.toggle('has-desc', Boolean(project.desc));
    // 正在输入时不碰输入框里的内容
    if (!editingDesc) descView.textContent = project.desc ?? '';
    composer.setDefaults({ projectId: project.id });

    // 筛选
    FILTERS.forEach((option, index) => chips[index].set(filter === option.value));
    totalText.textContent = own.length ? `共 ${own.length} 个任务` : '';

    // 主列表：「全部」时是未完成的任务，其余按状态筛
    const mainTasks = (filter === 'all' ? openTasks : own.filter((task) => task.status === filter)).sort(byManual);
    listCard.replaceChildren(...mainTasks.map((task) => taskRow(task, { draggable: true, showProject: false })));
    listCard.classList.toggle('hidden', !mainTasks.length);
    if (mainTasks.length) {
      destroySort = sortable(listCard, { itemSelector: '.task-row', handleSelector: '.grip', onDrop });
    }

    // 「全部」下的已完成折叠区
    const showDone = filter === 'all' && doneTasks.length > 0;
    doneBox.classList.toggle('hidden', !showDone);
    if (showDone) {
      doneBox.classList.toggle('open', doneOpen);
      doneHead.replaceChildren(icon('chevron-right', { size: 15 }), h('span', {}, `已完成（${doneTasks.length}）`));
      doneHead.setAttribute('aria-expanded', String(doneOpen));
      doneList.replaceChildren(...[...doneTasks].sort(byCompleted).map((task) => taskRow(task, { showProject: false })));
    }

    // 空状态：项目里一个任务都没有，还是只是当前筛选下没有
    emptyBox.classList.toggle('hidden', mainTasks.length > 0);
    if (!mainTasks.length) {
      const label = FILTERS.find((option) => option.value === filter)?.label;
      const title = !own.length ? '还没有任务' : filter === 'all' ? '未完成的任务都做完了' : `没有${label}的任务`;
      const text = !own.length
        ? '在上面输入一行就能创建，比如：需求评审 !高 ^明天'
        : filter === 'all'
          ? '在上面输入一行，就能给这个项目记下新任务。'
          : '切换上面的筛选，可以看其它状态的任务。';
      emptyBox.replaceChildren(emptyState({ icon: own.length && filter === 'all' ? 'circle-check' : 'check-square', title, text }));
    }
  }

  // 换到另一个项目：上一个项目的描述还没存的话先存掉
  function switchTo(id) {
    commitDesc();
    projectId = id;
    filter = 'all';
    doneOpen = false;
    main.scrollTop = 0;
  }

  const main = page({ cls: 'project-detail-page' }, content, missingBox);
  root.append(main);
  offs.push(subscribe([() => getState().tasks, () => getState().projects], render));
  render();

  return {
    // 地址指向了另一个项目（直接改地址栏、或者从别处跳过来）：原地切换，不重建页面
    update(next) {
      if (next.params.id !== projectId) switchTo(next.params.id);
      render();
    },
    unmount() {
      for (const off of offs) off();
      destroySort?.();
      // 离开页面时输入框不一定来得及失焦，没存的描述在这里补上
      commitDesc();
    },
  };
}
