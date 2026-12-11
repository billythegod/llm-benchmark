// 浮层栈。抽屉、对话框、气泡菜单、命令面板、专注全屏都登记在这里，
// 由它统一决定：Esc 交给谁、"点外面"关掉谁。后打开的在上层。
//
//   const entry = pushOverlay({ el, onEscape: () => close(), onClose: cleanup });
//   ...
//   removeOverlay(entry);
//
// outside: true（有 el 时的默认值）表示在 el 以外按下鼠标就关闭；
// 也可以给 onOutside(event)，返回 false 表示这次点击不关。

const stack = [];
let lastDismiss = null;
let attached = false;

function onKeydown(event) {
  if (event.key !== 'Escape' || event.isComposing) return;
  const top = stack[stack.length - 1];
  if (!top || !top.onEscape) return;
  event.preventDefault();
  top.onEscape(event);
}

function onPointerDown(event) {
  const top = stack[stack.length - 1];
  if (!top || !top.el || top.outside === false) return;
  if (top.el.contains(event.target)) return;
  if (typeof top.onOutside === 'function' && top.onOutside(event) === false) return;
  lastDismiss = { entry: top, time: performance.now(), target: event.target };
  removeOverlay(top);
}

export function initOverlay() {
  if (attached) return;
  attached = true;
  document.addEventListener('keydown', onKeydown);
  // 用捕获阶段：即使内层元素拦截了事件，也能知道用户点到了外面
  document.addEventListener('pointerdown', onPointerDown, true);
}

/** 登记一个浮层，返回它的句柄 */
export function pushOverlay({ el = null, onEscape = null, onClose = null, outside, onOutside = null } = {}) {
  const entry = { el, onEscape, onClose, outside: outside ?? Boolean(el), onOutside, closed: false };
  stack.push(entry);
  return entry;
}

export function removeOverlay(entry) {
  if (!entry || entry.closed) return;
  entry.closed = true;
  const index = stack.indexOf(entry);
  if (index >= 0) stack.splice(index, 1);
  entry.onClose?.();
}

export function isTop(entry) {
  return stack[stack.length - 1] === entry;
}

export function overlayDepth() {
  return stack.length;
}

/**
 * 这个浮层是不是刚刚因为"点击 anchor"而被关掉的。
 * 用于处理经典的"点按钮关菜单，同一个点击又把菜单打开"的问题：
 *   if (popover?.isOpen) popover.close();
 *   else if (!dismissedByOutsideClick(popover.entry, anchor)) open();
 */
export function dismissedByOutsideClick(entry, anchor, withinMs = 400) {
  if (!lastDismiss || !anchor) return false;
  return lastDismiss.entry === entry && performance.now() - lastDismiss.time < withinMs && anchor.contains(lastDismiss.target);
}
