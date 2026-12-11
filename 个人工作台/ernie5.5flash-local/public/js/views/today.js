/* 今日视图：问候 + 进度 + 专注 + 今日清单 + 今日任务 + 习惯打卡 */

import { store, habitDoneOn, focusTodayMinutes } from '../store.js';
import {
  esc,
  icon,
  todayKey,
  addDays,
  fmtCN,
  weekday,
  weekNumber,
  greeting,
  greetingName,
  relativeDue,
  clamp,
} from '../util.js';
import { toast, emptyState, projectChip, priorityDot, confirmDialog } from '../ui.js';
import { openTaskModal, openHabitModal } from '../actions.js';

/* 视图状态（跨重渲染保留） */
const state = {
  date: todayKey(),
  focus: {
    duration: Number(store.data?.settings?.focusMinutes || 25) * 60,
    remaining: Number(store.data?.settings?.focusMinutes || 25) * 60,
    running: false,
    endAt: 0,
    timer: null,
  },
};

function syncFocusDuration() {
  const minutes = Number(store.settings.focusMinutes) || 25;
  if (!state.focus.running && state.focus.remaining === state.focus.duration) {
    state.focus.duration = minutes * 60;
    state.focus.remaining = minutes * 60;
  }
}

function fmtClock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/* ------------------------------- 专注计时 ------------------------------- */

function focusTick() {
  const f = state.focus;
  if (!f.running) return;
  f.remaining = Math.max(0, (f.endAt - Date.now()) / 1000);
  paintFocus();
  paintProgress();
  if (f.remaining <= 0) {
    f.running = false;
    f.remaining = f.duration;
    clearInterval(f.timer);
    f.timer = null;
    paintFocus();
    const minutes = Math.round(f.duration / 60);
    store.logFocus(minutes).catch(() => {});
    toast(`专注 ${minutes} 分钟完成，起来活动一下`);
  }
}

function paintFocus() {
  const f = state.focus;
  document.querySelectorAll('[data-focus-clock]').forEach((el) => {
    el.textContent = fmtClock(f.remaining);
    el.classList.toggle('running', f.running);
  });
  const btn = document.querySelector('[data-focus-toggle]');
  if (btn) btn.innerHTML = `${icon(f.running ? 'pause' : 'play')}${f.running ? '暂停' : '开始'}`;
}

function toggleFocus() {
  const f = state.focus;
  if (f.running) {
    f.remaining = Math.max(0, (f.endAt - Date.now()) / 1000);
    f.running = false;
    clearInterval(f.timer);
    f.timer = null;
  } else {
    if (f.remaining <= 0) f.remaining = f.duration;
    f.running = true;
    f.endAt = Date.now() + f.remaining * 1000;
    f.timer = setInterval(focusTick, 250);
  }
  paintFocus();
}

function resetFocus() {
  const f = state.focus;
  f.running = false;
  clearInterval(f.timer);
  f.timer = null;
  f.remaining = f.duration;
  paintFocus();
}

/* ------------------------------- 渲染片段 ------------------------------- */

function progressData() {
  const today = todayKey();
  const todos = store.todosOn(today);
  const todoDone = todos.filter((t) => t.done).length;

  const habits = store.habits;
  const habitDone = habits.filter((h) => habitDoneOn(h, today)).length;

  const dueTasks = store.tasks.filter((t) =>
    t.status === 'done' ? t.completedAt?.slice(0, 10) === today : t.due && t.due <= today
  );
  const taskDone = dueTasks.filter((t) => t.status === 'done').length;

  const total = todos.length + habits.length + dueTasks.length;
  const done = todoDone + habitDone + taskDone;
  const percent = total ? Math.round((done / total) * 100) : 0;

  return { todos, todoDone, habits, habitDone, dueTasks, taskDone, percent, total, done };
}

/** 今日完成度环：只更新数字与进度，不重建 DOM（避免每秒计时器刷新时闪烁） */
function paintProgress() {
  const p = progressData();
  const label = document.querySelector('.ring .label');
  if (label) label.innerHTML = `${p.percent}<small>%</small>`;
  const bar = document.querySelector('.ring .bar');
  if (bar) {
    const r = 34;
    const c = 2 * Math.PI * r;
    bar.setAttribute('stroke-dashoffset', (c - (clamp(p.percent, 0, 100) / 100) * c).toFixed(1));
  }
  const rows = document.querySelectorAll('.hero-meta .row');
  const values = [
    [p.todoDone, p.todos.length],
    [p.taskDone, p.dueTasks.length],
    [p.habitDone, p.habits.length],
  ];
  rows.forEach((row, idx) => {
    const v = values[idx];
    if (!v) return;
    const count = row.querySelector('span:nth-child(2)');
    if (count) count.textContent = `${v[0]}/${v[1]}`;
    const fill = row.querySelector('.bar-mini i');
    if (fill) fill.style.width = `${v[1] ? (v[0] / v[1]) * 100 : 0}%`;
  });
}

function ring(percent) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c - (clamp(percent, 0, 100) / 100) * c;
  return `
    <div class="ring" title="今日完成度 ${percent}%">
      <svg width="84" height="84" viewBox="0 0 84 84">
        <circle class="track" cx="42" cy="42" r="${r}" fill="none" stroke-width="7" />
        <circle class="bar" cx="42" cy="42" r="${r}" fill="none" stroke-width="7"
          stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" />
      </svg>
      <div class="label">${percent}<small>%</small></div>
    </div>`;
}

function todoSection() {
  const date = state.date;
  const isToday = date === todayKey();
  const items = store.todosOn(date);
  const done = items.filter((t) => t.done).length;

  return `
    <div class="section-head">
      <h2>${isToday ? '今日清单' : fmtCN(date)}</h2>
      <span class="count">${done}/${items.length}</span>
      <span class="spacer"></span>
      <div class="day-nav">
        <button class="icon-btn" data-day="-1" aria-label="前一天">${icon('left')}</button>
        <button class="label ${isToday ? 'today' : ''}" data-day="0" title="回到今天">${isToday ? '今天' : fmtCN(date)}</button>
        <button class="icon-btn" data-day="1" aria-label="后一天">${icon('right')}</button>
      </div>
    </div>
    <div class="todo-add">
      ${icon('plus')}
      <input data-focus="todo-input" placeholder="${isToday ? '添加一件今天要做的事…' : '给这一天添加待办…'}" maxlength="300" />
      <button class="btn primary" data-add-todo>添加</button>
    </div>
    <div class="todo-list">
      ${
        items.length
          ? items
              .slice()
              .sort((a, b) => Number(a.done) - Number(b.done))
              .map(
                (t) => `
        <div class="todo-item ${t.done ? 'done' : ''}" data-id="${esc(t.id)}">
          <button class="check ${t.done ? 'on' : ''}" data-toggle="${esc(t.id)}" aria-label="切换完成">${icon('check')}</button>
          <span class="text">${esc(t.text)}</span>
          <button class="icon-btn del" data-del="${esc(t.id)}" aria-label="删除">${icon('x')}</button>
        </div>`
              )
              .join('')
          : `<div style="padding:18px 6px;color:var(--faint);font-size:13px;text-align:center">这一天还没有待办，写下一件最小的事。</div>`
      }
    </div>`;
}

function taskSection() {
  const today = todayKey();
  const list = store.tasks
    .filter((t) => (t.status === 'done' ? t.completedAt?.slice(0, 10) === today : t.due && t.due <= today))
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'done' ? 1 : -1;
      if (b.priority !== a.priority) return b.priority - a.priority;
      return (a.due || '9999').localeCompare(b.due || '9999');
    });

  return `
    <div class="section-head">
      <h2>今日任务</h2>
      <span class="count">${list.filter((t) => t.status !== 'done').length} 待完成</span>
      <span class="spacer"></span>
      <button class="btn ghost sm" data-new-task>${icon('plus')}新建</button>
    </div>
    ${
      list.length
        ? `<div class="task-list">${list
            .map((t) => {
              const project = store.project(t.projectId);
              return `
        <div class="task-row ${t.status === 'done' ? 'done' : ''}" data-id="${esc(t.id)}">
          <button class="check ${t.status === 'done' ? 'on green' : ''}" data-toggle="${esc(t.id)}" aria-label="切换完成">${icon('check')}</button>
          <div class="body">
            <div class="title" data-open="${esc(t.id)}">${esc(t.title)}</div>
            <div class="meta">
              ${priorityDot(t.priority)}
              ${project ? projectChip(project) : ''}
              ${t.due ? `<span class="due ${t.due < today && t.status !== 'done' ? 'overdue' : t.due === today ? 'soon' : ''}">${icon('calendar')} ${relativeDue(t.due).label}</span>` : ''}
            </div>
          </div>
          <div class="row-actions">
            <button class="icon-btn" data-open="${esc(t.id)}" aria-label="编辑">${icon('edit')}</button>
            <button class="icon-btn" data-del="${esc(t.id)}" aria-label="删除">${icon('trash')}</button>
          </div>
        </div>`;
            })
            .join('')}</div>`
        : emptyState('sparkles', '今天没有到期任务', '享受这份从容，或者提前安排明天的事。')
    }`;
}

function habitSection() {
  const today = todayKey();
  const habits = store.habits;
  if (!habits.length) {
    return `
      <div class="section-head"><h2>习惯打卡</h2><span class="spacer"></span>
        <button class="btn ghost sm" data-new-habit>${icon('plus')}新建</button></div>
      ${emptyState('habits', '还没有习惯', '从一件小事开始，比如喝水、阅读、运动。')}`;
  }
  const doneCount = habits.filter((h) => habitDoneOn(h, today)).length;

  return `
    <div class="section-head">
      <h2>习惯打卡</h2>
      <span class="count">${doneCount}/${habits.length}</span>
      <span class="spacer"></span>
      <button class="btn ghost sm" data-new-habit>${icon('plus')}新建</button>
    </div>
    <div class="habit-strip">
      ${habits
        .map((h) => {
          const done = habitDoneOn(h, today);
          const count = Number(h.log?.[today]) || 0;
          return `
        <button class="habit-pill ${done ? 'done' : ''}" data-habit="${esc(h.id)}" title="${esc(h.name)} · 今日 ${count}/${h.target}${h.unit}">
          <span class="h-icon" ${done ? `style="background:${esc(h.color)}"` : ''}>${icon(h.icon || 'target')}</span>
          <span>${esc(h.name)}</span>
          <span class="h-count">${done ? '✓' : `${count}/${h.target}`}</span>
        </button>`;
        })
        .join('')}
    </div>`;
}

/* ------------------------------- 主渲染 ------------------------------- */

export function render() {
  syncFocusDuration();
  const today = todayKey();
  const p = progressData();
  const name = store.settings.name;
  const focusMinutes = focusTodayMinutes();

  return `
    <div class="today-hero">
      <div class="greet">
        <h1>${greeting()}${greetingName(name)}</h1>
        <div class="sub">
          <span>${fmtCN(today, true)}</span>
          <span class="sep">·</span>
          <span>${weekday(today)}</span>
          <span class="sep">·</span>
          <span>第 ${weekNumber(today)} 周</span>
          ${focusMinutes ? `<span class="sep">·</span><span>今日专注 ${focusMinutes} 分钟</span>` : ''}
        </div>
      </div>

      <div class="card hero-card">
        ${ring(p.percent)}
        <div class="hero-meta">
          <div class="row">
            <span class="k">今日清单</span>
            <span>${p.todoDone}/${p.todos.length}</span>
            <span class="bar-mini accent"><i style="width:${p.todos.length ? (p.todoDone / p.todos.length) * 100 : 0}%"></i></span>
          </div>
          <div class="row">
            <span class="k">今日任务</span>
            <span>${p.taskDone}/${p.dueTasks.length}</span>
            <span class="bar-mini"><i style="width:${p.dueTasks.length ? (p.taskDone / p.dueTasks.length) * 100 : 0}%"></i></span>
          </div>
          <div class="row">
            <span class="k">习惯</span>
            <span>${p.habitDone}/${p.habits.length}</span>
            <span class="bar-mini"><i style="width:${p.habits.length ? (p.habitDone / p.habits.length) * 100 : 0}%"></i></span>
          </div>
        </div>
      </div>
    </div>

    <div class="today-grid">
      <div class="today-col">
        <div class="card" data-today-card style="padding:16px 18px 12px">${todoSection()}</div>
        <div class="card" style="padding:16px 18px 12px">${taskSection()}</div>
      </div>

      <div class="today-col">
        <div class="card hero-card focus-card" style="flex-direction:column;align-items:stretch;gap:14px">
          <div class="focus-top">
            <div class="focus-title">${icon('clock')}专注</div>
            <button class="icon-btn" data-focus-reset title="重置" aria-label="重置">${icon('reset')}</button>
          </div>
          <div class="focus-time ${state.focus.running ? 'running' : ''}" data-focus-clock>${fmtClock(state.focus.remaining)}</div>
          <div class="focus-actions">
            <button class="btn primary" data-focus-toggle>${icon(state.focus.running ? 'pause' : 'play')}${state.focus.running ? '暂停' : '开始'}</button>
            <span class="focus-note">${state.focus.duration / 60} 分钟 · 一次只做一件事</span>
          </div>
        </div>

        <div class="card" style="padding:16px 18px 14px">
          ${habitSection()}
        </div>

        <div class="card" style="padding:14px 18px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span style="font-size:12px;color:var(--faint);display:flex;align-items:center;gap:6px">${icon('sparkles')}小提示</span>
          <span style="font-size:12.5px;color:var(--muted)">按 <kbd class="tip-kbd">⌘K</kbd> 可以快速跳页、搜笔记</span>
        </div>
      </div>
    </div>`;
}

/* ------------------------------- 事件绑定 ------------------------------- */

export function mount(root) {
  root.innerHTML = render();
  bindTodos(root);
  bindTasks(root);
  bindHabits(root);
  bindFocus(root);
}

function bindTodos(root) {
  const addInput = root.querySelector('[data-focus="todo-input"]');
  const addTodo = async () => {
    const text = addInput?.value.trim();
    if (!text) {
      addInput?.focus();
      return;
    }
    try {
      await store.createTodo(text, state.date);
      if (addInput) addInput.value = '';
      addInput?.focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  root.querySelector('[data-add-todo]')?.addEventListener('click', addTodo);
  addInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTodo();
    }
  });

  root.querySelectorAll('[data-day]').forEach((b) =>
    b.addEventListener('click', () => {
      const delta = Number(b.dataset.day);
      state.date = delta === 0 ? todayKey() : addDays(state.date, delta);
      // 只重绘清单区域，避免重建整个页面导致焦点/动画丢失
      const card = root.querySelector('[data-today-card]');
      if (card) card.innerHTML = todoSection();
      bindTodos(root);
    })
  );

  root.querySelectorAll('.todo-item [data-toggle]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await store.toggleTodo(b.dataset.toggle);
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );

  root.querySelectorAll('.todo-item [data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await store.deleteTodo(b.dataset.del);
        toast('已删除');
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );
}

function bindTasks(root) {
  root.querySelectorAll('.task-row [data-toggle]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await store.toggleTask(b.dataset.toggle);
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );

  root.querySelectorAll('.task-row [data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      const task = store.tasks.find((t) => t.id === b.dataset.del);
      const ok = await confirmDialog({
        title: '删除任务',
        message: `确定删除「<b>${esc(task?.title || '任务')}</b>」吗？此操作不可撤销。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      try {
        await store.deleteTask(b.dataset.del);
        toast('任务已删除');
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );

  root.querySelectorAll('[data-open]').forEach((el) =>
    el.addEventListener('click', () => openTaskModal(el.dataset.open))
  );
  root.querySelector('[data-new-task]')?.addEventListener('click', () => openTaskModal(null, { due: todayKey() }));
}

function bindHabits(root) {
  root.querySelectorAll('[data-habit]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await store.toggleHabit(b.dataset.habit, todayKey());
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );
  root.querySelector('[data-new-habit]')?.addEventListener('click', () => openHabitModal());
}

function bindFocus(root) {
  root.querySelector('[data-focus-toggle]')?.addEventListener('click', toggleFocus);
  root.querySelector('[data-focus-reset]')?.addEventListener('click', resetFocus);
}