// 气泡浮层：锚定在某个元素旁边的菜单 / 面板，层级在对话框之上。
// 关闭时机统一交给 core/overlay.js：点外面、按 Esc；这里另外处理窗口滚动和尺寸变化。
//
//   openPopover({ anchor, content, placement }) → { el, close, isOpen, justClosedOutside(anchor) }
//   menu({ anchor, items })                        → 同上，常用菜单的快捷方式
//
// 用同一个按钮切换菜单开合时这样写，避免"点按钮关掉 → 同一次点击又打开"：
//   anchor.addEventListener('click', () => {
//     if (pop?.isOpen) pop.close();
//     else if (!pop?.justClosedOutside(anchor)) pop = menu({ anchor, items });
//   });
import { h, on } from './dom.js';
import { icon } from './icons.js';
import { pushOverlay, removeOverlay } from './overlay.js';
import { cx } from './util.js';

const GAP = 6;
const MARGIN = 8;
const DISMISS_MEMORY_MS = 350;
const PLACEMENTS = new Set([
  'bottom-start', 'bottom-end', 'bottom', 'top-start', 'top-end', 'top',
  'right-start', 'right-end', 'left-start', 'left-end',
]);

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

// 本模块打开着的浮层，以及最近一次"因为点在 anchor 上而被关掉"的那个
const live = new Set();
let lastDismiss = null;

export function openPopover({
  anchor,
  content,
  placement = 'bottom-start',
  className = '',
  onClose = null,
  outside,
  maxHeight = 360,
  minWidth = 0,
  focus = false,
} = {}) {
  if (!anchor) throw new TypeError('openPopover 需要提供 anchor');
  const place = PLACEMENTS.has(placement) ? placement : 'bottom-start';

  const body = h('div', { class: 'popover-body' });
  const el = h('div', { class: cx('popover', className) }, body);
  let closed = false;

  const handle = {
    el,
    body,
    close,
    get isOpen() {
      return !closed;
    },
    justClosedOutside(target) {
      return Boolean(
        lastDismiss?.handle === handle
        && performance.now() - lastDismiss.time < DISMISS_MEMORY_MS
        && Boolean(target?.contains?.(lastDismiss.target)),
      );
    },
  };

  function position() {
    const rect = anchor.getBoundingClientRect();
    if (!rect.width && !rect.height) return close();
    // 先还原尺寸，量出自然大小再决定放哪
    el.style.maxHeight = `${maxHeight}px`;
    el.style.minWidth = `${Math.max(minWidth, rect.width)}px`;
    const box = el.getBoundingClientRect();
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    let [side, align] = place.split('-');
    const centered = !align && (side === 'bottom' || side === 'top');

    const fitsBelow = rect.bottom + GAP + box.height <= viewH - MARGIN;
    const fitsAbove = rect.top - GAP - box.height >= MARGIN;
    const fitsRight = rect.right + GAP + box.width <= viewW - MARGIN;
    const fitsLeft = rect.left - GAP - box.width >= MARGIN;

    let top;
    let left;
    if (side === 'bottom' || side === 'top') {
      if (side === 'bottom' && !fitsBelow && fitsAbove) side = 'top';
      else if (side === 'top' && !fitsAbove && fitsBelow) side = 'bottom';
      const wanted = centered ? rect.left + rect.width / 2 - box.width / 2 : align === 'end' ? rect.right - box.width : rect.left;
      left = clamp(wanted, MARGIN, viewW - MARGIN - box.width);
      top = side === 'bottom' ? rect.bottom + GAP : rect.top - GAP - box.height;
    } else {
      if (side === 'right' && !fitsRight && fitsLeft) side = 'left';
      else if (side === 'left' && !fitsLeft && fitsRight) side = 'right';
      top = clamp(align === 'end' ? rect.bottom - box.height : rect.top, MARGIN, viewH - MARGIN - box.height);
      left = side === 'right' ? rect.right + GAP : rect.left - GAP - box.width;
    }
    // 竖直方向实在放不下：夹进视口，并按剩余空间压缩高度（内容在内部滚动）
    const room = viewH - MARGIN - top;
    if (box.height > room) {
      el.style.maxHeight = `${Math.max(140, room)}px`;
      top = viewH - MARGIN - Math.min(box.height, Math.max(140, room));
      top = Math.max(MARGIN, top);
    }
    el.dataset.side = side;
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function close() {
    if (closed) return;
    closed = true;
    for (const off of offs) off();
    live.delete(handle);
    removeOverlay(entry);
    onClose?.();
    el.classList.add('is-leaving');
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 260);
  }

  const offs = [
    on(window, 'resize', () => close()),
    // 在浮层里面滚动不算；页面滚动了就关掉，免得位置对不上
    on(window, 'scroll', (event) => {
      if (event.target instanceof Node && el.contains(event.target)) return;
      close();
    }, true),
  ];

  const entry = pushOverlay({
    el,
    outside: outside ?? true,
    onEscape: () => close(),
    onOutside: (event) => {
      lastDismiss = { handle, time: performance.now(), target: event.target };
    },
  });

  (document.getElementById('popover-root') ?? document.body).appendChild(el);
  const node = typeof content === 'function' ? content(handle) : content;
  if (node) body.append(node);
  position();
  live.add(handle);
  if (focus) {
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
  }
  return handle;
}

/**
 * 常用菜单。items:
 *   { label, icon, kbd, checked, danger, disabled, onClick }  普通项
 *   { type: 'separator' } | { type: 'label', label } | { type: 'custom', el }
 * 点中可用项后自动关闭（onClick 返回 false 时保持打开）；↑↓ 移动焦点，Esc 关闭。
 */
export function menu({ anchor, items = [], placement = 'bottom-start', onSelect = null, onClose = null, className = '', minWidth = 200 } = {}) {
  const list = h('div', { class: 'menu', role: 'menu' });
  for (const item of items) {
    if (!item) continue;
    if (item.type === 'separator') {
      list.append(h('div', { class: 'menu-sep', role: 'separator' }));
      continue;
    }
    if (item.type === 'label') {
      list.append(h('div', { class: 'menu-label' }, item.label));
      continue;
    }
    if (item.type === 'custom') {
      if (item.el) list.append(item.el);
      continue;
    }
    const lead = item.checked ? icon('check', { size: 15 })
      : typeof item.icon === 'string' ? icon(item.icon, { size: 15 })
        : item.icon ?? null;
    list.append(
      h(
        'button',
        {
          type: 'button',
          class: cx('menu-item', item.className, item.danger && 'is-danger', item.disabled && 'is-disabled'),
          role: 'menuitem',
          disabled: Boolean(item.disabled),
          'aria-checked': item.checked ? 'true' : null,
          style: item.style ?? null,
          onClick: (event) => {
            event.stopPropagation();
            const keep = item.onClick?.(item);
            onSelect?.(item);
            if (keep !== false) popover.close();
          },
        },
        h('span', { class: 'menu-item-icon' }, lead),
        h('span', { class: 'menu-item-label' }, item.label),
        item.kbd ? h('span', { class: 'menu-item-kbd' }, item.kbd) : null,
      ),
    );
  }

  const focusable = () => [...list.querySelectorAll('.menu-item:not(.is-disabled)')];
  list.addEventListener('keydown', (event) => {
    const nodes = focusable();
    const index = nodes.indexOf(document.activeElement);
    if (!nodes.length || index < 0) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    nodes[(index + step + nodes.length) % nodes.length].focus({ preventScroll: true });
  });
  // 鼠标悬停时把焦点跟着挪过去，松手点的一定是看到的那一项
  list.addEventListener('mouseover', (event) => {
    const item = event.target instanceof Element ? event.target.closest('.menu-item:not(.is-disabled)') : null;
    if (item && document.activeElement !== item) item.focus({ preventScroll: true });
  });

  const popover = openPopover({ anchor, placement, className: cx('popover-menu', className), content: list, onClose, minWidth });
  focusable()[0]?.focus({ preventScroll: true });
  return popover;
}

export function closeAllPopovers() {
  for (const handle of [...live]) handle.close();
}
