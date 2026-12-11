// 专注计时器（番茄钟）。状态保存在 localStorage，刷新页面后继续计时。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Settings } from '../types';
import { useStore } from './store';
import { useToast } from './ui';
import { formatClock } from './date';

export type FocusMode = 'work' | 'shortBreak' | 'longBreak';

interface FocusState {
  mode: FocusMode;
  running: boolean;
  /** 运行中：结束时刻（毫秒时间戳） */
  endsAt: number | null;
  /** 暂停或空闲时：剩余秒数 */
  remaining: number;
  taskId: string | null;
  workCount: number;
}

interface FocusValue extends FocusState {
  secondsLeft: number;
  totalSeconds: number;
  isActive: boolean;
  start: (taskId?: string | null) => void;
  pause: () => void;
  reset: () => void;
  skip: () => void;
  setMode: (mode: FocusMode) => void;
  setTask: (taskId: string | null) => void;
}

const STORAGE_KEY = 'workbench.focus';

export function durationFor(mode: FocusMode, settings: Settings): number {
  const minutes =
    mode === 'work' ? settings.pomodoroWork : mode === 'shortBreak' ? settings.pomodoroShortBreak : settings.pomodoroLongBreak;
  return Math.max(1, minutes) * 60;
}

function initialState(settings: Settings): FocusState {
  return { mode: 'work', running: false, endsAt: null, remaining: durationFor('work', settings), taskId: null, workCount: 0 };
}

function loadState(settings: Settings): FocusState {
  const base = initialState(settings);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<FocusState>;
    const mode: FocusMode = saved.mode === 'shortBreak' || saved.mode === 'longBreak' ? saved.mode : 'work';
    const total = durationFor(mode, settings);
    const running = !!saved.running && typeof saved.endsAt === 'number' && saved.endsAt > Date.now();
    return {
      mode,
      running,
      endsAt: running ? (saved.endsAt as number) : null,
      remaining: running ? total : Math.min(total, Math.max(0, Number(saved.remaining) || total)),
      taskId: typeof saved.taskId === 'string' ? saved.taskId : null,
      workCount: Number(saved.workCount) || 0,
    };
  } catch {
    return base;
  }
}

function playChime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes = [659.25, 880, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.65);
    });
    window.setTimeout(() => void ctx.close(), 1600);
  } catch {
    /* 浏览器不允许播放声音时忽略 */
  }
}

const FocusContext = createContext<FocusValue | null>(null);

export function FocusProvider({ children }: { children: ReactNode }) {
  const { settings, logFocusSession, taskById } = useStore();
  const { toast } = useToast();
  const [state, setState] = useState<FocusState>(() => loadState(settings));
  const [now, setNow] = useState(() => Date.now());

  const stateRef = useRef(state);
  stateRef.current = state;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const logRef = useRef(logFocusSession);
  logRef.current = logFocusSession;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const taskByIdRef = useRef(taskById);
  taskByIdRef.current = taskById;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* 隐私模式下可能无法写入 */
    }
  }, [state]);

  useEffect(() => {
    if (!state.running) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [state.running]);

  // 设置里的时长变化后，空闲状态下的剩余时间同步更新
  useEffect(() => {
    setState((s) => (s.running ? s : { ...s, remaining: durationFor(s.mode, settings) }));
  }, [settings.pomodoroWork, settings.pomodoroShortBreak, settings.pomodoroLongBreak, settings]);

  const secondsLeft =
    state.running && state.endsAt !== null ? Math.max(0, Math.ceil((state.endsAt - now) / 1000)) : state.remaining;
  const totalSeconds = durationFor(state.mode, settings);

  const finish = useCallback((completed: boolean) => {
    const s = stateRef.current;
    const cfg = settingsRef.current;
    const total = durationFor(s.mode, cfg);
    const endedAt = Date.now();
    if (cfg.soundEnabled) playChime();

    if (s.mode === 'work') {
      const minutes = completed ? Math.round(total / 60) : Math.round((total - Math.max(0, s.remaining)) / 60);
      if (minutes >= 1) {
        void logRef.current({
          taskId: s.taskId,
          startedAt: new Date(endedAt - minutes * 60_000).toISOString(),
          endedAt: new Date(endedAt).toISOString(),
          minutes,
          kind: 'work',
          completed,
        });
      }
      const count = completed ? s.workCount + 1 : s.workCount;
      const next: FocusMode = completed && count % Math.max(1, cfg.longBreakInterval) === 0 ? 'longBreak' : 'shortBreak';
      const nextTotal = durationFor(next, cfg);
      setState({
        ...s,
        mode: next,
        running: completed && cfg.autoStartBreak,
        endsAt: completed && cfg.autoStartBreak ? endedAt + nextTotal * 1000 : null,
        remaining: nextTotal,
        workCount: count,
      });
      const title = s.taskId ? taskByIdRef.current.get(s.taskId)?.title : null;
      if (completed) {
        toastRef.current(`专注完成${title ? `：${title}` : ''}，休息一下`, { type: 'success' });
      } else {
        toastRef.current('已跳过本次专注');
      }
    } else {
      const nextTotal = durationFor('work', cfg);
      setState({ ...s, mode: 'work', running: false, endsAt: null, remaining: nextTotal });
      toastRef.current(completed ? '休息结束，开始下一轮吧' : '已跳过休息');
    }
  }, []);

  // 计时结束
  useEffect(() => {
    if (state.running && secondsLeft <= 0) finish(true);
  }, [state.running, secondsLeft, finish]);

  const start = useCallback((taskId?: string | null) => {
    setState((s) => {
      const total = durationFor(s.mode, settingsRef.current);
      const remaining = s.remaining > 0 && s.remaining <= total ? s.remaining : total;
      return {
        ...s,
        running: true,
        endsAt: Date.now() + remaining * 1000,
        remaining,
        taskId: taskId !== undefined ? taskId : s.taskId,
      };
    });
    setNow(Date.now());
  }, []);

  const pause = useCallback(() => {
    setState((s) => {
      if (!s.running || s.endsAt === null) return s;
      return { ...s, running: false, remaining: Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000)), endsAt: null };
    });
  }, []);

  const reset = useCallback(() => {
    setState((s) => ({ ...s, running: false, endsAt: null, remaining: durationFor(s.mode, settingsRef.current) }));
  }, []);

  const skip = useCallback(() => {
    if (!stateRef.current.running) {
      // 空闲时跳过：直接切换到下一阶段
      const s = stateRef.current;
      const cfg = settingsRef.current;
      const next: FocusMode = s.mode === 'work' ? 'shortBreak' : 'work';
      setState({ ...s, mode: next, running: false, endsAt: null, remaining: durationFor(next, cfg) });
      return;
    }
    // 运行中跳过：先把剩余时间固定下来再结算
    const s = stateRef.current;
    const remaining = s.endsAt !== null ? Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000)) : s.remaining;
    stateRef.current = { ...s, remaining };
    finish(false);
  }, [finish]);

  const setMode = useCallback((mode: FocusMode) => {
    setState((s) => ({ ...s, mode, running: false, endsAt: null, remaining: durationFor(mode, settingsRef.current) }));
  }, []);

  const setTask = useCallback((taskId: string | null) => {
    setState((s) => ({ ...s, taskId }));
  }, []);

  // 计时进行中时，把剩余时间显示在标签页标题上
  useEffect(() => {
    if (!state.running) return undefined;
    const previous = document.title;
    document.title = `${formatClock(secondsLeft)} · 个人工作台`;
    return () => {
      document.title = previous;
    };
  }, [state.running, secondsLeft]);

  const value = useMemo<FocusValue>(
    () => ({
      ...state,
      secondsLeft,
      totalSeconds,
      isActive: state.running || state.remaining < totalSeconds,
      start,
      pause,
      reset,
      skip,
      setMode,
      setTask,
    }),
    [state, secondsLeft, totalSeconds, start, pause, reset, skip, setMode, setTask],
  );

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export function useFocus(): FocusValue {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error('useFocus 必须在 FocusProvider 内使用');
  return ctx;
}

export const FOCUS_MODE_LABEL: Record<FocusMode, string> = {
  work: '专注',
  shortBreak: '短休息',
  longBreak: '长休息',
};
