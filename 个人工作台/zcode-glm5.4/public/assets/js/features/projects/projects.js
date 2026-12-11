// 项目总览（路由 #/projects，带 ?new=1 时直接弹出新建对话框）。
// 新建 / 编辑项目的对话框也定义在这里，项目详情页会一起用。
import { h, reconcile } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { href, navigate } from '../../core/router.js';
import { add, getState, remove, sel, subscribe, update } from '../../core/store.js';
import { button, emptyState, page, progressBar, PROJECT_COLORS, sectionHead } from '../../core/ui.js';
import { confirmDialog, openDialog } from '../../core/dialog.js';
import { menu } from '../../core/popover.js';
import { toast } from '../../core/toast.js';
import { cx, uid } from '../../core/util.js';

const COLOR_NAMES = {
  blue: '蓝', indigo: '靛蓝', purple: '紫', pink: '粉', red: '红',
  orange: '橙', amber: '琥珀黄', green: '绿', teal: '青', slate: '灰',
};
// 像 emoji 的才按 emoji 显示，否则（比如填了两个字）按文字缩小
const EMOJI = /\p{Extended_Pictographic}/u;

const colorOf = (project) => `var(--pc-${project.color || 'slate'})`;
const aliveTasks = (state) => state.tasks.filter((task) => !task.deletedAt);
// 刚点完创建、服务端还没回应的那一条先排在最后（项目新建后本来就排在最后）
const rank = (project) => (project._pending ? Number.MAX_SAFE_INTEGER : project.order ?? 0);
const byOrder = (a, b) => rank(a) - rank(b) || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));

/** 某个项目下未删除任务的完成情况 */
function progressOf(state, projectId) {
  const own = aliveTasks(state).filter((task) => task.projectId === projectId);
  const done = own.filter((task) => task.status === 'done').length;
  return { done, total: own.length };
}

/** 项目图标：一小块项目色的底，上面是 emoji；没填 emoji 时是一枚大一点的色点 */
function projectIcon(project) {
  const emoji = String(project.emoji ?? '').trim();
  return h(
    'span',
    { class: cx('project-icon', emoji && !EMOJI.test(emoji) && 'is-text'), style: { '--project-color': colorOf(project) } },
    emoji || h('i', { class: 'dot dot-lg', style: { '--dot': colorOf(project) } }),
  );
}

/** 归档 / 取消归档，顺带给一个撤销。返回是否成功 */
export function setArchived(project, archived) {
  return update('projects', project.id, { archived })
    .then(() => {
      toast.undo(archived ? `已归档「${project.name}」` : `已把「${project.name}」移回进行中`, () =>
        update('projects', project.id, { archived: !archived }).catch(() => {}),
      );
      return true;
    })
    .catch(() => false);
}

/** 删除项目：先确认。项目下的任务不会被删，只会变成"无项目"。返回是否真的删了 */
export async function deleteProject(project) {
  const count = aliveTasks(getState()).filter((task) => task.projectId === project.id).length;
  const ok = await confirmDialog({
    title: `删除「${project.name}」？`,
    message: count ? `项目下的 ${count} 个任务不会被删除，会变成“无项目”。` : '项目下还没有任务。',
    confirmText: '删除',
    danger: true,
  });
  if (!ok) return false;
  try {
    await remove('projects', project.id);
  } catch {
    return false; // store 已经提示过
  }
  toast.success('项目已删除');
  return true;
}

/**
 * 新建 / 编辑项目的对话框，不传 project 就是新建。
 * 「确定」先校验名称：不通过就在对话框里显示提示并保持打开；保存失败时也保持打开，填的内容不丢。
 */
export function projectDialog(project = null) {
  const editing = Boolean(project);
  // 新建时颜色按现有项目数轮换
  let color = PROJECT_COLORS.includes(project?.color)
    ? project.color
    : editing
      ? 'indigo'
      : PROJECT_COLORS[getState().projects.length % PROJECT_COLORS.length];
  const formId = uid();

  const nameInput = h('input', {
    class: 'input',
    type: 'text',
    id: `${formId}-name`,
    value: project?.name ?? '',
    placeholder: '比如：个人成长',
    maxlength: 100,
    autocomplete: 'off',
    'aria-label': '项目名称',
  });
  const emojiInput = h('input', {
    class: 'input',
    type: 'text',
    id: `${formId}-emoji`,
    value: project?.emoji ?? '',
    placeholder: '可以填一个 emoji',
    maxlength: 32,
    autocomplete: 'off',
    'aria-label': '项目图标',
  });
  const descInput = h('textarea', {
    class: 'textarea project-dialog-desc',
    id: `${formId}-desc`,
    rows: 3,
    maxlength: 2000,
    placeholder: '一句话说说这个项目是做什么的（可选）',
    'aria-label': '项目描述',
  });
  descInput.value = project?.desc ?? '';

  // 标签在控件上方，和 promptDialog 的表单一致
  const field = (key, label, control, cls = '') =>
    h('div', { class: cx('dialog-field', cls) }, h('label', { class: 'dialog-label', for: `${formId}-${key}` }, label), control);

  /* ---------- 颜色 ---------- */
  const swatches = PROJECT_COLORS.map((key) =>
    h(
      'button',
      {
        type: 'button',
        class: 'project-dialog-swatch',
        role: 'radio',
        'aria-checked': 'false',
        'aria-label': COLOR_NAMES[key],
        title: COLOR_NAMES[key],
        style: { '--swatch': `var(--pc-${key})` },
        onClick: () => setColor(key),
      },
    ),
  );
  function setColor(key) {
    color = key;
    swatches.forEach((node, index) => node.setAttribute('aria-checked', String(PROJECT_COLORS[index] === key)));
  }
  setColor(color);
  const palette = h('div', { class: 'project-dialog-palette', role: 'radiogroup', 'aria-label': '项目颜色' }, ...swatches);
  // 一组单选，没有单个控件可以和 label 关联，所以标签只管显示
  const colorField = h('div', { class: 'dialog-field project-dialog-color-field' }, h('div', { class: 'dialog-label' }, '颜色'), palette);
  palette.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const index = (PROJECT_COLORS.indexOf(color) + step + PROJECT_COLORS.length) % PROJECT_COLORS.length;
    setColor(PROJECT_COLORS[index]);
    swatches[index].focus();
  });

  /* ---------- 校验与保存 ---------- */
  const error = h('div', { class: 'dialog-error hidden', role: 'alert' });
  const showError = (message) => {
    error.textContent = message;
    error.classList.toggle('hidden', !message);
  };
  nameInput.addEventListener('input', () => showError(''));

  async function submit({ el }) {
    const name = nameInput.value.trim();
    if (!name) {
      showError('请输入项目名称');
      nameInput.focus();
      return false;
    }
    const confirm = el.querySelector('.dialog-foot .btn-primary');
    confirm.disabled = true;
    const patch = { name, color, emoji: emojiInput.value.trim(), desc: descInput.value };
    try {
      if (editing) await update('projects', project.id, patch);
      else await add('projects', patch);
    } catch (cause) {
      confirm.disabled = false;
      // 接口报错 store 已经提示过；其它的（比如项目已经不在了）就地说明
      if (cause?.name !== 'ApiError') showError(cause?.message || '没有保存成功，请重试');
      return false;
    }
    return true;
  }

  const dialog = openDialog({
    title: editing ? '编辑项目' : '新建项目',
    width: 480,
    content: h(
      'div',
      { class: 'project-dialog' },
      h('div', { class: 'dialog-field' }, h('label', { class: 'dialog-label', for: nameInput.id }, '项目名称'), nameInput, error),
      h('div', { class: 'project-dialog-pair' }, field('emoji', '图标', emojiInput, 'project-dialog-icon-field'), colorField),
      field('desc', '描述', descInput),
    ),
    actions: [
      { label: '取消', kind: 'ghost' },
      { label: editing ? '保存' : '创建', kind: 'primary', onClick: submit },
    ],
  });

  // 名称、图标里按回车等同点"确定"；描述里换行是换行，⌘/Ctrl + Enter 才是确定
  const confirmClick = () => dialog.el.querySelector('.dialog-foot .btn-primary')?.click();
  for (const input of [nameInput, emojiInput]) {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      confirmClick();
    });
  }
  descInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      confirmClick();
    }
  });
  return dialog;
}

export function mount(root, ctx) {
  let archivedOpen = false;
  let createDialog = null;
  const offs = [];

  /* ---------- 页头 ---------- */
  const sub = h('div', { class: 'page-sub' });
  const newButton = button('新建项目', { icon: 'plus', kind: 'primary', onClick: openCreate });
  const head = h(
    'div',
    { class: 'page-head' },
    h('div', { class: 'grow' }, h('h1', { class: 'page-title' }, '项目'), sub),
    h('div', { class: 'page-actions' }, newButton),
  );

  // 对话框还开着吗。正在淡出的不算：换页面时 app 会把开着的对话框统一关掉，关掉之后可能马上又要开新的
  function isAlive(dialog) {
    return Boolean(dialog?.el.isConnected && !dialog.el.parentElement?.classList.contains('is-leaving'));
  }

  // 短时间内重复触发时不叠开两个对话框
  function openCreate() {
    if (isAlive(createDialog)) return;
    createDialog = projectDialog();
  }

  /* ---------- 进行中 ---------- */
  const activeHead = sectionHead({ title: '进行中' });
  const grid = h('div', { class: 'projects-grid' });
  const emptyBox = h('div', { class: 'projects-empty hidden' });

  const openProject = (node) => navigate(href(`/project/${encodeURIComponent(node._project.id)}`));

  function createCard(project) {
    const bar = progressBar(0);
    const node = h(
      'div',
      { class: 'project-card card card-hover', role: 'link', tabindex: '0', dataset: { id: project.id } },
      h(
        'button',
        {
          class: 'btn btn-ghost btn-icon btn-xs project-card-more',
          type: 'button',
          'aria-label': '项目操作',
          onClick: (event) => {
            event.stopPropagation();
            cardMenu(event.currentTarget, node);
          },
        },
        icon('more-horizontal', { size: 15 }),
      ),
      h('span', { class: 'project-icon', 'aria-hidden': 'true' }),
      h('div', { class: 'project-card-body' }, h('div', { class: 'project-card-name truncate' }), h('div', { class: 'project-card-desc truncate' })),
      h('div', { class: 'project-card-foot' }, bar.el, h('span', { class: 'project-card-count tnum' })),
    );
    node._bar = bar;
    node.addEventListener('click', (event) => {
      if (event.target.closest('button, a')) return;
      openProject(node);
    });
    node.addEventListener('keydown', (event) => {
      if (event.target !== node || event.isComposing) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      openProject(node);
    });
    return node;
  }

  function paintCard(node, project) {
    const { done, total } = progressOf(getState(), project.id);
    node._project = project;
    node.setAttribute('aria-label', `打开项目 ${project.name}`);
    // 图标和颜色都可能在编辑后变了，每次重画
    node.querySelector('.project-icon').replaceWith(projectIcon(project));
    node._bar.el.firstElementChild.style.background = colorOf(project);
    node._bar.set(total ? done / total : 0);
    const name = node.querySelector('.project-card-name');
    name.textContent = project.name;
    name.title = project.name;
    node.querySelector('.project-card-desc').textContent = project.desc ?? '';
    node.querySelector('.project-card-count').textContent = total ? `${done}/${total} 已完成` : '还没有任务';
  }

  function cardMenu(anchor, node) {
    const project = node._project;
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        { label: '编辑', icon: 'pencil', onClick: () => projectDialog(project) },
        { label: '归档', icon: 'archive', onClick: () => setArchived(project, true) },
        { type: 'separator' },
        { label: '删除', icon: 'trash', danger: true, onClick: () => deleteProject(project) },
      ],
    });
  }

  /* ---------- 已归档 ---------- */
  const archivedCount = h('span', { class: 'section-count' });
  const archivedHead = h('button', { class: 'projects-archived-head', type: 'button' });
  const archivedList = h('div', { class: 'list-card projects-archived-list' });
  const archivedBox = h('div', { class: 'projects-archived hidden' }, archivedHead, archivedList);
  archivedHead.addEventListener('click', () => {
    archivedOpen = !archivedOpen;
    render();
  });

  function archivedRow(project) {
    return h(
      'div',
      { class: 'list-row projects-archived-row' },
      h('i', { class: 'dot', style: { '--dot': colorOf(project) } }),
      h('span', { class: 'projects-archived-name truncate grow' }, project.name),
      h('button', { class: 'btn btn-ghost btn-xs', type: 'button', onClick: () => setArchived(project, false) }, '取消归档'),
      h(
        'button',
        { class: 'btn btn-ghost btn-icon btn-xs is-danger', type: 'button', 'aria-label': '删除项目', onClick: () => deleteProject(project) },
        icon('trash', { size: 14 }),
      ),
    );
  }

  function render() {
    const state = getState();
    const active = sel.activeProjects(state).sort(byOrder);
    const archived = sel.archivedProjects(state).sort(byOrder);
    sub.textContent = `进行中 ${active.length} 个 · 已归档 ${archived.length} 个`;

    activeHead.setCount(active.length);
    activeHead.el.classList.toggle('hidden', !active.length);
    reconcile(grid, active, { create: createCard, update: paintCard });

    // 空状态：一个项目都没有，还是都归档了
    emptyBox.classList.toggle('hidden', active.length > 0);
    if (!active.length) {
      emptyBox.replaceChildren(
        archived.length
          ? emptyState({ icon: 'archive', title: '没有进行中的项目', text: '归档的项目在下面，随时可以移回进行中。', action: button('新建项目', { onClick: openCreate }) })
          : emptyState({
              icon: 'layers',
              title: '还没有项目',
              text: '用项目把相关的任务归到一起，比如：产品迭代、内容创作、个人成长。',
              action: button('新建项目', { icon: 'plus', onClick: openCreate }),
            }),
      );
    }

    archivedBox.classList.toggle('hidden', !archived.length);
    archivedBox.classList.toggle('open', archivedOpen);
    archivedCount.textContent = String(archived.length);
    archivedHead.replaceChildren(icon('chevron-right', { size: 15 }), h('span', {}, '已归档'), archivedCount);
    archivedHead.setAttribute('aria-expanded', String(archivedOpen));
    archivedList.replaceChildren(...archived.map(archivedRow));
  }

  /* ---------- 地址 → 界面 ---------- */
  // 地址里带 new=1 就弹出新建对话框。这里不去改地址：挂载过程中跳转会重入路由；
  // 回到这个地址时再弹一次，也正是这个地址该有的意思
  function apply(next) {
    if (next.query.get('new') === '1') openCreate();
  }

  root.append(page({ cls: 'projects-page' }, head, activeHead.el, grid, emptyBox, archivedBox));
  offs.push(subscribe([() => getState().projects, () => getState().tasks], render));
  render();
  apply(ctx);
  // 一个项目都没有时不自动弹对话框：空状态里已经放了「新建项目」按钮，进来就弹窗太打断

  return {
    update: apply,
    unmount() {
      for (const off of offs) off();
    },
  };
}
