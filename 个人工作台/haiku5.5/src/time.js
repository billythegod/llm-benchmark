const pad = (value, size = 2) => String(value).padStart(size, '0');

/** Local calendar date as YYYY-MM-DD (not UTC). */
export function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Sortable, file-name-safe local timestamp: YYYYMMDD-HHmmss-SSS. */
export function fileStamp(date = new Date()) {
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${localDateString(date).replaceAll('-', '')}-${time}-${pad(date.getMilliseconds(), 3)}`;
}
