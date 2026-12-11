/* ------------------------------ DOM 工具 ------------------------------ */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** 创建元素 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(3)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** 事件委托 */
export function delegate(root, type, selector, fn) {
  root.addEventListener(type, (e) => {
    const t = e.target.closest(selector);
    if (t && root.contains(t)) fn(e, t);
  });
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function debounce(fn, ms = 350) {
  let t;
  const wrapped = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  wrapped.cancel = () => clearTimeout(t);
  wrapped.flush = (...a) => { clearTimeout(t); fn(...a); };
  return wrapped;
}

export function uid() {
  return Math.random().toString(36).slice(2, 9);
}

/* ------------------------------ 日期工具 ------------------------------ */

export const DAY_MS = 86400000;
export const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];

export function ymd(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseYmd(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(s, n) {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export function today() {
  return ymd(new Date());
}

/** 两个 YYYY-MM-DD 相差天数 */
export function diffDays(a, b) {
  return Math.round((parseYmd(a) - parseYmd(b)) / DAY_MS);
}

/** 本周（周一为首）的 7 天 */
export function weekOf(dateStr = today()) {
  const d = parseYmd(dateStr);
  const dow = (d.getDay() + 6) % 7; // 0=周一
  const mon = new Date(d);
  mon.setDate(d.getDate() - dow);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(mon);
    x.setDate(mon.getDate() + i);
    return ymd(x);
  });
}

export function monthDays(dateStr = today()) {
  const d = parseYmd(dateStr);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

const pad = (n) => String(n).padStart(2, '0');

/** 人类友好的日期描述 */
export function humanDate(s) {
  if (!s) return '';
  const t = today();
  const d = diffDays(s, t);
  const dt = parseYmd(s);
  const md = `${dt.getMonth() + 1}月${dt.getDate()}日`;
  if (d === 0) return '今天';
  if (d === 1) return '明天';
  if (d === 2) return '后天';
  if (d === -1) return '昨天';
  if (d > 2 && d <= 7) return `${d} 天后`;
  if (d < -1 && d >= -7) return `逾期 ${-d} 天`;
  if (dt.getFullYear() === new Date().getFullYear()) return md;
  return `${dt.getFullYear()}年${md}`;
}

export function relTime(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 45) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  const d = new Date(t);
  const dayStr = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const todayS = today();
  if (ymd(d) === todayS) return `今天 ${hm}`;
  if (ymd(d) === addDays(todayS, -1)) return `昨天 ${hm}`;
  if (d.getFullYear() === new Date().getFullYear()) return `${dayStr} ${hm}`;
  return `${d.getFullYear()}-${dayStr}`;
}

export function greeting() {
  const hh = new Date().getHours();
  if (hh < 5) return '夜深了';
  if (hh < 11) return '早上好';
  if (hh < 13) return '中午好';
  if (hh < 18) return '下午好';
  if (hh < 23) return '晚上好';
  return '夜深了';
}

export function weekdayCn(dateStr = today()) {
  return '星期' + WEEK_CN[parseYmd(dateStr).getDay()];
}

export function longDate(dateStr = today()) {
  const d = parseYmd(dateStr);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${weekdayCn(dateStr)}`;
}

/* ---------------------------- 其它格式化 ---------------------------- */

export const PRIORITY = {
  3: { label: '高', short: '高' },
  2: { label: '中', short: '中' },
  1: { label: '低', short: '低' },
  0: { label: '无', short: '' },
};

export function parseTags(str) {
  return String(str || '').split(/[,，\s]+/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
}

export function stripMd(s) {
  return String(s || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_~]{1,3}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function noteExcerpt(body, len = 120) {
  const s = stripMd(body);
  return s.length > len ? s.slice(0, len) + '…' : s;
}

/** 轻量高亮：把匹配片段包上 <mark>（输入已转义） */
export function highlight(text, query) {
  const safe = esc(text);
  if (!query) return safe;
  const q = esc(query).trim();
  if (!q) return safe;
  const idx = safe.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return safe;
  return safe.slice(0, idx) + '<mark>' + safe.slice(idx, idx + q.length) + '</mark>' + safe.slice(idx + q.length);
}