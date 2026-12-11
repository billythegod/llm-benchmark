// Date helpers. Calendar dates are "YYYY-MM-DD" strings in the local time zone.

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const pad = (value) => String(value).padStart(2, '0');

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO(now = new Date()) {
  return toISODate(now);
}

export function parseISODate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** True for a real calendar date written as YYYY-MM-DD, for example 2026-02-28 but not 2026-02-30. */
export function isISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function utcMidnight(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(from, to) {
  return Math.round((utcMidnight(to) - utcMidnight(from)) / 86_400_000);
}

export function addDays(iso, days) {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function weekdayName(iso) {
  return WEEKDAYS[new Date(utcMidnight(iso)).getUTCDay()];
}

/** "6月11日", or "2025年6月11日" when the year differs from `today`. */
export function monthDay(iso, today = todayISO()) {
  const [year, month, day] = iso.split('-').map(Number);
  const base = `${month}月${day}日`;
  return year === Number(today.slice(0, 4)) ? base : `${year}年${base}`;
}

/** "今天", "明天", "昨天", or "6月11日 周三". */
export function dayLabel(iso, today = todayISO()) {
  const diff = diffDays(today, iso);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === -1) return '昨天';
  return `${monthDay(iso, today)} ${weekdayName(iso)}`;
}

/** "2025年6月11日 周三" for headings. */
export function longDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return `${year}年${month}月${day}日 ${weekdayName(iso)}`;
}

/** Due-date text and a tone used for colouring: overdue, today, soon, later. */
export function dueInfo(iso, today = todayISO()) {
  const diff = diffDays(today, iso);
  if (diff < 0) return { label: `逾期 ${-diff} 天`, tone: 'overdue' };
  if (diff === 0) return { label: '今天到期', tone: 'today' };
  if (diff === 1) return { label: '明天到期', tone: 'soon' };
  return { label: `${monthDay(iso, today)} 到期`, tone: diff <= 7 ? 'soon' : 'later' };
}

/** "刚刚", "12 分钟前", "3 小时前", "昨天 09:40", or "6月11日 09:40". */
export function relativeTime(isoTimestamp, now = new Date()) {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '';
  const seconds = (now.getTime() - date.getTime()) / 1000;
  if (seconds < 60) return '刚刚';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;

  const hours = Math.floor(minutes / 60);
  const today = toISODate(now);
  const day = toISODate(date);
  if (hours < 24 && day === today) return `${hours} 小时前`;

  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (diffDays(day, today) === 1) return `昨天 ${time}`;
  return `${monthDay(day, today)} ${time}`;
}

/** "2025-06-11 09:40" in local time, for detail views. */
export function formatDateTime(isoTimestamp) {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '';
  return `${toISODate(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}
