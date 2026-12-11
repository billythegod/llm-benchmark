// 日期时间工具。所有"日期"都是本地时区的 'YYYY-MM-DD' 字符串，时间戳是 ISO 字符串。
// 注意：不要用 toISOString() 拼日期键，那是 UTC，晚上八点以后会差一天。

export const DAY_MS = 86400000;
export const WEEKDAYS_CN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const WEEKDAY_SHORT = ['一', '二', '三', '四', '五', '六', '日'];

const pad2 = (n) => String(n).padStart(2, '0');

/** Date → 'YYYY-MM-DD'（本地） */
export function toKey(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 'YYYY-MM-DD' → 当天本地零点的 Date */
export function fromKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 是否是真实存在的日期 */
export function isValidKey(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key ?? ''))) return false;
  const date = fromKey(key);
  return !Number.isNaN(date.getTime()) && toKey(date) === key;
}

/** 是否是 'HH:mm' */
export function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value ?? ''));
}

export function addDays(key, n) {
  const date = fromKey(key);
  date.setDate(date.getDate() + n);
  return toKey(date);
}

/** a − b 的天数（a 晚于 b 为正） */
export function diffDays(a, b) {
  return Math.round((fromKey(a) - fromKey(b)) / DAY_MS);
}

/** 星期几：1 = 周一 … 7 = 周日 */
export function weekday(key) {
  const day = fromKey(key).getDay();
  return day === 0 ? 7 : day;
}

/** 所在周的第一天 */
export function startOfWeek(key, weekStart = 1) {
  const offset = (weekday(key) - (weekStart === 0 ? 7 : weekStart) + 7) % 7;
  return addDays(key, -offset);
}

export function endOfMonth(key) {
  const date = fromKey(key);
  return toKey(new Date(date.getFullYear(), date.getMonth() + 1, 0));
}

export function fmtMonthDay(key) {
  const date = fromKey(key);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function fmtFull(key) {
  const date = fromKey(key);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 今年内的日期省略年份 */
export function fmtCn(key, today = toKey()) {
  if (!isValidKey(key)) return '';
  return fromKey(key).getFullYear() === fromKey(today).getFullYear() ? fmtMonthDay(key) : fmtFull(key);
}

/** '一'…'日'：WEEKDAY_SHORT 是周一在前，而 getDay() 是周日在前，这里负责对齐 */
export function weekdayChar(keyOrDate) {
  const date = keyOrDate instanceof Date ? keyOrDate : fromKey(keyOrDate);
  return WEEKDAY_SHORT[(date.getDay() + 6) % 7];
}

/** 周一…周日 */
export function fmtWeekday(key) {
  return `周${weekdayChar(key)}`;
}

/** 今天 / 明天 / 后天 / 昨天 / 周X / M月D日 */
export function relDate(key, today = toKey()) {
  const n = diffDays(key, today);
  if (n === 0) return '今天';
  if (n === 1) return '明天';
  if (n === 2) return '后天';
  if (n === -1) return '昨天';
  if (n > 0 && n < 7) return fmtWeekday(key);
  return fmtCn(key, today);
}

/** 到期日的展示文字和语气：overdue 逾期 / today 今天 / soon 七天内 / later 更晚 / none 无日期 */
export function dueInfo(key, today = toKey()) {
  if (!key) return { text: '', tone: 'none', days: null };
  const days = diffDays(key, today);
  if (days < 0) return { text: `逾期 ${-days} 天`, tone: 'overdue', days };
  if (days === 0) return { text: '今天', tone: 'today', days };
  if (days === 1) return { text: '明天', tone: 'soon', days };
  if (days < 7) return { text: fmtWeekday(key), tone: 'soon', days };
  return { text: fmtCn(key, today), tone: 'later', days };
}

export function fmtTime(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function fmtDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${fmtMonthDay(toKey(date))} ${fmtTime(date)}`;
}

export function fmtDateTimeFull(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${fmtFull(toKey(date))} ${fmtTime(date)}`;
}

/** 相对时间：刚刚 / 5 分钟前 / 3 小时前 / 昨天 14:20 / 11月20日 / 带年份 */
export function relTime(iso, now = Date.now()) {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const diff = now - time;
  if (diff < 0) return fmtDateTime(iso);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  const todayKey = toKey(new Date(now));
  const itemKey = toKey(new Date(time));
  if (hours < 6) return `${hours} 小时前`;
  if (itemKey === todayKey) return fmtTime(iso);
  if (itemKey === addDays(todayKey, -1)) return `昨天 ${fmtTime(iso)}`;
  if (diff < 7 * DAY_MS) return `${fmtWeekday(itemKey)} ${fmtTime(iso)}`;
  return fmtDateTimeFull(iso);
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return '夜深了';
  if (hour < 9) return '早上好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

/** 毫秒 → 'mm:ss' 或 'h:mm:ss' */
export function fmtDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(seconds)}` : `${pad2(minutes)}:${pad2(seconds)}`;
}

/** 'HH:mm' → 当天剩余毫秒；格式不对返回 null */
export function msUntil(time, now = new Date()) {
  if (!isValidTime(time)) return null;
  const [hh, mm] = time.split(':').map(Number);
  const target = new Date(now);
  target.setHours(hh, mm, 0, 0);
  return target.getTime() - now.getTime();
}

export function clockLabel(date = new Date()) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}
