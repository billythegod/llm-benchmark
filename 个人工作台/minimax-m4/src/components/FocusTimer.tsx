import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Pause, Play, RotateCcw, Search, SkipForward, Timer, X } from 'lucide-react';
import type { Task } from '../types';
import { useStore } from '../lib/store';
import { FOCUS_MODE_LABEL, useFocus } from '../lib/focus';
import type { FocusMode } from '../lib/focus';
import { cn } from '../lib/utils';
import { formatClock, formatDuration, toDateStr } from '../lib/date';
import { Popover, Segmented } from '../lib/ui';

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function useTodayFocusStats() {
  const { data, today } = useStore();
  return useMemo(() => {
    const sessions = (data?.focusSessions ?? []).filter(
      (s) => s.kind === 'work' && toDateStr(new Date(s.startedAt)) === today,
    );
    return {
      minutes: sessions.reduce((sum, s) => sum + s.minutes, 0),
      count: sessions.filter((s) => s.completed).length,
    };
  }, [data?.focusSessions, today]);
}

export function FocusPanel({ compact = false }: { compact?: boolean }) {
  const focus = useFocus();
  const { data, today, taskById } = useStore();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const anchor = useRef<HTMLButtonElement>(null);
  const task = focus.taskId ? taskById.get(focus.taskId) : undefined;
  const progress = focus.totalSeconds > 0 ? 1 - focus.secondsLeft / focus.totalSeconds : 0;
  const stats = useTodayFocusStats();

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const score = (t: Task) => (t.scheduledDate === today || t.dueDate === today ? 1 : 0) * 1000 - t.sortOrder;
    return (data?.tasks ?? [])
      .filter((t) => !t.deletedAt && !t.parentId && t.status !== 'done' && (!q || t.title.toLowerCase().includes(q)))
      .sort((a, b) => score(b) - score(a))
      .slice(0, 40);
  }, [data?.tasks, query, today]);

  return (
    <div className={cn('focus-panel', `mode-${focus.mode}`, compact && 'compact')}>
      <Segmented<FocusMode>
        size="sm"
        value={focus.mode}
        onChange={focus.setMode}
        options={[
          { value: 'work', label: '专注' },
          { value: 'shortBreak', label: '短休息' },
          { value: 'longBreak', label: '长休息' },
        ]}
      />

      <div className="focus-dial">
        <svg viewBox="0 0 128 128" aria-hidden="true">
          <circle className="focus-ring-track" cx="64" cy="64" r={RADIUS} />
          <circle
            className="focus-ring-progress"
            cx="64"
            cy="64"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
          />
        </svg>
        <div className="focus-dial-center">
          <div className="focus-clock" aria-live="off">
            {formatClock(focus.secondsLeft)}
          </div>
          <div className="focus-mode-label">{focus.running ? FOCUS_MODE_LABEL[focus.mode] : focus.isActive ? '已暂停' : '准备开始'}</div>
        </div>
      </div>

      <div className="focus-controls">
        <button
          type="button"
          className="icon-btn"
          aria-label="重置"
          title="重置"
          disabled={!focus.isActive}
          onClick={focus.reset}
        >
          <RotateCcw size={16} />
        </button>
        <button
          type="button"
          className="btn btn-primary focus-main"
          onClick={() => (focus.running ? focus.pause() : focus.start())}
        >
          {focus.running ? <Pause size={16} /> : <Play size={16} />}
          {focus.running ? '暂停' : focus.isActive ? '继续' : '开始'}
        </button>
        <button type="button" className="icon-btn" aria-label="跳过" title="跳过当前阶段" onClick={focus.skip}>
          <SkipForward size={16} />
        </button>
      </div>

      <div className="focus-task">
        <button ref={anchor} type="button" className="field-btn focus-task-btn" onClick={() => setPickerOpen((v) => !v)}>
          <span className="focus-task-text">{task ? task.title : '选择要专注的任务'}</span>
          <ChevronDown size={13} className="field-caret" />
        </button>
        {task && (
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label="清除专注对象"
            onClick={() => focus.setTask(null)}
          >
            <X size={13} />
          </button>
        )}
        <Popover open={pickerOpen} onClose={() => setPickerOpen(false)} anchorRef={anchor} className="focus-picker">
          <div className="popover-search">
            <Search size={13} />
            <input
              data-autofocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索未完成的任务"
              aria-label="搜索任务"
            />
          </div>
          <div className="focus-picker-list">
            {candidates.length === 0 && <div className="menu-empty">没有找到任务</div>}
            {candidates.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                className={cn('focus-picker-item', candidate.id === focus.taskId && 'selected')}
                onClick={() => {
                  focus.setTask(candidate.id);
                  setPickerOpen(false);
                }}
              >
                <span className="focus-picker-title">{candidate.title}</span>
                {(candidate.scheduledDate === today || candidate.dueDate === today) && <span className="chip date tone-today">今天</span>}
              </button>
            ))}
          </div>
        </Popover>
      </div>

      <div className="focus-stats">
        今天已专注 <strong>{formatDuration(stats.minutes)}</strong>
        {stats.count > 0 && <> · {stats.count} 个番茄</>}
      </div>
    </div>
  );
}

export function FocusChip() {
  const focus = useFocus();
  const { taskById } = useStore();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const task = focus.taskId ? taskById.get(focus.taskId) : undefined;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={cn('focus-chip', `mode-${focus.mode}`, focus.running && 'running')}
        aria-label="专注计时器"
        title="专注计时器"
        onClick={() => setOpen((v) => !v)}
      >
        <Timer size={15} />
        <span className="focus-chip-time">{formatClock(focus.secondsLeft)}</span>
        {focus.running && <span className="focus-chip-task">{task ? task.title : FOCUS_MODE_LABEL[focus.mode]}</span>}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} align="end" className="focus-popover">
        <FocusPanel />
      </Popover>
    </>
  );
}
