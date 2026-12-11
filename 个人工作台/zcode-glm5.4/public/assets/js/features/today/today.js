// 「今日」：每天打开工作台看到的第一屏。
//   快速记一笔（待办 / 任务 / 笔记）→ 今日待办（可勾选、可拖动排序）→ 往日未完成的顺延 → 到期任务
//   右栏：专注计时、本周完成、项目进度、最近笔记
import { h, reconcile } from '../../core/dom.js';
import {
  addDays, diffDays, fmtMonthDay, fmtWeekday, fromKey, greeting, relDate, relTime, startOfWeek, toKey, weekdayChar, WEEKDAY_SHORT,
} from '../../core/dates.js';
import { icon } from '../../core/icons.js';
import { href, navigate } from '../../core/router.js';
import { add, ensureTodos, getState, remove, restore, sel, subscribe, update } from '../../core/store.js';
import { describeParts, parseQuick } from '../../core/parse.js';
import {
  button, checkbox, emptyState, iconButton, page, progressBar, progressRing, sectionHead, segmented,
} from '../../core/ui.js';
import { toast } from '../../core/toast.js';
import { clamp, cx } from '../../core/util.js';
import { sortable } from '../../core/drag.js';
import { openDatePicker } from '../../core/datepicker.js';
import { confirmDialog, openDialog } from '../../core/dialog.js';
import { menu } from '../../core/popover.js';
import { openTaskDrawer } from '../tasks/drawer.js';
import { taskRow } from '../tasks/row.js';
import { focusCard } from '../focus/timer.js';

const PRIORITY_RANK = { high: 0, medium: 1, none: 2, low: 3 };
const CARRY_KEY = 'anto.carryDismissed';

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const byPriority = (a, b) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2) || byOrder(a, b);

const PLACEHOLDERS = {
  todo: '记一笔今天要做的事，回车添加…',
  task: '快速记一个任务：交周报 #工作 !高 ^明天',
  note: '想到什么先记下来，回车存成一篇笔记…',
};

const CAPTION_HINTS = {
  todo: '写 ^明天 可以放到别的日子',
  task: '#标签   !高 / !中 / !低   ^明天   @14:30   /项目',
  note: '回车后保存为笔记，稍后再展开写',
};

/** 重复规则的说法：每天 / 工作日 / 每周一、三 / 每隔 2 天 */
function routineLabel(rule) {
  if (!rule) return '';
  if (rule.type === 'daily') return '每天';
  if (rule.type === 'weekdays') return '工作日';
  if (rule.type === 'weekly') {
    const days = [...(rule.days ?? [])].sort((a, b) => a - b);
    return `每周${days.map((day) => WEEKDAY_SHORT[day - 1]).join('、')}`;
  }
  if (rule.type === 'interval') return `每隔 ${rule.interval || 1} 天`;
  return '';
}

function dailyTemplate(key) {
  return `# ${fmtMonthDay(key)} ${fmtWeekday(key)}\n\n## 今天做了什么\n\n- \n\n## 值得记下来的\n\n- \n\n## 明天想做的\n\n- [ ] \n`;
}

export function mount(root) {
  const offs = [];
  const today = () => getState().today || toKey();
  const activeProjects = () => sel.activeProjects(getState());

  /* ================= 头部 ================= */
  const dayNumber = h('span', { class: 'today-day tnum' });
  const monthLabel = h('span', { class: 'today-month' });
  const weekdayLabel = h('span', { class: 'today-weekday' });
  const greet = h('h1', { class: 'today-greet' });
  const summary = h('div', { class: 'today-summary-text' });
  const ring = progressRing(0, { size: 64, stroke: 5 });
  const ringText = h('div', { class: 'today-ring-text tnum' });
  const hero = h(
    'header',
    { class: 'today-hero' },
    h('div', { class: 'today-date' }, dayNumber, h('div', { class: 'today-date-side' }, monthLabel, weekdayLabel)),
    h(
      'div',
      { class: 'today-summary' },
      h('div', { class: 'grow' }, greet, summary),
      h('div', { class: 'today-ring', title: '今日待办完成情况' }, ring.el, ringText),
    ),
  );

  function renderHero() {
    const date = fromKey(today());
    dayNumber.textContent = String(date.getDate());
    monthLabel.textContent = `${date.getFullYear()}年${date.getMonth() + 1}月`;
    weekdayLabel.textContent = `星期${weekdayChar(date)}`;
    greet.textContent = greeting();
    const todos = sel.todosOn(getState(), today());
    const done = todos.filter((todo) => todo.done).length;
    const total = todos.length;
    const dueToday = sel.openTasks(getState()).filter((task) => task.due && task.due <= today()).length;
    const pending = total - done + dueToday;
    if (total === 0) summary.textContent = '今天还没有安排，从下面记一笔开始';
    else if (pending === 0) summary.textContent = '今天的都做完了，干得漂亮';
    else summary.textContent = `今天还有 ${pending} 件事`;
    ring.set(total ? done / total : 0);
    ringText.textContent = total ? `${done}/${total}` : '—';
  }

  /* ================= 快速记一笔 ================= */
  let captureType = 'todo';
  const captureInput = h('input', {
    class: 'input-bare capture-input',
    type: 'text',
    placeholder: PLACEHOLDERS.todo,
    autocomplete: 'off',
    spellcheck: false,
  });
  const capturePreview = h('div', { class: 'capture-preview' });
  const captureHint = h('span', { class: 'capture-hint' });
  const typeSwitch = segmented({
    ariaLabel: '记一笔的类型',
    options: [
      { value: 'todo', label: '待办' },
      { value: 'task', label: '任务' },
      { value: 'note', label: '笔记' },
    ],
    value: captureType,
    onChange: (value) => {
      captureType = value;
      captureInput.placeholder = PLACEHOLDERS[value];
      renderCapturePreview();
      captureInput.focus();
    },
  });
  const capture = h(
    'div',
    { class: 'capture-wrap' },
    h('div', { class: 'capture' }, typeSwitch.el, captureInput, h('kbd', { class: 'kbd' }, '↵')),
    h('div', { class: 'capture-foot' }, captureHint, capturePreview),
  );

  function renderCapturePreview() {
    const value = captureInput.value.trim();
    captureHint.textContent = CAPTION_HINTS[captureType];
    capturePreview.replaceChildren();
    if (!value) return;
    const parsed = parseQuick(value, { projects: activeProjects(), today: today() });
    for (const part of describeParts(parsed, getState().projects)) {
      if (captureType === 'todo' && part.type !== 'due') continue;
      capturePreview.append(
        h('span', { class: cx('pill', part.tone === 'accent' && 'pill-accent', part.tone === 'high' && 'pill-danger', part.tone === 'medium' && 'pill-warning') }, part.label),
      );
    }
  }

  captureInput.addEventListener('input', renderCapturePreview);
  captureInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    const value = captureInput.value.trim();
    if (!value) return;
    const key = today();
    if (captureType === 'todo') {
      const parsed = parseQuick(value, { projects: activeProjects(), today: key });
      const date = parsed.due && parsed.due >= key ? parsed.due : key;
      add('todos', { title: parsed.title || value, date }).catch(() => {});
      if (date !== key) toast.success(`已安排到${relDate(date, key)}`);
    } else if (captureType === 'task') {
      const parsed = parseQuick(value, { projects: activeProjects(), today: key });
      add('tasks', {
        title: parsed.title || value,
        tags: parsed.tags,
        priority: parsed.priority,
        due: parsed.due,
        dueTime: parsed.dueTime,
        projectId: parsed.projectId ?? null,
      }).catch(() => {});
    } else {
      add('notes', { title: '', body: `${value}\n` })
        .then((note) => toast.show('已记到笔记里', { action: { label: '打开', onClick: () => navigate(href(`/note/${encodeURIComponent(note.id)}`)) } }))
        .catch(() => {});
    }
    captureInput.value = '';
    renderCapturePreview();
  });

  /* ================= 往日未完成：顺延 ================= */
  const carryText = h('span', { class: 'carry-text' });
  const carryBox = h(
    'div',
    { class: 'carry hidden', role: 'status' },
    icon('history', { size: 18 }),
    carryText,
    h('button', { class: 'btn btn-sm btn-soft', type: 'button', onClick: () => carryOver(true) }, '顺延到今天'),
    h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onClick: dismissCarry }, '忽略'),
  );

  async function carryOver(notify) {
    const stale = sel.staleTodos(getState(), today());
    for (const todo of stale) {
      await update('todos', todo.id, { date: today() }).catch(() => {});
    }
    if (notify && stale.length) toast.success(`已把 ${stale.length} 件事顺延到今天`);
  }

  function dismissCarry() {
    try {
      localStorage.setItem(CARRY_KEY, today());
    } catch {
      /* 存不进去就只在这次会话里忽略 */
    }
    renderCarry();
  }

  function renderCarry() {
    const stale = sel.staleTodos(getState(), today());
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(CARRY_KEY) === today();
    } catch {
      dismissed = false;
    }
    const visible = getState().settings.todo.carryOver === 'ask' && !dismissed && stale.length > 0;
    carryBox.classList.toggle('hidden', !visible);
    if (!visible) return;
    const names = stale.slice(0, 3).map((todo) => `「${todo.title}」`).join('');
    carryText.textContent = `往日还有 ${stale.length} 件事没做完：${names}${stale.length > 3 ? '…' : ''}`;
  }

  /* ================= 今日待办 ================= */
  const todoHead = sectionHead({
    title: '今日待办',
    actions: iconButton('repeat', { label: '重复出现的待办', tip: '重复出现的待办', size: 'sm', onClick: openRoutines }),
  });
  const todoList = h('div', { class: 'todo-list' });
  const doneHead = h('button', { class: 'todo-done-head', type: 'button' });
  const doneList = h('div', { class: 'list-card todo-done-list' });
  const doneBox = h('div', { class: 'todo-done hidden' }, doneHead, doneList);
  const todoEmpty = emptyState({ icon: 'sun', title: '今天还没有待办', text: '在上面输入一行，回车就能加进来' });
  let doneOpen = false;
  doneHead.addEventListener('click', () => {
    doneOpen = !doneOpen;
    renderTodos();
  });

  function createTodoRow(todo, { doneList: isDone } = {}) {
    const node = h('div', { class: 'list-row todo-row', dataset: { id: todo.id } });
    node._done = isDone;
    const box = checkbox({ onChange: (next) => toggleTodo(node, next) });
    const title = h('span', { class: 'todo-title truncate' });
    const flags = h('span', { class: 'todo-flags' });
    const time = h('span', { class: 'todo-time tiny muted' });
    const more = iconButton('more-horizontal', { label: '更多操作', size: 'sm', onClick: (event) => todoMenu(node._todo, event.currentTarget) });
    node._parts = { box, title, flags, time };
    node.append(
      box.el,
      title,
      flags,
      h('div', { class: 'row-actions' }, time, isDone ? null : h('span', { class: 'grip', title: '拖动排序' }, icon('grip', { size: 15 })), more),
    );
    updateTodoRow(node, todo);
    return node;
  }

  function updateTodoRow(node, todo) {
    const { box, title, flags, time } = node._parts;
    node._todo = todo;
    box.set(todo.done);
    box.el.setAttribute('aria-label', todo.done ? '标记为未完成' : '完成');
    title.textContent = todo.title;
    title.title = todo.title;
    node.toggleAttribute('data-done', todo.done);
    if (!node._timer) node.classList.remove('is-completing');

    const state = getState();
    const parts = [];
    if (todo.routineId) {
      const routine = state.routines.find((item) => item.id === todo.routineId);
      parts.push(h('span', { class: 'todo-flag', title: '重复出现的待办' }, icon('repeat', { size: 13 }), routineLabel(routine?.rule)));
    }
    if (todo.taskId) {
      const task = state.tasks.find((item) => item.id === todo.taskId && !item.deletedAt);
      if (task) {
        parts.push(
          h(
            'button',
            { class: 'todo-flag is-link', type: 'button', title: `关联任务：${task.title}`, onClick: () => openTaskDrawer({ taskId: task.id }) },
            icon('link', { size: 13 }),
            '任务',
          ),
        );
      }
    }
    flags.replaceChildren(...parts);
    time.textContent = node._done && todo.doneAt ? `完成于 ${relTime(todo.doneAt)}` : '';
  }

  function toggleTodo(node, next) {
    const todo = node._todo;
    if (!todo) return;
    const { box } = node._parts;
    // 划掉的动画还没走完时再点一次，等于取消
    if (node._timer) {
      clearTimeout(node._timer);
      node._timer = null;
      node.classList.remove('is-completing');
      box.set(false);
      return;
    }
    if (next) {
      node.classList.add('is-completing');
      node._timer = setTimeout(() => {
        node._timer = null;
        update('todos', todo.id, { done: true }).catch(() => {
          node.classList.remove('is-completing');
          box.set(false);
        });
      }, 380);
    } else {
      update('todos', todo.id, { done: false }).catch(() => {});
    }
  }

  function todoMenu(todo, anchor) {
    const key = today();
    const isRoutine = Boolean(todo.routineId);
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        {
          label: '推迟到明天',
          icon: 'calendar',
          onClick: () => update('todos', todo.id, { date: addDays(key, 1) }).then(() => toast.success('已推迟到明天')).catch(() => {}),
        },
        {
          label: '改期…',
          icon: 'clock',
          onClick: () => openDatePicker({ anchor, value: todo.date, onSelect: (date) => date && update('todos', todo.id, { date }).catch(() => {}) }),
        },
        { type: 'separator' },
        isRoutine ? { label: '今天跳过', icon: 'circle-x', onClick: () => removeWithUndo(todo, `已跳过今天的「${todo.title}」`) } : { label: '转为任务', icon: 'arrow-right', onClick: () => promoteTodo(todo) },
        ...(todo.taskId ? [{ label: '打开关联任务', icon: 'external-link', onClick: () => openTaskDrawer({ taskId: todo.taskId }) }] : []),
        { type: 'separator' },
        { label: '删除', icon: 'trash', danger: true, onClick: () => removeWithUndo(todo, `已删除「${todo.title}」`) },
      ],
    });
  }

  function removeWithUndo(todo, message) {
    return remove('todos', todo.id)
      .then(() => toast.undo(message, () => restore('todos', todo.id).catch(() => {})))
      .catch(() => {});
  }

  async function promoteTodo(todo) {
    try {
      const task = await add('tasks', { title: todo.title, due: todo.date });
      await update('todos', todo.id, { taskId: task.id });
      toast.show(`已转成任务「${todo.title}」`, { action: { label: '打开', onClick: () => openTaskDrawer({ taskId: task.id }) } });
    } catch {
      /* store 已经提示过 */
    }
  }

  function renderTodos() {
    const items = sel.todosOn(getState(), today());
    const open = items.filter((todo) => !todo.done).sort(byOrder);
    const done = items.filter((todo) => todo.done).sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
    todoHead.setCount(open.length);
    todoEmpty.classList.toggle('hidden', open.length > 0);
    reconcile(todoList, open, { create: (todo) => createTodoRow(todo), update: updateTodoRow });
    reconcile(doneList, done, { create: (todo) => createTodoRow(todo, { doneList: true }), update: updateTodoRow });
    doneBox.classList.toggle('hidden', done.length === 0);
    doneBox.classList.toggle('open', doneOpen);
    doneHead.replaceChildren(icon('chevron-right', { size: 15 }), h('span', {}, `已完成 ${done.length}`));
  }

  /* ================= 到期任务 ================= */
  const dueGroups = ['overdue', 'today', 'soon'].map((name) => ({
    name,
    title: { overdue: '已逾期', today: '今天到期', soon: '接下来 7 天' }[name],
    tone: { overdue: 'danger', today: 'warning', soon: '' }[name],
    head: null,
    list: h('div', { class: 'list-card' }),
    section: null,
  }));
  const dueAllClear = h('div', { class: 'due-clear' }, icon('circle-check', { size: 16 }), h('span', {}, '近期没有到期的任务'));
  const dueBox = h(
    'section',
    { class: 'today-due' },
    ...dueGroups.map((group) => {
      group.head = sectionHead({ title: group.title, cls: group.tone ? `due-head is-${group.tone}` : '' });
      group.section = h('div', { class: 'section due-section' }, group.head.el, group.list);
      return group.section;
    }),
    dueAllClear,
  );

  function renderDue() {
    const key = today();
    const open = sel.openTasks(getState()).filter((task) => task.due);
    const byDue = (a, b) => a.due.localeCompare(b.due) || byPriority(a, b);
    const buckets = {
      overdue: open.filter((task) => task.due < key).sort(byDue),
      today: open.filter((task) => task.due === key).sort(byPriority),
      soon: open.filter((task) => task.due > key && diffDays(task.due, key) < 7).sort(byDue),
    };
    let any = false;
    for (const group of dueGroups) {
      const items = buckets[group.name];
      any = any || items.length > 0;
      group.section.classList.toggle('hidden', items.length === 0);
      group.head.setCount(items.length);
      // 这些行只读，数据变了直接重画
      group.list.replaceChildren(...items.map((task) => taskRow(task)));
    }
    dueAllClear.classList.toggle('hidden', any);
  }

  /* ================= 右栏 ================= */
  const weekChart = h('div', { class: 'week-chart' });
  const weekTotal = h('span', { class: 'aside-sub' });
  const weekCard = h(
    'div',
    { class: 'card aside-card' },
    h('div', { class: 'aside-head' }, h('span', { class: 'aside-title' }, icon('zap', { size: 15 }), '本周完成'), weekTotal),
    weekChart,
  );

  function renderWeek() {
    const state = getState();
    const key = today();
    const counts = new Map();
    for (const event of state.events) {
      if (event.kind === 'subtask') continue;
      const day = toKey(new Date(event.at));
      if (day > key) continue;
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    const start = startOfWeek(key, state.settings.weekStart);
    const days = Array.from({ length: 7 }, (_, index) => {
      const day = addDays(start, index);
      return { key: day, count: counts.get(day) ?? 0 };
    });
    const max = Math.max(1, ...days.map((day) => day.count));
    weekChart.replaceChildren(
      ...days.map((day) => {
        const isToday = day.key === key;
        const future = day.key > key;
        const height = future || !day.count ? '0%' : `${Math.max(16, (day.count / max) * 100)}%`;        return h(
          'div',
          { class: cx('week-col', isToday && 'is-today', future && 'is-future'), title: `${fmtWeekday(day.key)} · 完成 ${day.count} 项` },
          h('div', { class: 'week-bar-wrap' }, h('i', { class: 'week-bar', style: { height } }), day.count ? h('span', { class: 'week-count' }, day.count) : null),
          h('span', { class: 'week-label' }, isToday ? '今天' : weekdayChar(day.key)),
        );
      }),
    );
    const total = days.filter((day) => day.key <= key).reduce((sum, day) => sum + day.count, 0);
    weekTotal.textContent = `${total} 项`;
  }

  const projectList = h('div', { class: 'aside-list' });
  const projectCard = h(
    'div',
    { class: 'card aside-card' },
    h('div', { class: 'aside-head' }, h('span', { class: 'aside-title' }, icon('layers', { size: 15 }), '项目'), h('a', { class: 'aside-link', href: href('/projects') }, '全部')),
    projectList,
  );

  function renderProjects() {
    const state = getState();
    const tasks = state.tasks.filter((task) => !task.deletedAt);
    const items = sel
      .activeProjects(state)
      .map((project) => {
        const own = tasks.filter((task) => task.projectId === project.id);
        return { project, done: own.filter((task) => task.status === 'done').length, total: own.length };
      })
      .sort((a, b) => b.total - a.total || byOrder(a.project, b.project))
      .slice(0, 5);
    projectCard.classList.toggle('hidden', items.length === 0);
    reconcile(projectList, items, {
      key: ({ project }) => project.id,
      create: ({ project }) => {
        const bar = progressBar(0, { tone: `var(--pc-${project.color || 'slate'})` });
        const node = h(
          'a',
          { class: 'project-line' },
          h('i', { class: 'dot', style: { '--dot': `var(--pc-${project.color || 'slate'})` } }),
          h('span', { class: 'project-name' }),
          bar.el,
          h('span', { class: 'project-count tnum' }),
        );
        node._bar = bar;
        return node;
      },
      update: (node, { project, done, total }) => {
        node.href = href(`/project/${encodeURIComponent(project.id)}`);
        node.querySelector('.project-name').textContent = project.name;
        node.querySelector('.project-count').textContent = `${done}/${total}`;
        node._bar.set(total ? done / total : 0);
      },
    });
  }

  const noteList = h('div', { class: 'aside-list' });
  const noteCard = h(
    'div',
    { class: 'card aside-card' },
    h(
      'div',
      { class: 'aside-head' },
      h('span', { class: 'aside-title' }, icon('notebook', { size: 15 }), '最近笔记'),
      h('button', { class: 'aside-link', type: 'button', onClick: openDailyNote }, icon('pencil', { size: 13 }), '写日记'),
    ),
    noteList,
  );

  async function openDailyNote() {
    const key = today();
    const title = `${fmtMonthDay(key)} ${fmtWeekday(key)}`;
    const existing = getState().notes.find((note) => !note.deletedAt && note.title === title && (note.tags ?? []).includes('日记'));
    if (existing) {
      navigate(href(`/note/${encodeURIComponent(existing.id)}`));
      return;
    }
    try {
      const note = await add('notes', { title, tags: ['日记'], body: dailyTemplate(key) });
      navigate(href(`/note/${encodeURIComponent(note.id)}`));
    } catch {
      /* store 已经提示过 */
    }
  }

  function renderNotes() {
    const notes = sel
      .notesOf(getState())
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
      .slice(0, 4);
    noteCard.classList.toggle('hidden', notes.length === 0);
    reconcile(noteList, notes, {
      create: (note) => h('a', { class: 'note-line' }, icon('file-text', { size: 15 }), h('span', { class: 'note-name truncate' }), h('span', { class: 'note-time' })),
      update: (node, note) => {
        node.href = href(`/note/${encodeURIComponent(note.id)}`);
        const name = node.querySelector('.note-name');
        name.textContent = note.title || '无标题';
        name.classList.toggle('muted', !note.title);
        node.title = note.title || '无标题';
        node.querySelector('.note-time').textContent = relTime(note.updatedAt);
      },
    });
  }

  /* ================= 重复出现的待办 ================= */
  function openRoutines() {
    const list = h('div', { class: 'routine-list' });
    let editingId = null;
    let ruleType = 'daily';
    let days = [1];

    const titleInput = h('input', { class: 'input', placeholder: '比如：晨间复盘、整理收件箱', maxlength: 200, autofocus: true });
    const intervalInput = h('input', { class: 'input input-sm', type: 'number', min: 1, max: 365, value: 2, 'aria-label': '间隔天数' });
    const dayChips = h('div', { class: 'routine-days' });
    const error = h('div', { class: 'routine-error hidden', role: 'alert' });
    const saveButton = button('添加', { icon: 'plus', kind: 'primary', onClick: saveRoutine });
    const intervalBox = h('label', { class: 'routine-interval' }, '每 ', intervalInput, ' 天一次');
    const ruleSwitch = segmented({
      ariaLabel: '重复方式',
      options: [
        { value: 'daily', label: '每天' },
        { value: 'weekdays', label: '工作日' },
        { value: 'weekly', label: '每周几' },
        { value: 'interval', label: '每隔几天' },
      ],
      value: ruleType,
      onChange: (value) => {
        ruleType = value;
        syncForm();
      },
    });

    function syncForm() {
      ruleSwitch.set(ruleType);
      dayChips.classList.toggle('hidden', ruleType !== 'weekly');
      intervalBox.classList.toggle('hidden', ruleType !== 'interval');
    }

    function showError(message) {
      error.textContent = message;
      error.classList.toggle('hidden', !message);
    }

    function paintChips() {
      for (const node of dayChips.children) node.classList.toggle('on', days.includes(Number(node.dataset.day)));
    }

    function resetForm() {
      editingId = null;
      titleInput.value = '';
      ruleType = 'daily';
      days = [1];
      intervalInput.value = 2;
      saveButton.replaceChildren(icon('plus', { size: 16 }), '添加');
      showError('');
      syncForm();
      paintChips();
    }

    function currentRule() {
      if (ruleType === 'weekly') return { type: 'weekly', days: [...days].sort((a, b) => a - b) };
      if (ruleType === 'interval') return { type: 'interval', interval: clamp(Number(intervalInput.value) || 1, 1, 365) };
      return { type: ruleType };
    }

    async function saveRoutine() {
      const title = titleInput.value.trim();
      if (!title) return showError('先写清楚要做什么');
      if (ruleType === 'weekly' && days.length === 0) return showError('至少选一天');
      const isEdit = Boolean(editingId);
      try {
        if (isEdit) await update('routines', editingId, { title, rule: currentRule() });
        else await add('routines', { title, rule: currentRule() });
        // 让今天的待办里立刻出现这一条
        await ensureTodos(today());
        resetForm();
        renderList();
        toast.success(isEdit ? '已更新' : '已添加');
      } catch {
        /* store 已经提示过 */
      }
    }

    function editRoutine(item) {
      editingId = item.id;
      titleInput.value = item.title;
      ruleType = item.rule?.type ?? 'daily';
      days = [...(item.rule?.days ?? [1])];
      intervalInput.value = item.rule?.interval ?? 2;
      saveButton.replaceChildren(icon('check', { size: 16 }), '保存');
      showError('');
      syncForm();
      paintChips();
      titleInput.focus();
    }

    async function toggleRoutine(item) {
      await update('routines', item.id, { archived: !item.archived }).catch(() => {});
      renderList();
    }

    async function deleteRoutine(item) {
      const ok = await confirmDialog({
        title: '删除这条重复待办？',
        message: '今天起还没完成的实例会一起移入回收站，已经完成的记录保留。',
        danger: true,
        confirmText: '删除',
      });
      if (!ok) return;
      await remove('routines', item.id).catch(() => {});
      if (editingId === item.id) resetForm();
      renderList();
    }

    function renderList() {
      const routines = [...getState().routines].sort((a, b) => Number(a.archived) - Number(b.archived) || byOrder(a, b));
      list.replaceChildren(
        ...(routines.length
          ? routines.map((item) =>
              h(
                'div',
                { class: cx('routine-item', item.archived && 'is-archived') },
                h('i', { class: 'dot', style: { '--dot': item.archived ? 'var(--text-3)' : 'var(--accent)' } }),
                h('div', { class: 'grow' }, h('div', { class: 'routine-name truncate' }, item.title), h('div', { class: 'tiny muted' }, routineLabel(item.rule))),
                h('button', { class: 'btn btn-ghost btn-xs', type: 'button', onClick: () => editRoutine(item) }, '编辑'),
                h('button', { class: 'btn btn-ghost btn-xs', type: 'button', onClick: () => toggleRoutine(item) }, item.archived ? '启用' : '停用'),
                h(
                  'button',
                  { class: 'btn btn-ghost btn-icon btn-xs is-danger', type: 'button', 'aria-label': '删除', onClick: () => deleteRoutine(item) },
                  icon('trash', { size: 13 }),
                ),
              ),
            )
          : [h('div', { class: 'routine-empty' }, '还没有重复出现的待办。比如：每个工作日整理收件箱、每周一写周报。')]),
      );
    }

    dayChips.append(
      ...WEEKDAY_SHORT.map((label, index) => {
        const day = index + 1;
        return h(
          'button',
          {
            class: 'chip chip-sm',
            type: 'button',
            'data-day': day,
            onClick: () => {
              days = days.includes(day) ? days.filter((item) => item !== day) : [...days, day];
              paintChips();
            },
          },
          label,
        );
      }),
    );

    syncForm();
    paintChips();
    renderList();
    return openDialog({
      title: '重复出现的待办',
      width: 600,
      content: h(
        'div',
        { class: 'routines' },
        h('div', { class: 'routine-tip' }, '设置一次，到了日子它就会自动出现在那天的待办里。'),
        h('div', { class: 'routine-form' }, titleInput, ruleSwitch.el, dayChips, intervalBox, saveButton),
        error,
        h('div', { class: 'divider' }),
        list,
      ),
    });
  }

  /* ================= 组装 ================= */
  const card = focusCard();
  const aside = h('aside', { class: 'today-aside' }, card, weekCard, projectCard, noteCard);
  const main = h(
    'div',
    { class: 'today-main' },
    carryBox,
    h('section', { class: 'section' }, todoHead.el, h('div', { class: 'list-card today-todos' }, todoList), todoEmpty, doneBox),
    dueBox,
  );
  root.append(page({ cls: 'today-page' }, hero, capture, h('div', { class: 'today-grid' }, main, aside)));

  const destroySort = sortable(todoList, {
    itemSelector: '.todo-row',
    handleSelector: '.grip',
    onDrop: ({ item, to, before }) => {
      // drag.js 在回调前把界面恢复了原样，所以新顺序要用 before 算出来
      const ids = [...to.children].map((node) => node.dataset.id);
      const id = item.dataset.id;
      const rest = ids.filter((value) => value !== id);
      rest.splice(before ? rest.indexOf(before.dataset.id) : rest.length, 0, id);
      reorder('todos', rest).catch(() => {});
    },
  });

  offs.push(
    subscribe([() => getState().todos, () => getState().today], () => {
      renderHero();
      renderTodos();
      renderCarry();
    }),
    subscribe([() => getState().tasks, () => getState().projects], () => {
      renderHero();
      renderDue();
    }),
    subscribe(() => getState().settings, () => {
      renderCarry();
      renderWeek();
    }),
    subscribe([() => getState().events, () => getState().today], renderWeek),
    subscribe([() => getState().projects, () => getState().tasks], renderProjects),
    subscribe(() => getState().notes, renderNotes),
  );

  renderHero();
  renderCapturePreview();
  renderCarry();
  renderTodos();
  renderDue();
  renderWeek();
  renderProjects();
  renderNotes();

  // 进入页面时让服务端把今天的重复待办补齐
  ensureTodos(today()).catch(() => {});
  if (getState().settings.todo.carryOver === 'auto' && sel.staleTodos(getState(), today()).length) carryOver(false);

  return {
    unmount() {
      for (const off of offs) off();
      destroySort();
      card._destroyFocus?.();
    },
  };
}
