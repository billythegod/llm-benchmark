import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Flame, NotebookPen } from 'lucide-react';
import type { Task } from '../types';
import { useStore } from '../lib/store';
import { cn, groupBy } from '../lib/utils';
import {
  addDays,
  diffDays,
  endOfMonth,
  endOfWeek,
  formatDuration,
  formatFullDate,
  formatMonthDay,
  startOfWeek,
  toDateStr,
  weekdayShort,
} from '../lib/date';
import { EmptyState, Segmented } from '../lib/ui';
import { TaskCheckbox } from '../components/TaskRow';

type RangeKey = 'week' | 'lastWeek' | 'month' | 'days30';

const RANGES: { value: RangeKey; label: string }[] = [
  { value: 'week', label: '本周' },
  { value: 'lastWeek', label: '上周' },
  { value: 'month', label: '本月' },
  { value: 'days30', label: '近 30 天' },
];

function rangeFor(key: RangeKey, today: string, weekStartsOn: 0 | 1): { start: string; end: string } {
  const weekStart = startOfWeek(today, weekStartsOn);
  switch (key) {
    case 'lastWeek':
      return { start: addDays(weekStart, -7), end: addDays(weekStart, -1) };
    case 'month': {
      const d = new Date(`${today}T00:00:00`);
      return { start: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, end: endOfMonth(today) };
    }
    case 'days30':
      return { start: addDays(today, -29), end: today };
    default:
      return { start: weekStart, end: endOfWeek(today, weekStartsOn) };
  }
}

interface BarDatum {
  label: string;
  value: number;
  title: string;
}

function BarChart({ data, unit }: { data: BarDatum[]; unit: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const empty = data.every((d) => d.value === 0);
  return (
    <div className="bar-chart" role="img" aria-label={`每日${unit}柱状图`}>
      {empty && <div className="bar-chart-empty">这段时间还没有{unit}记录</div>}
      {data.map((datum, index) => (
        <div key={index} className="bar-col" title={datum.title}>
          <div className="bar-track">
            <div className="bar-fill" style={{ height: `${Math.max(datum.value > 0 ? 4 : 0, (datum.value / max) * 100)}%` }}>
              {datum.value > 0 && <span className="bar-value">{datum.value}</span>}
            </div>
          </div>
          <span className="bar-label">{datum.label}</span>
        </div>
      ))}
    </div>
  );
}

function heatLevel(score: number): number {
  if (score <= 0) return 0;
  if (score <= 2) return 1;
  if (score <= 4) return 2;
  if (score <= 7) return 3;
  return 4;
}

export function ReviewView() {
  const { data, today, settings, projectById } = useStore();
  const [range, setRange] = useState<RangeKey>('week');
  const { start, end } = useMemo(() => rangeFor(range, today, settings.weekStartsOn), [range, today, settings.weekStartsOn]);

  const stats = useMemo(() => {
    const tasks = data?.tasks ?? [];
    const sessions = data?.focusSessions ?? [];
    const logs = data?.habitLogs ?? [];
    const habits = (data?.habits ?? []).filter((h) => !h.archived);
    const inRange = (date: string) => date >= start && date <= end;

    const completed = tasks.filter(
      (t) => !t.deletedAt && t.status === 'done' && t.completedAt && inRange(toDateStr(new Date(t.completedAt))),
    );
    const focus = sessions.filter((s) => s.kind === 'work' && inRange(toDateStr(new Date(s.startedAt))));
    const focusMinutes = focus.reduce((sum, s) => sum + s.minutes, 0);
    const elapsedDays = Math.max(1, Math.min(diffDays(end, start) + 1, diffDays(today, start) + 1));
    const possible = habits.length * elapsedDays;
    const habitDone = logs.filter((l) => inRange(l.date) && habits.some((h) => h.id === l.habitId)).length;
    const journalDays = (data?.dailyLogs ?? []).filter((l) => inRange(l.date) && l.content.trim()).length;
    const overdue = tasks.filter((t) => !t.deletedAt && !t.parentId && t.status !== 'done' && !!t.dueDate && t.dueDate < today).length;

    const length = diffDays(end, start) + 1;
    const series = Array.from({ length }, (_, i) => {
      const date = addDays(start, i);
      const dayCompleted = completed.filter((t) => toDateStr(new Date(t.completedAt as string)) === date).length;
      const dayFocus = focus.filter((s) => toDateStr(new Date(s.startedAt)) === date).reduce((sum, s) => sum + s.minutes, 0);
      const dayHabits = logs.filter((l) => l.date === date && habits.some((h) => h.id === l.habitId)).length;
      return { date, completed: dayCompleted, focus: dayFocus, habits: dayHabits };
    });

    const byProject = new Map<string, { completed: number; minutes: number }>();
    const bump = (projectId: string | null, field: 'completed' | 'minutes', value: number) => {
      const key = projectId ?? 'none';
      const entry = byProject.get(key) ?? { completed: 0, minutes: 0 };
      entry[field] += value;
      byProject.set(key, entry);
    };
    for (const task of completed) bump(task.projectId, 'completed', 1);
    const taskById = new Map(tasks.map((t) => [t.id, t]));
    for (const session of focus) bump(session.taskId ? (taskById.get(session.taskId)?.projectId ?? null) : null, 'minutes', session.minutes);

    const habitRates = habits.map((habit) => {
      const done = logs.filter((l) => l.habitId === habit.id && inRange(l.date)).length;
      return { habit, done, rate: elapsedDays > 0 ? done / elapsedDays : 0 };
    });

    // 近 16 周活跃度
    const heatStart = addDays(startOfWeek(today, settings.weekStartsOn), -15 * 7);
    const heat: { date: string; score: number; title: string }[][] = [];
    const completedByDate = groupBy(completed, (t) => toDateStr(new Date(t.completedAt as string)));
    const focusByDate = groupBy(focus, (s) => toDateStr(new Date(s.startedAt)));
    const logsByDate = groupBy(logs, (l) => l.date);
    for (let w = 0; w < 16; w += 1) {
      const week = [];
      for (let d = 0; d < 7; d += 1) {
        const date = addDays(heatStart, w * 7 + d);
        const c = completedByDate.get(date)?.length ?? 0;
        const f = (focusByDate.get(date) ?? []).reduce((sum, s) => sum + s.minutes, 0);
        const h = logsByDate.get(date)?.length ?? 0;
        const score = c + Math.round(f / 25) + h;
        week.push({
          date,
          score,
          title: date > today ? '' : `${formatMonthDay(date)}：完成 ${c} 项，专注 ${f} 分钟，习惯 ${h} 次`,
        });
      }
      heat.push(week);
    }

    return {
      completed,
      focusMinutes,
      focusCount: focus.filter((s) => s.completed).length,
      habitDone,
      possible,
      journalDays,
      overdue,
      elapsedDays,
      series,
      byProject: [...byProject.entries()].sort((a, b) => b[1].completed + b[1].minutes / 25 - (a[1].completed + a[1].minutes / 25)),
      habitRates,
      heat,
    };
  }, [data, start, end, today, settings.weekStartsOn]);

  const labelFor = (date: string) => (stats.series.length > 10 ? date.slice(8) : weekdayShort(date).replace('周', ''));
  const completedSeries: BarDatum[] = stats.series.map((d) => ({
    label: labelFor(d.date),
    value: d.completed,
    title: `${formatFullDate(d.date)}：完成 ${d.completed} 项`,
  }));
  const focusSeries: BarDatum[] = stats.series.map((d) => ({
    label: labelFor(d.date),
    value: d.focus,
    title: `${formatFullDate(d.date)}：专注 ${d.focus} 分钟`,
  }));
  const maxProject = Math.max(1, ...stats.byProject.map(([, v]) => Math.max(v.completed, v.minutes / 25)));
  const completedGroups = useMemo(
    () =>
      [...groupBy(stats.completed, (t) => toDateStr(new Date(t.completedAt as string))).entries()].sort((a, b) =>
        b[0].localeCompare(a[0]),
      ),
    [stats.completed],
  );

  return (
    <div className="view review-view">
      <header className="view-head">
        <div className="view-head-main">
          <p className="view-subtitle">
            {formatMonthDay(start)} – {formatMonthDay(end)}
            {stats.overdue > 0 && <> · 当前有 <span className="text-danger">{stats.overdue} 个逾期任务</span></>}
          </p>
        </div>
        <Segmented<RangeKey> value={range} onChange={setRange} options={RANGES} />
      </header>

      <div className="kpi-grid">
        <div className="card kpi">
          <div className="kpi-icon success">
            <CheckCircle2 size={18} />
          </div>
          <div>
            <div className="kpi-value">{stats.completed.length}</div>
            <div className="kpi-label">完成任务</div>
          </div>
          <div className="kpi-foot">日均 {stats.elapsedDays ? (stats.completed.length / stats.elapsedDays).toFixed(1) : '0'}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-icon accent">
            <Clock size={18} />
          </div>
          <div>
            <div className="kpi-value">{formatDuration(stats.focusMinutes)}</div>
            <div className="kpi-label">专注时长</div>
          </div>
          <div className="kpi-foot">{stats.focusCount} 个番茄</div>
        </div>
        <div className="card kpi">
          <div className="kpi-icon warning">
            <Flame size={18} />
          </div>
          <div>
            <div className="kpi-value">{stats.possible ? `${Math.round((stats.habitDone / stats.possible) * 100)}%` : '—'}</div>
            <div className="kpi-label">习惯完成率</div>
          </div>
          <div className="kpi-foot">
            {stats.habitDone}/{stats.possible} 次
          </div>
        </div>
        <div className="card kpi">
          <div className="kpi-icon info">
            <NotebookPen size={18} />
          </div>
          <div>
            <div className="kpi-value">{stats.journalDays}</div>
            <div className="kpi-label">记录天数</div>
          </div>
          <div className="kpi-foot">共 {stats.elapsedDays} 天</div>
        </div>
      </div>

      <div className="review-grid">
        <section className="card">
          <header className="card-head">
            <h2 className="card-title">每日完成</h2>
            <span className="card-hint">单位：项</span>
          </header>
          <BarChart data={completedSeries} unit="完成数" />
        </section>
        <section className="card">
          <header className="card-head">
            <h2 className="card-title">每日专注</h2>
            <span className="card-hint">单位：分钟</span>
          </header>
          <BarChart data={focusSeries} unit="专注时长" />
        </section>
      </div>

      <div className="review-grid">
        <section className="card">
          <header className="card-head">
            <h2 className="card-title">项目投入</h2>
            <span className="card-hint">完成任务 / 专注时长</span>
          </header>
          {stats.byProject.length === 0 ? (
            <div className="group-empty">这段时间还没有完成的任务或专注记录</div>
          ) : (
            <div className="project-bars">
              {stats.byProject.map(([key, value]) => {
                const project = key === 'none' ? undefined : projectById.get(key);
                return (
                  <div key={key} className="project-bar-row">
                    <div className="project-bar-name">
                      <i className="dot" style={{ background: project?.color ?? 'var(--text-muted)' }} />
                      {project?.name ?? '无项目'}
                    </div>
                    <div className="project-bar-tracks">
                      <div className="project-bar-track" title={`完成 ${value.completed} 项`}>
                        <div className="project-bar-fill" style={{ width: `${(value.completed / maxProject) * 100}%`, background: project?.color ?? 'var(--text-muted)' }} />
                      </div>
                      <div className="project-bar-track" title={`专注 ${value.minutes} 分钟`}>
                        <div className="project-bar-fill soft" style={{ width: `${(value.minutes / 25 / maxProject) * 100}%`, background: project?.color ?? 'var(--text-muted)' }} />
                      </div>
                    </div>
                    <div className="project-bar-values">
                      <span>{value.completed} 项</span>
                      <span>{value.minutes} 分</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card">
          <header className="card-head">
            <h2 className="card-title">习惯坚持</h2>
            <span className="card-hint">按天数统计</span>
          </header>
          {stats.habitRates.length === 0 ? (
            <div className="group-empty">还没有习惯</div>
          ) : (
            <div className="habit-rates">
              {stats.habitRates.map(({ habit, done, rate }) => (
                <div key={habit.id} className="habit-rate-row">
                  <span className="habit-rate-name">
                    <span className="habit-icon">{habit.icon}</span>
                    {habit.name}
                  </span>
                  <div className="habit-rate-track">
                    <div className="habit-rate-fill" style={{ width: `${Math.min(100, rate * 100)}%`, background: habit.color }} />
                  </div>
                  <span className="habit-rate-value">
                    {done} 天 · {Math.round(rate * 100)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <header className="card-head">
          <h2 className="card-title">活跃热力图</h2>
          <span className="card-hint">近 16 周：完成任务、专注与习惯打卡</span>
        </header>
        <div className="heatmap-wrap">
          <div className="heatmap">
            {stats.heat.map((week, index) => (
              <div key={index} className="heatmap-week">
                {week.map((day) => (
                  <i
                    key={day.date}
                    className={cn('heatmap-cell', `level-${heatLevel(day.score)}`, day.date === today && 'today', day.date > today && 'future')}
                    title={day.title}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="heatmap-legend">
            <span>少</span>
            {[0, 1, 2, 3, 4].map((level) => (
              <i key={level} className={`heatmap-cell level-${level}`} />
            ))}
            <span>多</span>
          </div>
        </div>
      </section>

      <section className="card">
        <header className="card-head">
          <h2 className="card-title">完成清单</h2>
          <span className="card-hint">{stats.completed.length} 项</span>
        </header>
        {completedGroups.length === 0 ? (
          <EmptyState compact title="这段时间还没有完成的任务" description="完成一些任务后，这里会按日期列出清单。" />
        ) : (
          <div className="done-groups">
            {completedGroups.map(([date, items]) => (
              <div key={date} className="done-group">
                <div className="done-group-date">
                  {formatFullDate(date)}
                  <span className="group-count">{items.length}</span>
                </div>
                {items.map((task: Task) => {
                  const project = task.projectId ? projectById.get(task.projectId) : undefined;
                  return (
                    <div key={task.id} className="done-row">
                      <TaskCheckbox task={task} size="sm" />
                      <span className="done-row-title">{task.title}</span>
                      {project && (
                        <span className="chip project">
                          <i className="dot" style={{ background: project.color }} />
                          {project.name}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
