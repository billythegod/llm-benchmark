/* 通用工具：图标、日期、DOM、Markdown */

const ICONS = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  tasks: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 12l2.5 2.5L16 9"/>',
  habits: '<path d="M17 2.5l3.5 3.5L17 9.5"/><path d="M3.5 11V9a3 3 0 013-3h14"/><path d="M7 21.5L3.5 18 7 14.5"/><path d="M20.5 13v2a3 3 0 01-3 3h-14"/>',
  notes: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  database: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/><path d="M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  edit: '<path d="M4 20h4l10-10a2.8 2.8 0 00-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2M6 7l1 13a1 1 0 001 1h8a1 1 0 001-1l1-13"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  left: '<path d="M14 6l-6 6 6 6"/>',
  right: '<path d="M10 6l6 6-6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  play: '<path d="M7 4.5l12 7.5-12 7.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  reset: '<path d="M3 12a9 9 0 1015.5-6.2M3 4v5h5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  tag: '<path d="M20.6 13.4L13.4 20.6a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
  pin: '<path d="M12 17v5M8 3h8l-1 6 3 3v2H6v-2l3-3z"/>',
  bold: '<path d="M7 5h6a4 4 0 010 8H7z"/><path d="M7 13h7a4 4 0 010 8H7z"/>',
  italic: '<path d="M15 5h-5M14 19H9M14 5L9 19"/>',
  code: '<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
  download: '<path d="M12 4v11M7.5 11l4.5 4.5L16.5 11M4 20h16"/>',
  upload: '<path d="M12 16V5M7.5 9L12 4.5 16.5 9M4 20h16"/>',
  alert: '<path d="M12 3l9.5 17H2.5z"/><path d="M12 9v5M12 17.2v.1"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  sunrise: '<path d="M12 3v4M5.6 9.6L4.2 8.2M18.4 9.6l1.4-1.4M2 18h20M4 14a8 8 0 0116 0"/><path d="M9 18a3 3 0 016 0"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 016.5 3H19v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M19 18v3H6.5"/>',
  activity: '<path d="M3 12h4l2.5-7 5 14L17 12h4"/>',
  droplet: '<path d="M12 3s6 6.4 6 10.5A6 6 0 016 13.5C6 9.4 12 3 12 3z"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  inbox: '<path d="M3 12l3-8h12l3 8v6a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M3 12h5l1.5 2.5h5L16 12h5"/>',
  sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z"/>',
  flag: '<path d="M5 21V4M5 4h11l-1.5 4L16 12H5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  heading: '<path d="M6 5v14M18 5v14M6 12h12"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h7M8 21v-6h8v6"/>',
  command: '<path d="M9 6a3 3 0 10-3 3h12a3 3 0 10-3-3v12a3 3 0 103-3H6a3 3 0 103 3z"/>',
};

export function icon(name, cls = '') {
  const body = ICONS[name] || ICONS.target;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"${cls ? ` class="${cls}"` : ''} aria-hidden="true">${body}</svg>`;
}

export const hasIcon = (name) => Boolean(ICONS[name]);

/* ---------------------------------- 转义 ---------------------------------- */

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function attr(value) {
  return esc(value).replace(/`/g, '&#96;');
}

/* ---------------------------------- 日期 ---------------------------------- */

const pad = (n) => String(n).padStart(2, '0');

export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayKey() {
  return dateKey(new Date());
}

export function parseKey(key) {
  if (!key) return null;
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDays(key, n) {
  const d = parseKey(key) || new Date();
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

/** 从 key 解析出的「本地日历日」序号，避免夏令时导致 ±1 天误差 */
function dayIndex(key) {
  const d = parseKey(key);
  if (!d) return 0;
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

export function diffDays(a, b) {
  if (!a || !b) return 0;
  return dayIndex(a) - dayIndex(b);
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekday(key) {
  const d = parseKey(key);
  return d ? WEEK[d.getDay()] : '';
}

export function fmtCN(key, withYear = false) {
  const d = parseKey(key);
  if (!d) return '';
  return withYear
    ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
    : `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtShort(key) {
  const d = parseKey(key);
  if (!d) return '';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function relativeDue(key) {
  if (!key) return { label: '无日期', cls: '' };
  const n = diffDays(key, todayKey());
  if (n < 0) return { label: `逾期 ${Math.abs(n)} 天`, cls: 'overdue' };
  if (n === 0) return { label: '今天', cls: 'soon' };
  if (n === 1) return { label: '明天', cls: 'soon' };
  if (n <= 7) return { label: `${n} 天后`, cls: '' };
  return { label: fmtCN(key), cls: '' };
}

export function startOfWeek(key, weekStart = 1) {
  const d = parseKey(key) || new Date();
  const day = d.getDay();
  const delta = (day - weekStart + 7) % 7;
  d.setDate(d.getDate() - delta);
  return dateKey(d);
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

export function relativeTime(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Date.now() - t;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 86400000 * 7) return `${Math.floor(diff / 86400000)} 天前`;
  const d = new Date(t);
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

export function weekNumber(key) {
  const d = parseKey(key);
  if (!d) return 0;
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4, 12);
  const diff = target - firstThursday;
  return 1 + Math.round(diff / 604800000);
}

/* ---------------------------------- 其他 ---------------------------------- */

export function debounce(fn, wait = 400) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    fn(...args);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function plural(n, unit) {
  return `${n}${unit}`;
}

export function greetingName(name) {
  return name ? `，${name}` : '';
}

/* -------------------------------- Markdown -------------------------------- */

function inline(text) {
  const codes = [];
  let out = text.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${code}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });

  out = out
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');

  out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
  return out;
}

export function markdown(src) {
  const text = String(src || '').replace(/\r\n?/g, '\n');
  if (!text.trim()) return '<p style="color:var(--faint)">开始写点什么…</p>';

  // 代码块先占位，避免内部的 HTML 被转义/解析
  const blocks = [];
  const withBlocks = text.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push(`<pre><code${lang ? ` data-lang="${lang}"` : ''}>${esc(code.replace(/\n$/, ''))}</code></pre>`);
    return `\u0000BLOCK${blocks.length - 1}\u0000`;
  });

  const lines = esc(withBlocks).split('\n');
  const html = [];
  let i = 0;

  const flushBlocks = (line) => {
    let out = line;
    out = out.replace(/\u0000BLOCK(\d+)\u0000/g, (_, n) => blocks[Number(n)]);
    return out;
  };

  while (i < lines.length) {
    let line = lines[i];

    // 代码块占位符
    if (/^\u0000BLOCK\d+\u0000$/.test(line.trim())) {
      html.push(flushBlocks(line.trim()));
      i++;
      continue;
    }

    // 引用（转义后 > 变成 &gt;）
    if (/^&gt;\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) buf.push(lines[i++].replace(/^&gt;\s?/, ''));
      html.push(`<blockquote>${buf.map((l) => `<p>${inline(l)}</p>`).join('')}</blockquote>`);
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    // 标题
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const hText = inline(heading[2]).replace(/\s+#+\s*$/, '');
      html.push(`<h${level}>${hText}</h${level}>`);
      i++;
      continue;
    }

    // 分割线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      html.push('<hr />');
      i++;
      continue;
    }

    // 引用
    if (/^&gt;\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) buf.push(lines[i++].replace(/^&gt;\s?/, ''));
      html.push(`<blockquote>${buf.map((l) => `<p>${inline(l)}</p>`).join('')}</blockquote>`);
      continue;
    }

    // 任务列表 / 无序列表 / 有序列表
    const isTask = (l) => /^\s*[-*]\s+\[[ xX]\]\s+/.test(l);
    const isUl = (l) => /^\s*[-*]\s+/.test(l);
    const isOl = (l) => /^\s*\d+[.)]\s+/.test(l);

    if (isTask(line) || isUl(line) || isOl(line)) {
      const ordered = !isTask(line) && !isUl(line) && isOl(line);
      const type = ordered ? 'ol' : 'ul';
      html.push(`<${type}>`);
      while (i < lines.length && (isTask(lines[i]) || isUl(lines[i]) || isOl(lines[i]))) {
        const raw = lines[i];
        if (isTask(raw)) {
          const m = raw.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/);
          const done = m[1].toLowerCase() === 'x';
          html.push(
            `<li class="task${done ? ' done' : ''}" style="list-style:none;margin-left:-1.2em"><span class="box">${done ? '✓' : ''}</span><span class="txt">${inline(m[2])}</span></li>`
          );
        } else {
          html.push(`<li>${inline(raw.replace(/^\s*(?:[-*]|\d+[.)])\s+/, ''))}</li>`);
        }
        i++;
      }
      html.push(`</${type}>`);
      continue;
    }

    // 段落
    const buf = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|>\s?|```|[-*]\s|\d+[.)]\s|-{3,}$)/.test(lines[i])
    ) {
      buf.push(lines[i++]);
    }
    html.push(`<p>${inline(buf.join(' '))}</p>`);
  }

  return html.join('\n').replace(/\u0000BLOCK(\d+)\u0000/g, (_, n) => blocks[Number(n)]);
}

export function plainPreview(body, len = 60) {
  const text = String(body || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~\-]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > len ? `${text.slice(0, len)}…` : text;
}

export function wordCount(text) {
  const t = String(text || '').trim();
  if (!t) return 0;
  const cjk = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
  const words = (t.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9_'-]+/g) || []).length;
  return cjk + words;
}