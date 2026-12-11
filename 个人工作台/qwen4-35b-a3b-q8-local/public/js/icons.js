/* 图标：内联 SVG（stroke=currentColor），避免任何外部资源 */
const P = {
  today:    '<path d="M8 2v3M16 2v3"/><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M9 15l2 2 4-4"/>',
  check:    '<path d="M4 12.5l5 5L20 6.5"/>',
  checks:   '<path d="M3 7l3 3 4-5M3 17l3 3 4-5"/><path d="M13 8h8M13 18h8"/>',
  list:     '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1.4"/><circle cx="3.5" cy="12" r="1.4"/><circle cx="3.5" cy="18" r="1.4"/>',
  book:     '<path d="M4 4.5A2.5 2.5 0 016.5 2H20v18H6.5A2.5 2.5 000 4 22H4z"/><path d="M4 17.5h16"/>',
  note:     '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>',
  trash:    '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/><path d="M10 11v6M14 11v6"/>',
  plus:     '<path d="M12 5v14M5 12h14"/>',
  search:   '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  flag:     '<path d="M5 21V4M5 4h11l-1.6 3.5L16 11H5"/>',
  tag:      '<path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0l-7-7A2 2 0 013 12.2V5a2 2 0 012-2h7.2a2 2 0 011.4.6l7 7a2 2 0 010 2.8z"/><circle cx="8" cy="8" r="1.3"/>',
  folder:   '<path d="M3 7a2 2 0 012-2h4l2 2.5h8a2 2 0 012 2V18a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  clock:    '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3.2 2"/>',
  x:        '<path d="M6 6l12 12M18 6L6 18"/>',
  trashSm:  '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  restore:  '<path d="M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8"/><path d="M3 3v5h5"/>',
  grip:     '<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
  pencil:   '<path d="M4 20h4L20 8l-4-4L4 16z"/>',
  pin:      '<path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/>',
  repeat:   '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 014-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 01-4 4H3"/>',
  arrowUp:  '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown:'<path d="M12 5v14M6 13l6 6 6-6"/>',
  sun:      '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:     '<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/>',
  inbox:    '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13l2.5 8v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5z"/>',
  bolt:     '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  download: '<path d="M12 3v12M7 11l5 5 5-5"/><path d="M4 20h16"/>',
  upload:   '<path d="M12 21V9M7 13l5-5 5 5"/><path d="M4 4h16"/>',
  chevL:    '<path d="M15 6l-6 6 6 6"/>',
  chevR:    '<path d="M9 6l6 6-6 6"/>',
  chevD:    '<path d="M6 9l6 6 6-6"/>',
  eye:      '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  code:     '<path d="M9 18l-6-6 6-6M15 6l6 6-6 6"/>',
  cmd:      '<path d="M9 3a3 3 0 100 6h6a3 3 0 100-6 3 3 0 00-3 3v12a3 3 0 11-3-3h12a3 3 0 11-3 3V6a3 3 0 00-3-3z"/>',
  target:   '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  dots:     '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  sparkle:  '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  coffee:   '<path d="M4 8h13v6a5 5 0 01-5 5H9a5 5 0 01-5-5z"/><path d="M17 9h1.5a2.5 2.5 0 010 5H17"/><path d="M7 3v2M11 3v2"/>',
};

/**
 * 返回真实的 SVG 元素（而不是字符串），以便直接作为 h() 的子节点使用，
 * 避免被当成文本转义。
 */
const tpl = typeof document !== 'undefined' ? document.createElement('template') : null;
const cache = new Map();

export function icon(name, cls = 'i') {
  const key = name + '|' + cls;
  const hit = cache.get(key);
  if (hit) return hit.cloneNode(true);
  const markup = `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.dots}</svg>`;
  if (!tpl) return markup;
  tpl.innerHTML = markup;
  const el = tpl.content.firstElementChild;
  cache.set(key, el);
  return el.cloneNode(true);
}

/** 需要字符串形式的场景（如写入 html: 属性） */
export function iconHTML(name, cls = 'i') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.dots}</svg>`;
}

export const ICON_NAMES = Object.keys(P);