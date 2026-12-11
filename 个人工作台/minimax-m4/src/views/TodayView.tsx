import { useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { CheckCircle2, ChevronDown, Columns3, LayoutList, Plus, Search, Target, X } from 'lucide-react';
import type { Task } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { useRouter } from '../lib/router';
import { useLocalStorageState } from '../lib/hooks';
import { bySortOrder, cn, isDueToday } from '../lib/utils';
import { formatFullDate, greeting, toDateStr } from '../lib/date';
import { Popover, Segmented } from '../lib/ui';
import { QuickAdd } from '../components/QuickAdd';
import type { QuickAddHandle } from '../components/QuickAdd';
import { buildReorderItems, TaskList } from '../components/TaskList';
import { TaskCheckbox, TaskRow } from '../components/TaskRow';
import { DayTimeline } from '../components/DayTimeline';
import { HabitList } from '../components/HabitList';
import { JournalCard } from '../components/JournalCard';
import { FocusPanel } from '../components/FocusTimer';

function FocusSlots() {
  const { data, today, taskById, setFocusSlots, createTask } = useStore();
  const { openTask } = useApp();
  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const anchorRef = useRef<HTMLButtonElement | null>(null);

  const items = data?.focusItems.filter((f) => f.date === today) ?? [];
  const slots = [0, 1, 2].map((slot) => items.find((i) => i.slot === slot)?.taskId ?? null);

  const setSlot = (slot: number, taskId: string | null) => {
    const next = slots.slice();
    next[slot] = taskId;
    void setFocusSlots(today, next);
  };

  // 可以把下方列表里的任务直接拖到焦点位上
  const dropOnSlot = (event: DragEvent<HTMLElement>, slot: number) => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    if (!id || slots.includes(id)) return;
    const task = taskById.get(id);
    if (!task || task.deletedAt || task.status === 'done') return;
    setSlot(slot, id);
  };
  const allowDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  };

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const score = (t: Task) => (t.scheduledDate === today || t.dueDate === today ? 1000 : 0) - t.sortOrder;
    return (data?.tasks ?? [])
      .filter(
        (t) =>
          !t.deletedAt &&
          !t.parentId &&
          t.status !== 'done' &&
          !slots.includes(t.id) &&
          (!q || t.title.toLowerCase().includes(q)),
      )
      .sort((a, b) => score(b) - score(a))
      .slice(0, 30);
  }, [data?.tasks, query, today, slots]);

  const createAndFocus = async () => {
    if (pickerSlot === null) return;
    const title = query.trim();
    if (!title) return;
    const created = await createTask({ title, scheduledDate: today, dueDate: today });
    if (created) {
      setSlot(pickerSlot, created.id);
      setQuery('');
      setPickerSlot(null);
    }
  };

  return (
    <div className="focus-slots">
      {slots.map((taskId, index) => {
        const task = taskId ? taskById.get(taskId) : undefined;
        if (task && !task.deletedAt) {
          return (
            <div
              key={index}
              className={cn('focus-slot', 'filled', task.status === 'done' && 'done')}
              onDragOver={allowDrop}
              onDrop={(event) => dropOnSlot(event, index)}
            >
              <span className="focus-index">{index + 1}</span>
              <TaskCheckbox task={task} />
              <span className="focus-title" onClick={() => openTask(task.id)}>
                {task.title}
              </span>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="移出今日焦点"
                onClick={() => setSlot(index, null)}
              >
                <X size={13} />
              </button>
            </div>
          );
        }
        return (
          <button
            key={index}
            type="button"
            className="focus-slot vacant"
            onDragOver={allowDrop}
            onDrop={(event) => dropOnSlot(event, index)}
            onClick={(event) => {
              anchorRef.current = event.currentTarget;
              setQuery('');
              setPickerSlot(index);
            }}
          >
            <span className="focus-index">{index + 1}</span>
            <span className="focus-placeholder">选择今天最重要的一件事</span>
          </button>
        );
      })}
      <Popover
        open={pickerSlot !== null}
        onClose={() => setPickerSlot(null)}
        anchorRef={anchorRef}
        className="focus-picker-popover"
      >
        <div className="popover-search">
          <Search size={13} />
          <input
            data-autofocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索任务，或输入标题新建"
            aria-label="搜索任务"
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (candidates.length > 0 && query.trim()) {
                  setSlot(pickerSlot as number, candidates[0].id);
                  setPickerSlot(null);
                } else {
                  void createAndFocus();
                }
              }
            }}
          />
        </div>
        <div className="focus-picker-list">
          {candidates.length === 0 && !query.trim() && <div className="menu-empty">没有可选的任务</div>}
          {candidates.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              className="focus-picker-item"
              onClick={() => {
                setSlot(pickerSlot as number, candidate.id);
                setPickerSlot(null);
              }}
            >
              <span className="focus-picker-title">{candidate.title}</span>
              {(candidate.scheduledDate === today || candidate.dueDate === today) && (
                <span className="chip date tone-today">今天</span>
              )}
            </button>
          ))}
          {query.trim() && (
            <button type="button" className="focus-picker-item create" onClick={() => void createAndFocus()}>
              <Plus size={14} />
              新建「{query.trim()}」并设为焦点
            </button>
          )}
        </div>
      </Popover>
    </div>
  );
}

export function TodayView() {
  const { data, today, settings, reorderTasks } = useStore();
  const { route } = useRouter();
  const selectedId = route.params.get('task');
  const [mode, setMode] = useLocalStorageState<'list' | 'timeline'>('workbench.todayMode', 'list');
  const [doneOpen, setDoneOpen] = useState(false);
  const quickAdd = useRef<QuickAddHandle>(null);

  const all = data?.tasks ?? [];
  const top = useMemo(() => all.filter((t) => !t.deletedAt && !t.parentId), [all]);
  const open = useMemo(() => top.filter((t) => isDueToday(t, today)).sort(bySortOrder), [top, today]);
  const doneToday = useMemo(
    () =>
      top
        .filter((t) => t.status === 'done' && t.completedAt && toDateStr(new Date(t.completedAt)) === today)
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
    [top, today],
  );
  const unscheduled = useMemo(() => open.filter((t) => !t.startTime), [open]);
  const scheduled = useMemo(() => open.filter((t) => !!t.startTime), [open]);

  const focusMinutes = useMemo(
    () =>
      (data?.focusSessions ?? [])
        .filter((s) => s.kind === 'work' && toDateStr(new Date(s.startedAt)) === today)
        .reduce((sum, s) => sum + s.minutes, 0),
    [data?.focusSessions, today],
  );
  const habits = (data?.habits ?? []).filter((h) => !h.archived);
  const habitsDone = useMemo(() => {
    const set = new Set((data?.habitLogs ?? []).filter((l) => l.date === today).map((l) => l.habitId));
    return habits.filter((h) => set.has(h.id)).length;
  }, [data?.habitLogs, habits, today]);

  const total = open.length + doneToday.length;
  const ratio = total > 0 ? doneToday.length / total : 0;
  const radius = 22;
  const circumference = 2 * Math.PI * radius;

  const onDrop = (taskId: string, _groupKey: string, index: number) => {
    void reorderTasks(buildReorderItems(open, taskId, index));
  };

  return (
    <div className="view today-view">
      <section className="today-hero card">
        <div className="today-hero-text">
          <div className="today-date">{formatFullDate(today)}</div>
          <div className="today-greeting">{greeting()}，今天想先完成什么？</div>
        </div>
        <div className="today-stats">
          <svg className="today-ring" viewBox="0 0 56 56" aria-hidden="true">
            <circle className="today-ring-track" cx="28" cy="28" r={radius} />
            <circle
              className="today-ring-progress"
              cx="28"
              cy="28"
              r={radius}
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - ratio)}
            />
            <text x="28" y="32" textAnchor="middle" transform="rotate(90 28 28)">
              {Math.round(ratio * 100)}%
            </text>
          </svg>
          <div className="stat">
            <span className="stat-value">{open.length}</span>
            <span className="stat-label">待办</span>
          </div>
          <div className="stat">
            <span className="stat-value">{doneToday.length}</span>
            <span className="stat-label">已完成</span>
          </div>
          <div className="stat">
            <span className="stat-value">{focusMinutes}</span>
            <span className="stat-label">专注分钟</span>
          </div>
          <div className="stat">
            <span className="stat-value">
              {habitsDone}/{habits.length}
            </span>
            <span className="stat-label">习惯</span>
          </div>
        </div>
      </section>

      <div className="today-grid">
        <div className="today-main">
          <section className="card">
            <header className="card-head">
              <h2 className="card-title">
                <Target size={16} />
                今日焦点
              </h2>
              <span className="card-hint">最多三件，先做它们</span>
            </header>
            <FocusSlots />
          </section>

          <section className="card today-tasks">
            <header className="card-head">
              <h2 className="card-title">今日待办</h2>
              <div className="card-actions">
                <Segmented<'list' | 'timeline'>
                  size="sm"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'list', label: '列表', icon: <LayoutList size={14} />, title: '列表视图' },
                    { value: 'timeline', label: '时间轴', icon: <Columns3 size={14} />, title: '时间轴视图' },
                  ]}
                />
              </div>
            </header>
            <QuickAdd
              ref={quickAdd}
              defaults={{ scheduledDate: today, dueDate: today }}
              placeholder="今天要做什么？可以直接写「9:00 写周报 45分钟 !高」"
            />
            {mode === 'list' ? (
              <TaskList
                groups={[{ key: 'today', label: '待办', tasks: open, emptyText: '今天没有待办，享受一个轻松的时段' }]}
                sortable
                onDrop={onDrop}
                selectedId={selectedId}
                emptyState={<div className="today-empty">今天没有待办，享受一个轻松的时段</div>}
              />
            ) : (
              <div className="today-timeline">
                {unscheduled.length > 0 && (
                  <div className="unscheduled">
                    <div className="unscheduled-title">未安排时间 · 拖到时间轴上即可安排</div>
                    {unscheduled.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        selected={selectedId === task.id}
                        draggable
                        expandable={false}
                        onDragStart={(event: DragEvent<HTMLDivElement>) => {
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', task.id);
                        }}
                      />
                    ))}
                  </div>
                )}
                <DayTimeline
                  date={today}
                  tasks={scheduled}
                  onCreateAt={(time) => {
                    quickAdd.current?.focus();
                    quickAdd.current?.insert(time);
                  }}
                />
              </div>
            )}

            {settings.showCompletedInToday && doneToday.length > 0 && (
              <div className={cn('done-section', doneOpen && 'open')}>
                <button type="button" className="done-head" onClick={() => setDoneOpen((v) => !v)}>
                  <ChevronDown size={14} className={cn('collapse-icon', doneOpen && 'open')} />
                  <CheckCircle2 size={14} />
                  已完成
                  <span className="group-count">{doneToday.length}</span>
                </button>
                {doneOpen && (
                  <div className="done-body">
                    {doneToday.map((task) => (
                      <TaskRow key={task.id} task={task} selected={selectedId === task.id} expandable={false} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="today-side">
          <section className="card">
            <header className="card-head">
              <h2 className="card-title">专注</h2>
            </header>
            <FocusPanel />
          </section>

          <section className="card">
            <header className="card-head">
              <h2 className="card-title">习惯打卡</h2>
            </header>
            <HabitList date={today} />
          </section>

          <section className="card">
            <header className="card-head">
              <h2 className="card-title">今日小结</h2>
            </header>
            <JournalCard date={today} />
          </section>
        </div>
      </div>
    </div>
  );
}
