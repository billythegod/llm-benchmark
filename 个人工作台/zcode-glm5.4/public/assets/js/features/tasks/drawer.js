// 任务详情抽屉：从右侧滑出的面板，用来查看 / 编辑任务，或者新建任务。
//
//   openTaskDrawer({ taskId })                                  编辑已有任务
//   openTaskDrawer({ defaults: { projectId, due, status } })    新建：标题里输入第一个字时才真正创建
//
// 同一时刻只有一个抽屉。所有改动即时保存（文字类稍有延迟），Esc 或点击抽屉以外的地方关闭。
import { h, autoGrow } from '../../core/dom.js';
import { fmtDateTime } from '../../core/dates.js';
import { icon } from '../../core/icons.js';
import { pushOverlay, removeOverlay } from '../../core/overlay.js';
import { add, getState, sel, subscribe, update, remove, restore } from '../../core/store.js';
import { PROJECT_COLORS, checkbox, segmented } from '../../core/ui.js';
import { dateField } from '../../core/datepicker.js';
import { toast } from '../../core/toast.js';
import { debounce, uid } from '../../core/util.js';
import { cx } from '../../core/util.js';
import { confirmDialog, promptDialog } from '../../core/dialog.js';
import { menu } from '../../core/popover.js';
import { renderMarkdown } from '../notes/markdown.js';

let live = null;

export function openTaskDrawer(opts = {}) {
  live?.close(true);
  live = createDrawer(opts);
  return live;
}

export const isDrawerOpen = () => Boolean(live?.isOpen);

/** 切换页面时由 app 调用：把还开着的抽屉关掉（抽屉里的内容都是即时保存的，关掉不会丢） */
export function closeTaskDrawer() {
  live?.close();
}

/** 复制一个任务（子任务都回到未完成） */
export function copyTask(task) {
  return add('tasks', {
    title: `${task.title}（副本）`,
    desc: task.desc ?? '',
    projectId: task.projectId ?? null,
    tags: task.tags ?? [],
    priority: task.priority ?? 'none',
    status: 'todo',
    due: task.due ?? null,
    dueTime: task.dueTime ?? null,
    subtasks: (task.subtasks ?? []).map((sub) => ({ title: sub.title, done: false })),
  })
    .then((item) => {
      toast.show('已复制任务', { action: { label: '打开', onClick: () => openTaskDrawer({ taskId: item.id }) } });
      return item;
    })
    .catch(() => null);
}

const PRIORITIES = ['none', 'high', 'medium', 'low'];
const PRIORITY_NAME = { none: '无', high: '高', medium: '中', low: '低' };
const STATUS_OPTIONS = [
  { value: 'todo', label: '待办' },
  { value: 'doing', label: '进行中' },
  { value: 'done', label: '完成' },
];

function createDrawer({ taskId = null, defaults = {} }) {
  const mount = document.getElementById('overlay-root') ?? document.body;
  const previousFocus = document.activeElement;
  let task = taskId ? getState().tasks.find((item) => item.id === taskId && !item.deletedAt) ?? null : null;
  let creating = null;
  let closed = false;
  const propRow = (label, ...controls) => h('div', { class: 'prop-row' }, h('span', { class: 'prop-label' }, label), h('div', { class: 'prop-controls' }, ...controls));

  /* ---------- 保存 ---------- */
  function ensureTask() {
    if (task) return Promise.resolve(task);
    creating ??= add('tasks', {
      title: titleInput.value.trim() || '新任务',
      projectId: defaults.projectId ?? null,
      due: defaults.due ?? null,
      tags: defaults.tags ?? [],
      priority: defaults.priority ?? 'none',
      status: defaults.status ?? 'todo',
    })
      .then((item) => {
        task = item;
        creating = null;
        return item;
      })
      .catch((error) => {
        creating = null;
        throw error;
      });
    return creating;
  }

  async function patch(changes) {
    try {
      const item = await ensureTask();
      await update('tasks', item.id, changes);
    } catch {
      /* store 已经提示过 */
    }
  }

  /* ---------- 头部 ---------- */
  const closeButton = h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'aria-label': '关闭', onClick: () => close() }, icon('x', { size: 16 }));
  const moreButton = h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'aria-label': '更多操作', disabled: !task, onClick: (event) => moreMenu(event.currentTarget) }, icon('more-horizontal', { size: 16 }));
  const head = h('div', { class: 'drawer-head' }, h('span', { class: 'drawer-title' }, task ? '任务' : '新建任务'), h('div', { class: 'grow' }), moreButton, closeButton);

  function moreMenu(anchor) {
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        { label: '复制任务', icon: 'copy', onClick: () => task && copyTask(task) },
        { type: 'separator' },
        { label: '删除', icon: 'trash', danger: true, onClick: deleteTask },
      ],
    });
  }

  async function deleteTask() {
    if (!task) return;
    const { id, title } = task;
    const ok = await confirmDialog({ title: '删除这个任务？', message: '会移入回收站，可以随时恢复。', confirmText: '删除', danger: true });
    if (!ok) return;
    close(true);
    remove('tasks', id)
      .then(() => toast.undo(`已删除「${title}」`, () => restore('tasks', id).catch(() => {})))
      .catch(() => {});
  }

  /* ---------- 标题 ---------- */
  const doneBox = checkbox({ checked: task?.status === 'done', label: '完成', onChange: (next) => patch({ status: next ? 'done' : 'todo' }) });
  const titleInput = h('textarea', { class: 'drawer-title-input', rows: '1', placeholder: '任务标题', spellcheck: false, 'aria-label': '任务标题' });
  titleInput.value = task?.title ?? defaults.title ?? '';
  const saveTitle = debounce(() => {
    const value = titleInput.value.trim();
    if (task) {
      if (value && value !== task.title) patch({ title: value });
    } else if (value) {
      patch({});
    }
  }, 300);
  titleInput.addEventListener('input', () => {
    autoGrow(titleInput);
    saveTitle();
  });
  titleInput.addEventListener('keydown', (event) => {
    // ⌘/Ctrl + Enter：保存并离开标题框
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      saveTitle.flush();
      titleInput.blur();
    }
  });

  /* ---------- 描述 ---------- */
  const descInput = h('textarea', { class: 'drawer-desc-input', placeholder: '添加描述，支持 Markdown…', spellcheck: false, 'aria-label': '任务描述' });
  descInput.value = task?.desc ?? '';
  const descPreview = h('div', { class: 'md md-compact drawer-desc-preview hidden' });
  const descMode = segmented({
    ariaLabel: '描述的显示方式',
    options: [
      { value: 'edit', label: '编辑' },
      { value: 'preview', label: '预览' },
    ],
    value: 'edit',
    onChange: (value) => {
      const preview = value === 'preview';
      if (preview) {
        saveDesc.flush();
        descPreview.innerHTML = renderMarkdown(descInput.value);
      }
      descInput.classList.toggle('hidden', preview);
      descPreview.classList.toggle('hidden', !preview);
      if (preview) autoGrow(descPreview);
      else descInput.focus();
    },
  });
  const saveDesc = debounce(() => {
    if (task && descInput.value !== (task.desc ?? '')) patch({ desc: descInput.value });
  }, 400);
  descInput.addEventListener('input', () => {
    autoGrow(descInput);
    saveDesc();
  });
  const descBox = h('div', { class: 'drawer-desc' }, h('div', { class: 'drawer-desc-bar' }, h('span', { class: 'tiny muted' }, '描述'), descMode.el), descInput, descPreview);

  /* ---------- 属性：到期 ---------- */
  const timeInput = h('input', { class: 'input input-sm drawer-time', type: 'time', 'aria-label': '到期时间' });
  timeInput.addEventListener('change', () => patch({ dueTime: timeInput.value || null }));
  const timeWrap = h('label', { class: 'drawer-time-wrap hidden' }, timeInput);
  const dueField = dateField({
    value: task?.due ?? defaults.due ?? null,
    onChange: (key) => {
      patch({ due: key, dueTime: key ? timeInput.value || null : null });
      timeWrap.classList.toggle('hidden', !key);
    },
  });

  /* ---------- 属性：优先级 ---------- */
  const priorityBox = h('div', { class: 'prio-chips' });
  const priorityChips = PRIORITIES.map((value) =>
    h(
      'button',
      { class: 'chip chip-sm prio-chip', type: 'button', 'data-value': value, onClick: () => patch({ priority: value }) },
      value === 'none' ? null : h('span', { class: 'flag', 'data-priority': value }, icon('flag', { size: 12 })),
      PRIORITY_NAME[value],
    ),
  );
  priorityBox.append(...priorityChips);

  /* ---------- 属性：项目 ---------- */
  const projectButton = h('button', { class: 'prop-select', type: 'button', onClick: (event) => projectMenu(event.currentTarget) });
  function projectMenu(anchor) {
    const projects = sel.activeProjects(getState());
    menu({
      anchor,
      placement: 'bottom-start',
      items: [
        { label: '无项目', checked: !task?.projectId, onClick: () => patch({ projectId: null }) },
        ...(projects.length ? [{ type: 'separator' }] : []),
        ...projects.map((project) => ({
          label: project.name,
          icon: h('i', { class: 'dot', style: { '--dot': `var(--pc-${project.color || 'slate'})` } }),
          checked: project.id === task?.projectId,
          onClick: () => patch({ projectId: project.id }),
        })),
        { type: 'separator' },
        { label: '新建项目…', icon: 'plus', onClick: createProject },
      ],
    });
  }
  async function createProject() {
    const name = await promptDialog({ title: '新建项目', label: '项目名称', placeholder: '比如：个人成长', validate: (text) => (text ? '' : '请输入项目名称') });
    if (!name) return;
    try {
      const project = await add('projects', { name, color: PROJECT_COLORS[getState().projects.length % PROJECT_COLORS.length] });
      await patch({ projectId: project.id });
    } catch {
      /* store 已经提示过 */
    }
  }

  /* ---------- 属性：标签 ---------- */
  const tagChips = h('span', { class: 'tag-chips' });
  const tagInput = h('input', { class: 'input-bare tag-input', type: 'text', placeholder: '添加标签', autocomplete: 'off', spellcheck: false, 'aria-label': '添加标签' });
  const tagSuggest = h('div', { class: 'tag-suggest hidden', role: 'listbox' });
  const tagEditor = h('div', { class: 'tag-editor' }, tagChips, tagInput);
  let suggestIndex = -1;
  const suggestions = () => {
    const text = tagInput.value.trim().replace(/^#+/, '').toLowerCase();
    const own = task?.tags ?? [];
    return sel
      .tagCounts(getState())
      .map((item) => item.name)
      .filter((name) => !own.includes(name) && (!text || name.toLowerCase().includes(text)))
      .slice(0, 6);
  };
  const paintSuggest = () => {
    const list = suggestIndex < 0 ? [] : suggestions();
    tagSuggest.replaceChildren(...list.map((name, index) => h('div', { class: cx('tag-suggest-item', index === suggestIndex && 'on'), role: 'option' }, name)));
    tagSuggest.classList.toggle('hidden', list.length === 0);
  };
  const addTag = (raw) => {
    const name = String(raw ?? '').trim().replace(/^#+/, '').replace(/[,，]$/, '');
    if (!name) return;
    const own = task?.tags ?? [];
    if (!own.includes(name)) patch({ tags: [...own, name] });
    tagInput.value = '';
    suggestIndex = 0;
    paintSuggest();
  };
  tagInput.addEventListener('input', () => {
    suggestIndex = 0;
    paintSuggest();
  });
  tagInput.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const list = suggestions();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!list.length) return;
      event.preventDefault();
      suggestIndex = (suggestIndex + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      paintSuggest();
    } else if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault();
      addTag(list[suggestIndex] ?? tagInput.value);
    } else if (event.key === ' ' && tagInput.value.trim()) {
      event.preventDefault();
      addTag(list[suggestIndex] ?? tagInput.value);
    } else if (event.key === 'Backspace' && !tagInput.value && task?.tags?.length) {
      event.preventDefault();
      patch({ tags: task.tags.slice(0, -1) });
    } else if (event.key === 'Escape' && !tagSuggest.classList.contains('hidden')) {
      // 先关联想，这一次 Esc 不传给抽屉
      event.stopPropagation();
      suggestIndex = -1;
      paintSuggest();
    }
  });
  tagInput.addEventListener('blur', () => {
    // 延后一点，让联想列表上的点击先执行
    setTimeout(() => {
      suggestIndex = -1;
      paintSuggest();
    }, 150);
  });
  tagSuggest.addEventListener('mousedown', (event) => {
    const item = event.target.closest('.tag-suggest-item');
    if (!item) return;
    event.preventDefault();
    addTag(item.textContent);
    tagInput.focus();
  });
  const tagBox = h('div', { class: 'tag-box' }, tagEditor, tagSuggest);

  /* ---------- 属性：子任务 ---------- */
  const subtaskList = h('div', { class: 'subtask-list' });
  const subtaskAdd = h('input', { class: 'input-bare subtask-add', type: 'text', placeholder: '添加子任务，回车确认', autocomplete: 'off', 'aria-label': '添加子任务' });
  const subtaskCount = h('span', { class: 'tiny muted tnum' });
  const subtasksOf = () => (Array.isArray(task?.subtasks) ? task.subtasks : []);
  const saveSubtasks = (list) => patch({ subtasks: list.map(({ id, title, done }) => ({ id, title, done })) });
  subtaskAdd.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    const title = subtaskAdd.value.trim();
    if (title) saveSubtasks([...subtasksOf(), { id: uid(), title, done: false }]);
    subtaskAdd.value = '';
  });
  const subtaskBox = h('div', { class: 'subtask-box' }, subtaskList, subtaskAdd);

  function paintSubtasks() {
    const list = subtasksOf();
    subtaskCount.textContent = list.length ? `${list.filter((sub) => sub.done).length}/${list.length}` : '';
    // 子任务不多，直接重画；正在编辑的那一行保留输入框的焦点
    const editing = document.activeElement?.closest?.('.subtask-input') ? document.activeElement : null;
    subtaskList.replaceChildren(
      ...list.map((sub) => {
        const box = checkbox({ checked: sub.done, size: 18, label: sub.done ? '标记为未完成' : '完成', onChange: (next) => saveSubtasks(list.map((item) => (item.id === sub.id ? { ...item, done: next } : item))) });
        const field = h('input', { class: 'input-bare subtask-input', type: 'text', value: sub.title, 'aria-label': '子任务' });
        field.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            field.blur();
          }
        });
        field.addEventListener('change', () => {
          const title = field.value.trim();
          if (!title) saveSubtasks(list.filter((item) => item.id !== sub.id));
          else if (title !== sub.title) saveSubtasks(list.map((item) => (item.id === sub.id ? { ...item, title } : item)));
        });
        const node = h('div', { class: cx('subtask', sub.done && 'is-done') }, box.el, field);
        node.dataset.subId = sub.id;
        if (editing && editing.closest('.subtask')?.dataset.subId === sub.id) {
          field.value = editing.value;
          field.focus();
          field.setSelectionRange(field.value.length, field.value.length);
        }
        return node;
      }),
    );
  }

  /* ---------- 状态与页脚 ---------- */
  const statusSwitch = segmented({ ariaLabel: '任务状态', options: STATUS_OPTIONS, value: task?.status ?? defaults.status ?? 'todo', onChange: (value) => patch({ status: value }) });
  const foot = h('div', { class: 'drawer-foot' }, h('span', { class: 'drawer-foot-created' }), h('span', {}, '·'), h('span', { class: 'drawer-foot-updated' }));

  /* ---------- 组装 ---------- */
  const body = h(
    'div',
    { class: 'drawer-body' },
    h('div', { class: 'drawer-title-row' }, doneBox.el, titleInput),
    descBox,
    h(
      'div',
      { class: 'props' },
      propRow('状态', statusSwitch.el),
      propRow('到期', dueField.el, timeWrap),
      propRow('优先级', priorityBox),
      propRow('项目', projectButton),
      propRow('标签', tagBox),
      propRow('子任务', subtaskCount, subtaskBox),
    ),
  );
  const drawer = h('aside', { class: 'drawer task-drawer', role: 'dialog', 'aria-label': task ? '任务详情' : '新建任务' }, head, body, foot);
  const wrap = h('div', { class: 'drawer-wrap' }, h('div', { class: cx('drawer-backdrop', window.innerWidth <= 720 && 'drawer-dim') }), drawer);

  /* ---------- 同步：把任务数据画到各个控件上（正在编辑的输入框不动） ---------- */
  function paint() {
    if (!task) return;
    moreButton.disabled = false;
    head.querySelector('.drawer-title').textContent = '任务';
    statusSwitch.set(task.status);
    doneBox.set(task.status === 'done');
    if (document.activeElement !== titleInput && titleInput.value !== task.title) titleInput.value = task.title;
    autoGrow(titleInput);
    if (document.activeElement !== descInput && descInput.classList.contains('hidden') === false && descInput.value !== (task.desc ?? '')) descInput.value = task.desc ?? '';
    if (descInput.value) autoGrow(descInput);
    dueField.set(task.due ?? null);
    timeWrap.classList.toggle('hidden', !task.due);
    if (document.activeElement !== timeInput && timeInput.value !== (task.dueTime ?? '')) timeInput.value = task.dueTime ?? '';
    for (const chip of priorityChips) {
      chip.classList.toggle('on', chip.dataset.value === (task.priority ?? 'none'));
      chip.setAttribute('aria-pressed', String(chip.dataset.value === (task.priority ?? 'none')));
    }
    const project = task.projectId ? getState().projects.find((item) => item.id === task.projectId) : null;
    projectButton.replaceChildren(
      h('i', { class: 'dot', style: { '--dot': project ? `var(--pc-${project.color || 'slate'})` : 'var(--text-3)' } }),
      h('span', { class: 'truncate' }, project?.name ?? '无项目'),
      icon('chevrons-up-down', { size: 13 }),
    );
    tagChips.replaceChildren(
      ...(task.tags ?? []).map((name) =>
        h(
          'span',
          { class: 'tag-chip' },
          name,
          h('button', { class: 'tag-chip-remove', type: 'button', 'aria-label': `移除标签 ${name}`, onClick: () => patch({ tags: task.tags.filter((item) => item !== name) }) }, icon('x', { size: 11 })),
        ),
      ),
    );
    paintSubtasks();
    foot.replaceChildren(
      h('span', {}, `创建于 ${fmtDateTime(task.createdAt)}`),
      h('span', { class: 'drawer-foot-dot' }, '·'),
      h('span', {}, task.status === 'done' && task.completedAt ? `完成于 ${fmtDateTime(task.completedAt)}` : `更新于 ${fmtDateTime(task.updatedAt)}`),
    );
  }

  function sync() {
    if (!task) return;
    const latest = getState().tasks.find((item) => item.id === task.id);
    // 被删掉（进了回收站或彻底删除）就关掉抽屉
    if (!latest || latest.deletedAt) return close(true);
    task = latest;
    paint();
  }
  const off = subscribe([() => getState().tasks, () => getState().projects], sync);

  /* ---------- 关闭 ---------- */
  function finish() {
    if (closed) return;
    closed = true;
    off();
    if (saveTitle.pending()) saveTitle.flush();
    if (saveDesc.pending()) saveDesc.flush();
    drawer.classList.add('drawer-leaving');
    wrap.querySelector('.drawer-backdrop')?.classList.add('is-leaving');
    wrap.addEventListener('animationend', () => wrap.remove(), { once: true });
    setTimeout(() => wrap.remove(), 420);
    if (live === handle) live = null;
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
  }
  function close() {
    if (closed) return;
    removeOverlay(entry);
  }
  const entry = pushOverlay({ el: drawer, onEscape: () => close(), onClose: finish });
  const handle = { el: drawer, close, get isOpen() { return !closed; } };

  mount.append(wrap);
  if (task) paint();
  autoGrow(titleInput);
  if (descInput.value) autoGrow(descInput);
  titleInput.focus({ preventScroll: true });
  titleInput.setSelectionRange(titleInput.value.length, titleInput.value.length);
  return handle;
}
