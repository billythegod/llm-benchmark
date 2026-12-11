// Task detail drawer. Opens over any page. Text fields save automatically after a short pause.

import { h, rebuild } from '../core/dom.js';
import { icon } from '../core/icons.js';
import {
  addTaskItem,
  deleteTask,
  deleteTaskItem,
  getState,
  subscribe,
  updateTask,
  updateTaskItem,
} from '../core/store.js';
import { confirmDialog, registerOverlay, reportError, toast } from '../core/feedback.js';
import { registerFlush } from '../core/flush.js';
import { PRIORITY_LABEL, PRIORITY_OPTIONS, STATUS_LABEL, STATUS_ORDER, projectSummary, tagSummary, taskProgress } from '../lib/domain.js';
import { addDays, formatDateTime, todayISO } from '../lib/dates.js';
import { checkCircle, iconButton, progressBar, segmented } from './ui.js';
import { tagInput } from './tag-input.js';

const SAVE_DELAY = 700;
let active = null;
let sequence = 0;

export function openTaskDrawer(taskId) {
  const exists = getState().tasks.some((task) => task.id === taskId);
  if (!exists) {
    toast('找不到这个任务，它可能已被删除。', { tone: 'error' });
    return;
  }
  if (active && active.taskId === taskId) {
    active.focus();
    return;
  }
  closeTaskDrawer();
  active = createDrawer(taskId);
}

export function closeTaskDrawer() {
  if (!active) return;
  const drawer = active;
  active = null;
  drawer.close();
}

export function isTaskDrawerOpen() {
  return active !== null;
}

const field = (label, ...content) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), ...content);

function createDrawer(taskId) {
  const previouslyFocused = document.activeElement;
  const id = ++sequence;
  const current = () => getState().tasks.find((task) => task.id === taskId) ?? null;
  const initial = current();
  const pending = {};
  let timer = null;
  let itemsSignature = JSON.stringify(initial.items);
  let closed = false;
  let unsubscribe = () => {};
  let unregister = () => {};

  const saveStatus = h('span', { class: 'drawer-saved', 'aria-live': 'polite' }, '修改会自动保存');
  const meta = h('p', { class: 'drawer-meta' });

  const refreshMeta = () => {
    const task = current();
    if (!task) return;
    meta.textContent = `创建于 ${formatDateTime(task.createdAt)} · 更新于 ${formatDateTime(task.updatedAt)}`;
  };

  const safeUpdate = async (patch, options) => {
    try {
      await updateTask(taskId, patch, options);
      refreshMeta();
    } catch (err) {
      reportError(err);
    }
  };

  // ---- title and description (debounced) -----------------------------------

  const flush = (options) => {
    clearTimeout(timer);
    timer = null;
    const keys = Object.keys(pending);
    if (keys.length === 0) return;
    const patch = {};
    for (const key of keys) {
      patch[key] = pending[key];
      delete pending[key];
    }
    if ('title' in patch) {
      patch.title = patch.title.trim();
      if (!patch.title) {
        titleInput.value = current()?.title ?? '';
        toast('标题不能为空，已恢复原来的标题。', { tone: 'error' });
        delete patch.title;
      }
    }
    if (Object.keys(patch).length > 0) safeUpdate(patch, options);
  };

  const unregisterFlush = registerFlush(() => flush({ keepalive: true }));

  const schedule = (key, value) => {
    pending[key] = value;
    clearTimeout(timer);
    timer = setTimeout(flush, SAVE_DELAY);
  };

  const titleInput = h('input', {
    type: 'text',
    class: 'drawer-title',
    value: initial.title,
    maxlength: 200,
    placeholder: '任务标题',
    'aria-label': '任务标题',
    'data-focus-key': `drawer-title-${id}`,
    oninput: (event) => schedule('title', event.target.value),
    onblur: () => flush(),
    onkeydown: (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        event.target.blur();
      }
    },
  });

  const descInput = h('textarea', {
    class: 'drawer-desc',
    rows: 5,
    value: initial.description,
    maxlength: 20000,
    placeholder: '补充说明、背景、链接……',
    'aria-label': '任务描述',
    oninput: (event) => schedule('description', event.target.value),
    onblur: () => flush(),
  });

  // ---- status and priority -------------------------------------------------

  const statusSlot = h('div', { class: 'drawer-control' });
  const renderStatus = (value = current()?.status) => {
    statusSlot.replaceChildren(
      segmented({
        label: '任务状态',
        value,
        options: STATUS_ORDER.map((key) => ({ value: key, label: STATUS_LABEL[key] })),
        onChange: (next) => {
          renderStatus(next);
          safeUpdate({ status: next });
        },
      }),
    );
  };

  const prioritySlot = h('div', { class: 'drawer-control' });
  const renderPriority = (value = current()?.priority) => {
    prioritySlot.replaceChildren(
      segmented({
        label: '优先级',
        value,
        options: PRIORITY_OPTIONS.map((key) => ({ value: key, label: PRIORITY_LABEL[key] })),
        onChange: (next) => {
          renderPriority(next);
          safeUpdate({ priority: next });
        },
      }),
    );
  };

  // ---- due date, project, tags ---------------------------------------------

  const dueInput = h('input', {
    type: 'date',
    class: 'drawer-input',
    value: initial.dueDate ?? '',
    'aria-label': '截止日期',
    onchange: (event) => safeUpdate({ dueDate: event.target.value || null }),
  });

  const quickDue = [
    ['今天', () => todayISO()],
    ['明天', () => addDays(todayISO(), 1)],
    ['下周', () => addDays(todayISO(), 7)],
    ['清除', () => null],
  ].map(([label, pick]) =>
    h(
      'button',
      {
        type: 'button',
        class: 'chip-btn',
        onclick: () => {
          const value = pick();
          dueInput.value = value ?? '';
          safeUpdate({ dueDate: value });
        },
      },
      label,
    ),
  );

  const projectListId = `drawer-projects-${id}`;
  const projectInput = h('input', {
    type: 'text',
    class: 'drawer-input',
    value: initial.project,
    maxlength: 40,
    placeholder: '无项目',
    list: projectListId,
    'aria-label': '项目',
    onchange: (event) => safeUpdate({ project: event.target.value.trim() }),
    onkeydown: (event) => {
      if (event.key === 'Enter') event.target.blur();
    },
  });

  const tagField = tagInput({
    tags: initial.tags,
    label: '任务标签',
    suggestions: tagSummary([...getState().tasks, ...getState().notes]).map((tag) => tag.name),
    onChange: (next) => safeUpdate({ tags: next }),
  });

  // ---- checklist -----------------------------------------------------------

  const checklistHead = h('div', { class: 'checklist-head' });
  const checklistList = h('ul', { class: 'checklist' });

  const itemRow = (item) =>
    h(
      'li',
      { class: `checklist-row${item.done ? ' is-done' : ''}` },
      checkCircle({
        checked: item.done,
        label: item.done ? '标记为未完成' : '标记为已完成',
        focusKey: `item-check-${item.id}`,
        onToggle: (done) => updateTaskItem(item.id, { done }).catch(reportError),
      }),
      h('input', {
        type: 'text',
        class: 'item-text',
        value: item.text,
        maxlength: 300,
        'aria-label': '检查项内容',
        'data-focus-key': `item-text-${item.id}`,
        onchange: (event) => {
          const text = event.target.value.trim();
          if (!text) {
            event.target.value = item.text;
            return;
          }
          if (text !== item.text) updateTaskItem(item.id, { text }).catch(reportError);
        },
        onkeydown: (event) => {
          if (event.key === 'Enter') event.target.blur();
        },
      }),
      h(
        'button',
        {
          type: 'button',
          class: 'icon-btn row-action',
          'aria-label': '删除检查项',
          title: '删除',
          onclick: () => deleteTaskItem(item.id).catch(reportError),
        },
        icon('x', 'icon icon-sm'),
      ),
    );

  const renderChecklist = () => {
    const task = current();
    if (!task) return;
    const progress = taskProgress(task);
    checklistHead.replaceChildren(
      h('span', { class: 'checklist-title' }, '检查项'),
      h('span', { class: 'checklist-count' }, progress.total ? `${progress.done}/${progress.total}` : '暂无'),
      progress.total ? h('div', { class: 'checklist-progress' }, progressBar((progress.done / progress.total) * 100)) : null,
    );
    rebuild(checklistList, () => checklistList.replaceChildren(...task.items.map(itemRow)));
  };

  const addInput = h('input', {
    type: 'text',
    class: 'checklist-add',
    placeholder: '添加检查项，按回车保存',
    maxlength: 300,
    'aria-label': '添加检查项',
    'data-focus-key': `drawer-item-add-${id}`,
    onkeydown: async (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      const text = event.target.value.trim();
      if (!text) return;
      event.target.value = '';
      try {
        await addTaskItem(taskId, text);
      } catch (err) {
        event.target.value = text;
        reportError(err);
      }
    },
  });

  // ---- layout --------------------------------------------------------------

  const removeTask = async () => {
    const task = current();
    if (!task) return;
    const confirmed = await confirmDialog({
      title: '删除这个任务？',
      message: `“${task.title}”和它的检查项都会被删除，无法恢复。`,
      confirmLabel: '删除',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteTask(taskId);
      toast('任务已删除');
      closeTaskDrawer();
    } catch (err) {
      reportError(err);
    }
  };

  const projectOptions = projectSummary(getState().tasks, getState().notes).map((item) =>
    h('option', { value: item.name }),
  );

  const panel = h(
    'aside',
    { class: 'drawer', role: 'dialog', 'aria-label': '任务详情' },
    h(
      'header',
      { class: 'drawer-header' },
      h('div', { class: 'drawer-kicker' }, '任务详情', saveStatus),
      iconButton({ iconName: 'x', label: '关闭（Esc）', onClick: () => closeTaskDrawer() }),
    ),
    h(
      'div',
      { class: 'drawer-scroll' },
      titleInput,
      h(
        'div',
        { class: 'field-grid' },
        field('状态', statusSlot),
        field('优先级', prioritySlot),
        field('截止日期', h('div', { class: 'due-field' }, dueInput, h('div', { class: 'chip-row' }, quickDue))),
        field('项目', projectInput, h('datalist', { id: projectListId }, projectOptions)),
      ),
      field('标签', tagField),
      field('描述', descInput),
      h('section', { class: 'checklist-section' }, checklistHead, checklistList, addInput),
    ),
    h(
      'footer',
      { class: 'drawer-footer' },
      meta,
      h(
        'button',
        { type: 'button', class: 'btn btn-danger-ghost', onclick: removeTask },
        icon('trash', 'icon icon-sm'),
        '删除任务',
      ),
    ),
  );

  const layer = h(
    'div',
    { class: 'drawer-layer' },
    h('div', {
      class: 'drawer-backdrop',
      onmousedown: () => closeTaskDrawer(),
    }),
    panel,
  );

  renderStatus(initial.status);
  renderPriority(initial.priority);
  renderChecklist();
  refreshMeta();
  document.body.append(layer);
  requestAnimationFrame(() => layer.classList.add('is-open'));

  unregister = registerOverlay({ close: () => closeTaskDrawer() });
  unsubscribe = subscribe(() => {
    if (closed) return;
    const task = current();
    if (!task) {
      closeTaskDrawer();
      return;
    }
    const signature = JSON.stringify(task.items);
    if (signature !== itemsSignature) {
      itemsSignature = signature;
      renderChecklist();
    }
    refreshMeta();
  });

  titleInput.focus({ preventScroll: true });

  return {
    taskId,
    focus() {
      titleInput.focus();
    },
    close() {
      if (closed) return;
      closed = true;
      flush();
      unregisterFlush();
      unsubscribe();
      unregister();
      layer.remove();
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    },
  };
}
