// 专注计时（番茄钟）。全局单例，页面刷新或关掉再开都不会丢：状态记在 localStorage，
// 剩余时间按绝对结束时刻计算。每完成一轮专注，往服务端记一条 session。
//
//   focus.state        { status: 'idle'|'running'|'paused', mode: 'focus'|'break', pending: 'short'|'long'|null,
//                        total, left, round, taskId }
//   focus.left()       当前剩余毫秒
//   focus.subscribe()  状态变化时回调
//   focus.start(taskId?) / pause() / resume() / toggle() / reset() / finish() / skip() / setTask()
//   focus.openOverlay() / closeOverlay()      全屏专注
//   focusCard()                                「今日」页右栏里的小卡片
import { h } from '../../core/dom.js';
import { fmtDuration } from '../../core/dates.js';
import { icon } from '../../core/icons.js';
import { pushOverlay, removeOverlay } from '../../core/overlay.js';
import { menu } from '../../core/popover.js';
import { add, getState, sel } from '../../core/store.js';
import { toast } from '../../core/toast.js';
import { progressRing } from '../../core/ui.js';
import { cx } from '../../core/util.js';

const STORE_KEY = 'anto.focus.v1';
const BASE_TITLE = '案头 · 个人工作台';

const idleState = () => ({
  status: 'idle',
  mode: 'focus',
  pending: null,
  total: 0,
  left: 0,
  endAt: null,
  round: 1,
  taskId: null,
  acc: 0,
  segStart: null,
  sessionStart: null,
});

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!saved || typeof saved !== 'object' || saved.status === 'idle') return idleState();
    return { ...idleState(), ...saved };
  } catch {
    return idleState();
  }
}

let state = load();
const listeners = new Set();
let ticker = null;
let lastSecond = -1;
let overlay = null;
let pill = null;
let audio = null;
let booted = false;

const focusSettings = () => getState().settings.focus;
const now = () => Date.now();

function currentLeft() {
  return state.status === 'running' ? Math.max(0, state.endAt - now()) : state.left;
}

/** 这一轮实际专注了多久（不含暂停） */
function elapsed() {
  return state.acc + (state.status === 'running' ? now() - state.segStart : 0);
}

function focusTitle() {
  const task = getState().tasks.find((item) => item.id === state.taskId && !item.deletedAt);
  return task ? task.title : '专注';
}

function notify() {
  for (const fn of listeners) fn(state, currentLeft());
}

function commit(next) {
  state = { ...state, ...next };
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* 存不进去只影响刷新后的恢复 */
  }
  updateTitle();
  notify();
}

function updateTitle() {
  if (state.status === 'idle') {
    document.title = BASE_TITLE;
    return;
  }
  const prefix = state.status === 'paused' ? '⏸ ' : '▶ ';
  document.title = `${prefix}${fmtDuration(currentLeft())} ${modeLabelOf(state)} · 案头`;
}

function tick() {
  if (state.status !== 'running') {
    stopTicking();
    return;
  }
  const left = currentLeft();
  const second = Math.ceil(left / 1000);
  if (second === lastSecond) return;
  lastSecond = second;
  if (left <= 0) {
    complete();
    return;
  }
  updateTitle();
  notify();
}

function startTicking() {
  stopTicking();
  lastSecond = -1;
  ticker = setInterval(tick, 250);
  tick();
}

function stopTicking() {
  clearInterval(ticker);
  ticker = null;
}

/* ---------- 声音 ---------- */
function ensureAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
  } catch {
    audio = null;
  }
}

function chime(kind) {
  if (!focusSettings().sound) return;
  ensureAudio();
  if (!audio) return;
  const notes = kind === 'done' ? [523.25, 659.25, 783.99] : [659.25, 523.25];
  notes.forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const at = audio.currentTime + index * 0.2;
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.16, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.75);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.8);
  });
}

/* ---------- 阶段流转 ---------- */
function begin(mode, minutes) {
  ensureAudio();
  const total = minutes * 60000;
  commit({
    status: 'running',
    mode,
    pending: null,
    total,
    left: total,
    endAt: now() + total,
    acc: 0,
    segStart: now(),
    sessionStart: now(),
  });
  startTicking();
}

/** 走到下一阶段。away：页面没开着的时候这一轮自己走完了；record 为 false 时不记录这次专注 */
function complete({ away = false, record = true } = {}) {
  const config = focusSettings();
  stopTicking();
  if (state.mode === 'focus') {
    const endAt = now();
    const minutes = record ? Math.round(elapsed() / 60000) : 0;
    if (minutes >= 1) {
      add(
        'sessions',
        { taskId: state.taskId, title: focusTitle(), start: new Date(endAt - minutes * 60000).toISOString(), end: new Date(endAt).toISOString(), minutes, kind: 'focus' },
        { silent: true },
      ).catch(() => {});
    }
    const round = state.round + 1;
    const pending = (round - 1) % config.longBreakEvery === 0 ? 'long' : 'short';
    if (!away) {
      chime('done');
      toast.success(pending === 'long' ? '这一轮专注完成，休息久一点' : '这一轮专注完成，起来活动一下');
    }
    commit({ status: 'idle', mode: 'break', pending, round, total: 0, left: 0, endAt: null, acc: 0, segStart: null, sessionStart: null });
    if (config.autoStartBreaks) begin('break', pending === 'long' ? config.longBreak : config.shortBreak);
    return;
  }
  if (!away) {
    chime('break-over');
    toast.info('休息结束，准备好就开始下一轮');
  }
  // 长休息结束，一轮完整的循环走完，轮数从头数
  const round = state.pending === 'long' ? 1 : state.round;
  commit({ status: 'idle', mode: 'focus', pending: null, round, total: 0, left: 0, endAt: null, acc: 0, segStart: null, sessionStart: null });
  if (config.autoStartFocus) begin('focus', config.work);
}

/** 提前结束当前阶段：专注满 1 分钟才会记录 */
function finish() {
  if (state.status === 'idle') return;
  complete({ record: state.mode !== 'focus' || elapsed() >= 60000 });
}

/** 跳过当前阶段，不记录 */
function skip() {
  stopTicking();
  const config = focusSettings();
  if (state.mode === 'focus') {
    commit({ status: 'idle', mode: 'break', pending: 'short', total: 0, left: 0, endAt: null, acc: 0, segStart: null, sessionStart: null });
    if (config.autoStartBreaks) begin('break', config.shortBreak);
    return;
  }
  const round = state.pending === 'long' ? 1 : state.round;
  commit({ status: 'idle', mode: 'focus', pending: null, round, total: 0, left: 0, endAt: null, acc: 0, segStart: null, sessionStart: null });
  if (config.autoStartFocus) begin('focus', config.work);
}

function renderDots(container, current) {
  container.replaceChildren(
    ...Array.from({ length: focusSettings().longBreakEvery }, (_, index) =>
      h('i', {
        class: cx('focus-dot', index < current.round - 1 && 'done', index === current.round - 1 && current.mode === 'focus' && current.status !== 'idle' && 'now'),
      }),
    ),
  );
}

/* ---------- 界面片段 ---------- */
function taskPicker(anchor) {
  const tasks = sel.openTasks(getState()).slice(0, 50);
  menu({
    anchor,
    placement: 'bottom-start',
    items: [
      { type: 'label', label: '正在做哪件事' },
      { label: '不关联任务', checked: !state.taskId, icon: 'circle', onClick: () => focus.setTask(null) },
      { type: 'separator' },
      ...(tasks.length
        ? tasks.map((task) => ({
            label: task.title,
            checked: task.id === state.taskId,
            onClick: () => focus.setTask(task.id),
          }))
        : [{ label: '还没有进行中的任务', disabled: true }]),
    ],
  });
}

function controls({ compact = false } = {}) {
  const size = compact ? 'btn-sm' : '';
  const play = h('button', { class: cx('btn btn-primary focus-play', !compact && 'btn-lg'), type: 'button', onClick: () => focus.toggle() });
  const reset = h('button', { class: cx('btn btn-ghost btn-icon', size), type: 'button', 'aria-label': '放弃这一轮', 'data-tip': '放弃这一轮', 'data-tip-pos': 'top', onClick: () => focus.reset() },
    icon('rotate-ccw', { size: compact ? 15 : 18 }));
  const skipButton = h('button', { class: cx('btn btn-ghost btn-icon', size), type: 'button', 'aria-label': '跳到下一阶段', 'data-tip': '跳到下一阶段', 'data-tip-pos': 'top', onClick: () => focus.skip() },
    icon('skip-forward', { size: compact ? 15 : 18 }));
  const box = h('div', { class: 'focus-controls' }, reset, play, skipButton);
  const paint = (current) => {
    const idle = current.status === 'idle';
    play.replaceChildren(
      icon(idle ? 'play' : current.status === 'running' ? 'pause' : 'play', { size: compact ? 16 : 22 }),
      h('span', { class: 'focus-play-label' }, idle ? (current.mode === 'break' ? `开始${modeLabelOf(current)}` : '开始专注') : current.status === 'running' ? '暂停' : '继续'),
    );
    play.setAttribute('aria-label', idle ? '开始' : current.status === 'running' ? '暂停' : '继续');
    reset.disabled = idle;
    skipButton.disabled = idle;
  };
  paint(state);
  listeners.add(paint);
  return { el: box, destroy: () => listeners.delete(paint) };
}

function modeLabelOf(current) {
  if (current.mode !== 'break') return '专注';
  return current.pending === 'long' ? '长休息' : '休息';
}

/** 「今日」页右栏里的小卡片 */
export function focusCard() {
  const ring = progressRing(0, { size: 104, stroke: 6 });
  const time = h('div', { class: 'focus-time tnum' }, '25:00');
  const taskButton = h('button', { class: 'focus-task', type: 'button', onClick: (event) => taskPicker(event.currentTarget) });
  const dots = h('div', { class: 'focus-dots' });
  const { el: controlBox, destroy } = controls({ compact: true });

  const paint = (current, left = currentLeft()) => {
    const ratio = current.total ? 1 - left / current.total : 0;
    ring.set(current.status === 'idle' ? 0 : ratio);
    time.textContent = fmtDuration(current.status === 'idle' ? (current.mode === 'break' ? breakMinutes(current) : focusSettings().work) * 60000 : left);
    const title = current.taskId ? focusTitle() : '';
    taskButton.replaceChildren(icon('target', { size: 14 }), h('span', { class: 'truncate' }, title || '选一件要做的事'), icon('chevrons-up-down', { size: 13 }));
    taskButton.classList.toggle('is-placeholder', !title);
    renderDots(dots, current);
  };
  paint(state);
  listeners.add(paint);

  const el = h(
    'div',
    { class: 'card card-pad focus-card', 'data-status': state.status, 'data-mode': state.mode },
    h(
      'div',
      { class: 'focus-card-head' },
      icon('timer', { size: 16 }),
      h('span', {}, '专注'),
      h('button', { class: 'btn btn-ghost btn-icon btn-xs', type: 'button', 'aria-label': '全屏专注', 'data-tip': '全屏专注', onClick: () => focus.openOverlay() }, icon('maximize', { size: 14 })),
    ),
    h('div', { class: 'focus-ring' }, ring.el, time),
    taskButton,
    dots,
    controlBox,
  );
  const track = (current) => {
    el.dataset.status = current.status;
    el.dataset.mode = current.mode;
  };
  listeners.add(track);
  el._destroyFocus = () => {
    listeners.delete(paint);
    listeners.delete(track);
    destroy();
  };
  return el;
}

function breakMinutes(current) {
  const config = focusSettings();
  return current.pending === 'long' ? config.longBreak : config.shortBreak;
}

/* ---------- 全屏专注 ---------- */
function openOverlay() {
  if (overlay) return;
  const ring = progressRing(0, { size: 320, stroke: 5, cls: 'focus-overlay-ring' });
  const time = h('div', { class: 'focus-overlay-time tnum' }, '25:00');
  const label = h('div', { class: 'focus-overlay-label' });
  const taskButton = h('button', { class: 'focus-task', type: 'button', onClick: (event) => taskPicker(event.currentTarget) });
  const { el: controlBox, destroy } = controls();
  const dots = h('div', { class: 'focus-dots' });

  const paint = (current, left = currentLeft()) => {
    ring.set(current.status === 'idle' ? 0 : current.total ? 1 - left / current.total : 0);
    time.textContent = fmtDuration(current.status === 'idle' ? (current.mode === 'break' ? breakMinutes(current) : focusSettings().work) * 60000 : left);
    label.textContent = current.status === 'idle'
      ? current.mode === 'break' ? '休息一下' : `第 ${current.round} 轮 · 准备好了就开始`
      : `${modeLabelOf(current)} · 第 ${current.round} 轮${current.status === 'paused' ? ' · 已暂停' : ''}`;
    const title = current.taskId ? focusTitle() : '';
    taskButton.replaceChildren(icon('target', { size: 14 }), h('span', { class: 'truncate' }, title || '选一件要做的事'), icon('chevrons-up-down', { size: 13 }));
    renderDots(dots, current);
  };
  paint(state);
  listeners.add(paint);

  const el = h(
    'div',
    { class: 'focus-overlay', 'data-mode': state.mode, 'data-status': state.status },
    h(
      'button',
      { class: 'focus-exit', type: 'button', onClick: () => closeOverlay() },
      icon('minimize', { size: 16 }),
      '退出全屏',
      h('kbd', { class: 'kbd' }, 'Esc'),
    ),
    h(
      'div',
      { class: 'focus-stage' },
      h('div', { class: 'focus-overlay-ring-wrap' }, ring.el, time),
      label,
      taskButton,
      dots,
      controlBox,
    ),
  );
  const track = (current) => {
    el.dataset.mode = current.mode;
    el.dataset.status = current.status;
  };
  listeners.add(track);
  document.getElementById('overlay-root').appendChild(el);
  const entry = pushOverlay({ el, onEscape: () => closeOverlay(), outside: false });
  overlay = { el, entry, destroy: () => { listeners.delete(paint); listeners.delete(track); destroy(); } };
  notify();
}

function closeOverlay() {
  if (!overlay) return;
  const current = overlay;
  overlay = null;
  current.destroy();
  removeOverlay(current.entry);
  current.el.classList.add('is-leaving');
  current.el.addEventListener('animationend', () => current.el.remove(), { once: true });
  setTimeout(() => current.el.remove(), 400);
  notify();
}

/* ---------- 右下角的迷你计时（不在全屏、且计时有内容时显示） ---------- */
function ensurePill() {
  if (pill || !document.body) return;
  pill = h(
    'button',
    { class: 'focus-pill hidden', type: 'button', 'aria-label': '打开专注计时', onClick: () => openOverlay() },
    icon('timer', { size: 15 }),
    h('span', { class: 'focus-pill-time tnum' }),
  );
  document.body.appendChild(pill);
  listeners.add((current, left = currentLeft()) => {
    pill.classList.toggle('hidden', current.status === 'idle' || Boolean(overlay));
    pill.dataset.status = current.status;
    pill.replaceChildren(icon(current.status === 'running' ? (current.mode === 'focus' ? 'zap' : 'coffee') : 'pause', { size: 15 }), h('span', { class: 'focus-pill-time tnum' }, fmtDuration(left)));
    pill.title = `${modeLabelOf(current)} ${fmtDuration(left)}`;
  });
  notify();
}

/* ---------- 对外接口 ---------- */
export const focus = {
  get state() {
    return state;
  },
  left: currentLeft,
  title: focusTitle,
  subscribe(fn) {
    listeners.add(fn);
    fn(state, currentLeft());
    return () => listeners.delete(fn);
  },
  /** 从 idle 开始；如果正等着休息，就开始休息 */
  start(taskId = state.taskId) {
    if (state.status === 'running') return;
    if (state.status === 'paused') {
      this.resume();
      return;
    }
    const config = focusSettings();
    state = { ...state, taskId };
    if (state.mode === 'break') begin('break', breakMinutes(state));
    else begin('focus', config.work);
  },
  pause() {
    if (state.status !== 'running') return;
    commit({ status: 'paused', left: currentLeft(), endAt: null, acc: elapsed(), segStart: null });
    stopTicking();
  },
  resume() {
    if (state.status !== 'paused') return;
    ensureAudio();
    const left = state.left;
    commit({ status: 'running', endAt: now() + left, segStart: now() });
    startTicking();
  },
  toggle() {
    if (state.status === 'running') this.pause();
    else this.start();
  },
  /** 放弃当前这一轮，不记录 */
  reset() {
    stopTicking();
    commit({ ...idleState(), round: state.round, taskId: state.taskId });
  },
  /** 提前完成并进入下一阶段 */
  finish,
  skip,
  setTask(taskId) {
    commit({ taskId });
  },
  openOverlay,
  closeOverlay,
  get overlayOpen() {
    return Boolean(overlay);
  },
};

function boot() {
  if (booted) return;
  booted = true;
  ensurePill();
  updateTitle();
  if (state.status === 'running') {
    if (state.endAt <= now()) {
      // 不在的时候这一轮自己走完了
      complete({ away: true });
    } else {
      startTicking();
    }
  }
}

boot();
