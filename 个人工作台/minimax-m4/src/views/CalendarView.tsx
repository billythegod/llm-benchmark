import { useMemo, useState } from 'react';
import type { DragEvent } from 'react';
import { ChevronLeft, ChevronRight, GripVertical } from 'lucide-react';
import type { Task } from '../types';
import { useStore } from '../lib/store';
import { useRouter } from '../lib/router';
import { bySortOrder, cn, groupBy } from '../lib/utils';
import {
  addDays,
  formatFullDate,
  formatYearMonth,
  monthGrid,
  parseDate,
  timeToMinutes,
  toDateStr,
  weekdayHeaders,
} from '../lib/date';
import { QuickAdd } from '../components/QuickAdd';
import { TaskRow } from '../components/TaskRow';
import { HabitList } from '../components/HabitList';
import { JournalCard } from '../components/JournalCard';

interface CellItem {
  task: Task;
  kind: 'scheduled' | 'due';
}

const MAX_VISIBLE = 3;

export function CalendarView() {
  const { data, today, settings, updateTask, taskById } = useStore();
  const { route } = useRouter();
  const selectedId = route.params.get('task');
  const initial = parseDate(today);
  const [cursor, setCursor] = useState(() => ({ year: initial.getFullYear(), month: initial.getMonth() }));
  const [selected, setSelected] = useState(today);

  const cells = useMemo(() => monthGrid(cursor.year, cursor.month, settings.weekStartsOn), [cursor, settings.weekStartsOn]);
  const headers = useMemo(() => weekdayHeaders(settings.weekStartsOn), [settings.weekStartsOn]);

  const tasks = useMemo(() => (data?.tasks ?? []).filter((t) => !t.deletedAt && !t.parentId), [data?.tasks]);
  const byScheduled = useMemo(() => groupBy(tasks.filter((t) => t.scheduledDate), (t) => t.scheduledDate as string), [tasks]);
  const byDue = useMemo(() => groupBy(tasks.filter((t) => t.dueDate), (t) => t.dueDate as string), [tasks]);
  const logsByDate = useMemo(() => groupBy(data?.habitLogs ?? [], (l) => l.date), [data?.habitLogs]);
  const journalDates = useMemo(
    () => new Set((data?.dailyLogs ?? []).filter((l) => l.content.trim()).map((l) => l.date)),
    [data?.dailyLogs],
  );
  const habitsCount = (data?.habits ?? []).filter((h) => !h.archived).length;
  const completedByDate = useMemo(
    () =>
      groupBy(
        tasks.filter((t) => t.status === 'done' && t.completedAt),
        (t) => toDateStr(new Date(t.completedAt as string)),
      ),
    [tasks],
  );

  const itemsFor = (date: string): CellItem[] => {
    const items: CellItem[] = [];
    for (const task of byScheduled.get(date) ?? []) items.push({ task, kind: 'scheduled' });
    for (const task of byDue.get(date) ?? []) {
      if (task.scheduledDate !== date) items.push({ task, kind: 'due' });
    }
    return items.sort((a, b) => {
      const done = Number(a.task.status === 'done') - Number(b.task.status === 'done');
      if (done !== 0) return done;
      const time = (a.task.startTime ? timeToMinutes(a.task.startTime) : 9999) - (b.task.startTime ? timeToMinutes(b.task.startTime) : 9999);
      return time || bySortOrder(a.task, b.task);
    });
  };

  const moveTo = (id: string, kind: string, date: string) => {
    const task = taskById.get(id);
    if (!task) return;
    if (task.scheduledDate === task.dueDate) void updateTask(id, { scheduledDate: date, dueDate: date });
    else if (kind === 'due') void updateTask(id, { dueDate: date });
    else void updateTask(id, { scheduledDate: date });
  };

  const onDropCell = (event: DragEvent<HTMLDivElement>, date: string) => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    if (!id) return;
    moveTo(id, event.dataTransfer.getData('text/kind') || 'scheduled', date);
  };

  const shiftMonth = (delta: number) => {
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };
  const goToday = () => {
    const d = parseDate(today);
    setCursor({ year: d.getFullYear(), month: d.getMonth() });
    setSelected(today);
  };

  const dayTasks = useMemo(() => itemsFor(selected).filter((i) => i.task.status !== 'done'), [selected, byScheduled, byDue]);
  const dayDone = completedByDate.get(selected) ?? [];
  const unscheduled = useMemo(
    () => tasks.filter((t) => t.status !== 'done' && !t.scheduledDate && !t.dueDate).sort(bySortOrder),
    [tasks],
  );

  return (
    <div className="view calendar-view">
      <div className="calendar-main card">
        <header className="calendar-head">
          <div className="calendar-nav">
            <button type="button" className="icon-btn" aria-label="上个月" onClick={() => shiftMonth(-1)}>
              <ChevronLeft size={17} />
            </button>
            <h2 className="calendar-title">{formatYearMonth(cursor.year, cursor.month)}</h2>
            <button type="button" className="icon-btn" aria-label="下个月" onClick={() => shiftMonth(1)}>
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="calendar-legend">
            <span className="legend-item">
              <i className="legend-dot scheduled" /> 计划
            </span>
            <span className="legend-item">
              <i className="legend-dot due" /> 截止
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={goToday}>
              今天
            </button>
          </div>
        </header>

        <div className="calendar-weekdays">
          {headers.map((label, index) => (
            <div key={label} className={cn('calendar-weekday', (index + settings.weekStartsOn) % 7 >= 5 && 'weekend')}>
              {label}
            </div>
          ))}
        </div>

        <div className="calendar-grid">
          {cells.map((cell) => {
            const items = itemsFor(cell.date);
            const visible = items.slice(0, MAX_VISIBLE);
            const rest = items.length - visible.length;
            const logs = logsByDate.get(cell.date)?.length ?? 0;
            const isToday = cell.date === today;
            const isSelected = cell.date === selected;
            return (
              <div
                key={cell.date}
                className={cn('calendar-cell', !cell.inMonth && 'outside', isToday && 'today', isSelected && 'selected')}
                onClick={() => setSelected(cell.date)}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(event) => onDropCell(event, cell.date)}
              >
                <div className="calendar-cell-head">
                  <span className="calendar-day">{parseDate(cell.date).getDate()}</span>
                  <span className="calendar-marks">
                    {journalDates.has(cell.date) && <i className="mark journal" title="有小结" />}
                    {habitsCount > 0 && logs > 0 && (
                      <i className={cn('mark habit', logs >= habitsCount && 'full')} title={`习惯 ${logs}/${habitsCount}`} />
                    )}
                  </span>
                </div>
                <div className="calendar-cell-items">
                  {visible.map((item) => (
                    <div
                      key={`${item.kind}-${item.task.id}`}
                      className={cn('calendar-chip', item.kind, item.task.status === 'done' && 'done', item.kind === 'due' && item.task.dueDate && item.task.dueDate < today && 'overdue')}
                      draggable
                      title={`${item.kind === 'due' ? '截止' : '计划'}：${item.task.title}`}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', item.task.id);
                        event.dataTransfer.setData('text/kind', item.kind);
                      }}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {item.task.startTime && <span className="calendar-chip-time">{item.task.startTime.slice(0, 5)}</span>}
                      <span className="calendar-chip-title">{item.task.title}</span>
                    </div>
                  ))}
                  {rest > 0 && <div className="calendar-more">还有 {rest} 项</div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <aside className="calendar-side">
        <section className="card">
          <header className="card-head">
            <div className="day-nav">
              <button type="button" className="icon-btn icon-btn-sm" aria-label="前一天" onClick={() => setSelected(addDays(selected, -1))}>
                <ChevronLeft size={15} />
              </button>
              <h2 className="card-title">{formatFullDate(selected)}</h2>
              <button type="button" className="icon-btn icon-btn-sm" aria-label="后一天" onClick={() => setSelected(addDays(selected, 1))}>
                <ChevronRight size={15} />
              </button>
            </div>
            {selected === today && <span className="chip date tone-today">今天</span>}
          </header>
          <QuickAdd defaults={{ scheduledDate: selected, dueDate: selected }} placeholder="在这天添加任务" showHints={false} />
          <div className="day-tasks">
            {dayTasks.length === 0 ? (
              <div className="group-empty">这天没有安排</div>
            ) : (
              dayTasks.map((item) => <TaskRow key={`${item.kind}-${item.task.id}`} task={item.task} selected={selectedId === item.task.id} expandable={false} />)
            )}
          </div>
          {dayDone.length > 0 && (
            <div className="day-done">
              <div className="day-done-title">当天完成 {dayDone.length}</div>
              {dayDone.map((task) => (
                <TaskRow key={task.id} task={task} selected={selectedId === task.id} expandable={false} />
              ))}
            </div>
          )}
        </section>

        {selected <= today && (
          <section className="card">
            <header className="card-head">
              <h2 className="card-title">习惯</h2>
            </header>
            <HabitList date={selected} />
          </section>
        )}

        <section className="card">
          <header className="card-head">
            <h2 className="card-title">{selected === today ? '今日小结' : '当天小结'}</h2>
          </header>
          <JournalCard date={selected} placeholder="写下这一天的回顾…" />
        </section>

        {unscheduled.length > 0 && (
          <section className="card">
            <header className="card-head">
              <h2 className="card-title">未安排</h2>
              <span className="card-hint">拖到日历上即可安排</span>
            </header>
            <div className="unscheduled-list">
              {unscheduled.slice(0, 20).map((task) => (
                <div
                  key={task.id}
                  className="unscheduled-item"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', task.id);
                    event.dataTransfer.setData('text/kind', 'scheduled');
                  }}
                >
                  <GripVertical size={13} />
                  <span>{task.title}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}
