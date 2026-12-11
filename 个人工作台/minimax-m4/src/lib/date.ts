// 日期工具：全部使用本地时区的 YYYY-MM-DD 字符串，避免 UTC 偏移带来的「差一天」问题。
import type { Recurrence } from '../types';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const WEEKDAY_FULL = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(): string {
  return toDateStr(new Date());
}

export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isDateStr(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function addMonths(s: string, n: number): string {
  const d = parseDate(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth())));
  return toDateStr(d);
}

/** a - b，单位为天 */
export function diffDays(a: string, b: string): number {
  const ms = parseDate(a).getTime() - parseDate(b).getTime();
  return Math.round(ms / 86_400_000);
}

export function dayOfWeek(s: string): number {
  return parseDate(s).getDay();
}

export function isWeekend(s: string): boolean {
  const d = dayOfWeek(s);
  return d === 0 || d === 6;
}

export function startOfWeek(s: string, weekStartsOn: 0 | 1 = 1): string {
  const d = dayOfWeek(s);
  const delta = (d - weekStartsOn + 7) % 7;
  return addDays(s, -delta);
}

export function endOfWeek(s: string, weekStartsOn: 0 | 1 = 1): string {
  return addDays(startOfWeek(s, weekStartsOn), 6);
}

export function endOfMonth(s: string): string {
  const d = parseDate(s);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(daysInMonth(d.getFullYear(), d.getMonth()))}`;
}

export function weekdayShort(s: string): string {
  return `周${WEEKDAYS[dayOfWeek(s)]}`;
}

export function weekdayFull(s: string): string {
  return WEEKDAY_FULL[dayOfWeek(s)];
}

export function formatMonthDay(s: string): string {
  const d = parseDate(s);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatFullDate(s: string): string {
  return `${formatMonthDay(s)} ${weekdayFull(s)}`;
}

export function formatYearMonth(year: number, monthIndex: number): string {
  return `${year} 年 ${monthIndex + 1} 月`;
}

export function formatTime(t: string | null): string {
  if (!t) return '';
  return t.slice(0, 5);
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(mins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, mins));
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function formatDurationShort(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h${m}m` : `${h}h`;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

export function isDueToday(
  task: { status: string; scheduledDate: string | null; dueDate: string | null },
  today: string,
): boolean {
  if (task.status === 'done') return false;
  if (task.scheduledDate === today || task.dueDate === today) return true;
  if (task.dueDate && task.dueDate < today) return !task.scheduledDate || task.scheduledDate <= today;
  return !!task.scheduledDate && task.scheduledDate < today;
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'future' | 'none';

export function dueInfo(date: string | null, today = todayStr(), scheduled = false): { label: string; tone: DueTone } {
  if (!date) return { label: '', tone: 'none' };
  const diff = diffDays(date, today);
  if (diff < -1) return { label: scheduled ? `${-diff} 天前` : `逾期 ${-diff} 天`, tone: 'overdue' };
  if (diff === -1) return { label: '昨天', tone: 'overdue' };
  if (diff === 0) return { label: '今天', tone: 'today' };
  if (diff === 1) return { label: '明天', tone: 'soon' };
  if (diff === 2) return { label: '后天', tone: 'soon' };
  if (diff <= 6) return { label: weekdayShort(date), tone: 'future' };
  const d = parseDate(date);
  const sameYear = d.getFullYear() === parseDate(today).getFullYear();
  return { label: sameYear ? formatMonthDay(date) : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`, tone: 'future' };
}

export function formatRelativeTime(iso: string, now = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';
  const seconds = Math.floor((now.getTime() - then.getTime()) / 1000);
  if (seconds < 60) return '刚刚';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  const today = toDateStr(now);
  const thatDay = toDateStr(then);
  if (thatDay === today) return `今天 ${pad(then.getHours())}:${pad(then.getMinutes())}`;
  if (thatDay === addDays(today, -1)) return `昨天 ${pad(then.getHours())}:${pad(then.getMinutes())}`;
  const sameYear = then.getFullYear() === now.getFullYear();
  const base = `${then.getMonth() + 1}月${then.getDate()}日`;
  return sameYear ? base : `${then.getFullYear()}年${base}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 一个月视图的网格（6 行 × 7 列），包含前后月份补齐的日期 */
export function monthGrid(year: number, monthIndex: number, weekStartsOn: 0 | 1 = 1): { date: string; inMonth: boolean }[] {
  const first = `${year}-${pad(monthIndex + 1)}-01`;
  const start = startOfWeek(first, weekStartsOn);
  const cells: { date: string; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = addDays(start, i);
    const d = parseDate(date);
    cells.push({ date, inMonth: d.getMonth() === monthIndex && d.getFullYear() === year });
  }
  return cells;
}

export function weekdayHeaders(weekStartsOn: 0 | 1 = 1): string[] {
  const out: string[] = [];
  for (let i = 0; i < 7; i += 1) out.push(WEEKDAYS[(i + weekStartsOn) % 7]);
  return out;
}

function stepOnce(date: string, recurrence: Recurrence): string {
  switch (recurrence) {
    case 'daily':
      return addDays(date, 1);
    case 'weekdays': {
      let next = addDays(date, 1);
      while (isWeekend(next)) next = addDays(next, 1);
      return next;
    }
    case 'weekly':
      return addDays(date, 7);
    case 'monthly':
      return addMonths(date, 1);
    case 'yearly':
      return addMonths(date, 12);
    default:
      return date;
  }
}

/** 重复任务完成后，下一次应落在哪一天（不会早于今天） */
export function nextOccurrence(base: string, recurrence: Recurrence, today = todayStr()): string {
  let next = stepOnce(base < today ? today : base, recurrence);
  if (recurrence === 'weekdays') {
    while (isWeekend(next)) next = addDays(next, 1);
  }
  return next;
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
