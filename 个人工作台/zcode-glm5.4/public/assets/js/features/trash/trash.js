// 回收站（路由 #/trash）：任务、待办、笔记被删除后先放到这里，可以恢复，也可以彻底删除。
import { h, reconcile } from '../../core/dom.js';
import { fmtCn, fmtDateTimeFull, fmtWeekday, isValidKey, relTime } from '../../core/dates.js';
import { confirmDialog } from '../../core/dialog.js';
import { icon } from '../../core/icons.js';
import { getState, remove, restore, sel, subscribe } from '../../core/store.js';
import { toast } from '../../core/toast.js';
import { dot, emptyState, page, segmented } from '../../core/ui.js';

/** 会进回收站的三类内容。key 就是它们在 store 里的集合名 */
const KINDS = [
  { key: 'tasks', label: '任务', iconName: 'check-square' },
  { key: 'todos', label: '待办', iconName: 'circle' },
  { key: 'notes', label: '笔记', iconName: 'file-text' },
];

const EMPTY_ALL = { icon: 'trash', title: '回收站是空的', text: '删除的任务、待办和笔记会先放到这里' };
const EMPTY_KIND = { icon: 'filter', title: '这个分类下没有内容', text: '换个分类看看' };

/** 回收站里的全部条目，按删除时间倒序 */
function trashedItems() {
  const state = getState();
  return KINDS.flatMap((kind) => sel.trashed(state, kind.key).map((item) => ({ kind, item }))).sort((a, b) =>
    (b.item.deletedAt ?? '').localeCompare(a.item.deletedAt ?? ''),
  );
}

/** 标题下面的一行：任务写所属项目和到期日，笔记写所属笔记本，待办写原来的日期 */
function metaParts(kind, item, state) {
  const part = (...children) => h('span', { class: 'trash-meta-item' }, ...children);
  if (kind.key === 'tasks') {
    const project = item.projectId ? state.projects.find((entry) => entry.id === item.projectId) : null;
    return [
      project ? part(dot(project.color), project.name) : part('无项目'),
      isValidKey(item.due) ? part(icon('calendar', { size: 13 }), `到期 ${fmtCn(item.due, state.today)}`) : null,
    ];
  }
  if (kind.key === 'notes') {
    const book = item.notebookId ? state.notebooks.find((entry) => entry.id === item.notebookId) : null;
    return [
      part(icon('notebook', { size: 13 }), book ? [book.emoji, book.name].filter(Boolean).join(' ') : '未放入笔记本'),
      ...(item.tags ?? []).map((tag) => part(`#${tag}`)),
    ];
  }
  return [
    isValidKey(item.date) ? part(icon('calendar', { size: 13 }), `原定 ${fmtCn(item.date, state.today)} ${fmtWeekday(item.date)}`) : null,
    item.done ? part('已完成') : null,
  ];
}

export function mount(root) {
  const offs = [];
  let current = 'all'; // 当前的分类
  let shown = null; // 分段控件上一次画出来的分类
  let emptying = false; // 正在清空

  /* ---------- 页头 ---------- */
  const emptyButton = h(
    'button',
    { class: 'btn btn-ghost is-danger', type: 'button', onClick: emptyTrash },
    icon('trash', { size: 16 }),
    '清空回收站',
  );

  /* ---------- 分类筛选 ---------- */
  const counts = {}; // 各分类的数量小字，数据变了就地更新
  const filter = segmented({
    ariaLabel: '按类型筛选',
    options: [{ value: 'all', label: '全部' }, ...KINDS.map((kind) => ({ value: kind.key, label: kind.label }))].map((option) => {
      const count = h('span', { class: 'trash-filter-count' });
      counts[option.value] = count;
      return { value: option.value, label: h('span', { class: 'trash-filter-label' }, option.label, count) };
    }),
    value: current,
    onChange: (value) => {
      current = value;
      render();
    },
  });
  const filterBar = h('div', { class: 'trash-toolbar' }, filter.el);

  /* ---------- 列表 ---------- */
  const list = h('div', { class: 'list-card' });
  const emptyBox = h('div', { class: 'trash-empty hidden' });

  // reconcile() 对新建的行也会调一次 paintRow，所以这里只搭结构；按钮用到当前条目，从 node._entry 里取
  function createRow() {
    const node = h(
      'div',
      { class: 'list-row trash-row' },
      h('span', { class: 'trash-icon' }),
      h('div', { class: 'trash-body' }, h('div', { class: 'trash-title truncate' }), h('div', { class: 'trash-meta' })),
      h('span', { class: 'trash-time' }),
      h(
        'div',
        { class: 'row-actions' },
        h('button', { class: 'btn btn-ghost btn-xs', type: 'button', onClick: () => restoreItem(node._entry) }, icon('undo', { size: 13 }), '恢复'),
        h('button', { class: 'btn btn-ghost btn-xs is-danger', type: 'button', onClick: () => purgeItem(node._entry) }, icon('trash', { size: 13 }), '彻底删除'),
      ),
    );
    return node;
  }

  function paintRow(node, { kind, item }) {
    node._entry = { kind, item };
    node.toggleAttribute('data-done', kind.key === 'tasks' && item.status === 'done');
    node.querySelector('.trash-icon').replaceChildren(icon(kind.iconName, { size: 16 }));
    const title = node.querySelector('.trash-title');
    title.textContent = item.title || '无标题';
    title.classList.toggle('muted', !item.title);
    title.title = item.title;
    node.querySelector('.trash-meta').replaceChildren(...metaParts(kind, item, getState()).filter(Boolean));
    const time = node.querySelector('.trash-time');
    time.textContent = `删除于 ${relTime(item.deletedAt)}`;
    time.title = fmtDateTimeFull(item.deletedAt);
  }

  /* ---------- 恢复与删除 ---------- */
  function restoreItem(entry) {
    restore(entry.kind.key, entry.item.id).then(() => toast.success('已恢复')).catch(() => {});
  }

  async function purgeItem(entry) {
    const ok = await confirmDialog({ title: '彻底删除？', message: '彻底删除后无法恢复。', confirmText: '彻底删除', danger: true });
    if (ok) remove(entry.kind.key, entry.item.id, { purge: true }).catch(() => {});
  }

  async function emptyTrash() {
    const entries = trashedItems();
    if (!entries.length || emptying) return;
    const ok = await confirmDialog({
      title: '清空回收站？',
      message: `其中的 ${entries.length} 项内容会被彻底删除，之后无法恢复。`,
      confirmText: '清空回收站',
      danger: true,
    });
    if (!ok) return;
    emptying = true;
    render();
    try {
      // 逐条删除；哪一条失败了由 store 提示，其余的照常继续
      for (const { kind, item } of entries) await remove(kind.key, item.id, { purge: true }).catch(() => {});
    } finally {
      emptying = false;
    }
    render();
    if (!trashedItems().length) toast.success('回收站已清空');
  }

  /* ---------- 渲染 ---------- */
  function render() {
    const all = trashedItems();
    const sizes = { all: all.length };
    for (const kind of KINDS) sizes[kind.key] = all.filter((entry) => entry.kind === kind).length;
    for (const [key, node] of Object.entries(counts)) node.textContent = String(sizes[key]);
    // 分段控件重画会丢焦点，分类没变就只更新数量
    if (current !== shown) {
      filter.set(current);
      shown = current;
    }
    emptyButton.disabled = emptying || all.length === 0;

    const visible = current === 'all' ? all : all.filter((entry) => entry.kind.key === current);
    reconcile(list, visible, { key: ({ kind, item }) => `${kind.key}:${item.id}`, create: createRow, update: paintRow });

    // 整个回收站是空的，还是只是当前分类下没有内容
    const noContent = visible.length === 0;
    filterBar.classList.toggle('hidden', all.length === 0);
    list.classList.toggle('hidden', noContent);
    emptyBox.classList.toggle('hidden', !noContent);
    if (noContent) emptyBox.replaceChildren(emptyState(all.length === 0 ? EMPTY_ALL : EMPTY_KIND));
  }

  root.append(page({ title: '回收站', sub: '删除的内容会保留在这里，直到你彻底删除', actions: emptyButton }, filterBar, list, emptyBox));
  offs.push(
    subscribe(
      [
        () => getState().tasks,
        () => getState().todos,
        () => getState().notes,
        () => getState().projects,
        () => getState().notebooks,
        () => getState().today,
      ],
      render,
    ),
  );
  render();

  return {
    update() {
      render();
    },
    unmount() {
      for (const off of offs) off();
    },
  };
}
