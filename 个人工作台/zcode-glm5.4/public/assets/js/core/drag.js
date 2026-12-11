// 拖拽排序：Pointer Events 实现，鼠标、触控板、触屏通用，零依赖。
//
//   const destroy = sortable(listEl, {
//     itemSelector: '.todo-row',   // 可拖的条目，必须是容器的直接子元素
//     handleSelector: '.grip',     // 可选，只有按住它才能拖
//     group: 'todos',              // 可选，同名 group 的容器之间可以互相拖入
//     direction: 'vertical',       // 'vertical'（默认）| 'horizontal'
//     canDrag: (item) => boolean,  // 可选，返回 false 的条目拖不动
//     onDrop: ({ item, from, to, before }) => {},   // 松手且位置变了才回调
//   });
//
// 按下后先不动，位移超过 4px 才算拖动，所以条目里的按钮、复选框、链接照常可点。
// 拖动期间被拖元素脱离文档流、用 transform 跟着指针走，原位置留一个同尺寸的占位元素，
// 占位元素实时挪到"现在松手会落在的位置"，被拖元素在 DOM 里始终紧跟在它后面。
// 落下时先把现场恢复原样再回调 onDrop，数据和界面怎么变由调用方决定。
//
// 类名约定（外观写在 CSS 里，这里只加减类名）：
//   .is-dragging        被拖元素
//   .drag-placeholder   占位元素（div，内联宽高与被拖元素相同）
//   .is-drag-over       占位元素所在的容器，也就是现在松手会落进去的那个

import { isTyping, on } from './dom.js';

const THRESHOLD = 4; // 位移超过多少像素才算拖动
const EDGE = 40; // 指针离可滚动容器边缘这么近就自动滚动
const EDGE_SPEED = 10; // 自动滚动每帧（按 60fps 折算）最多滚多少像素
const FRAME_MS = 1000 / 60;
const FLIP_MS = 160;
const FLIP_EASE = 'cubic-bezier(.2,.75,.25,1)';
const SWALLOW_MS = 500; // 指针抬起后最多等这么久，等那个 click
const SWALLOW_HOLD_MS = 10000; // 指针迟迟不抬（Esc 取消后还按着）时的保底
const SCROLLABLE = /^(auto|scroll|overlay)$/;

// 拖动期间临时写到被拖元素上的内联样式，宽高在运行时补上。
// 用 fixed 而不是 relative：条目要真正脱离文档流，占位元素才能原样顶替它的位置；
// 跨列拖动时也不会被列表自己的 overflow 裁掉。
// transition 关掉是有意的：条目若带 transform / left / top 的过渡，被拖元素就会拖着一截尾巴追指针。
// 外边距按四个方向记，收场时才能原样恢复条目自己的内联 margin-top 之类的写法。
const DRAG_STYLE = {
  position: 'fixed',
  left: '0',
  top: '0',
  'margin-top': '0',
  'margin-right': '0',
  'margin-bottom': '0',
  'margin-left': '0',
  'box-sizing': 'border-box',
  transition: 'none',
  'z-index': '3',
  'pointer-events': 'none',
  'touch-action': 'none',
};

/**
 * 指针 (x, y) 该插在一组条目的哪个位置。
 * rects 是按 DOM 顺序排好的包围盒 [{ top, bottom, left, right }]，沿 direction 逐个比较指针与条目中点，
 * 返回 0..rects.length。恰好落在中点上算"已经过了这个条目"，即插在它后面。
 */
export function insertIndex(rects, x, y, direction = 'vertical') {
  let index = 0;
  for (const rect of rects) {
    const passed = direction === 'horizontal' ? x >= (rect.left + rect.right) / 2 : y >= (rect.top + rect.bottom) / 2;
    if (!passed) break;
    index += 1;
  }
  return index;
}

/**
 * 点 (x, y) 落在哪个容器里。candidates: [{ el, rect: { left, top, right, bottom } }]，
 * 返回命中的那一项（边界算命中，重叠时取第一个），没有则返回 null。
 */
export function hitContainer(candidates, x, y) {
  for (const candidate of candidates) {
    const { left, top, right, bottom } = candidate.rect;
    if (x >= left && x <= right && y >= top && y <= bottom) return candidate;
  }
  return null;
}

/** 位移是否已经超过开始拖动的阈值：起点到当前点的直线距离，严格大于才算 */
export function pastThreshold(x0, y0, x, y, threshold = THRESHOLD) {
  const dx = x - x0;
  const dy = y - y0;
  return dx * dx + dy * dy > threshold * threshold;
}

/**
 * 自动滚动一帧该滚多少像素（正数向右 / 向下）。
 * 指针落在 [start, end] 靠近边缘的 edge 像素以内时滚动，越靠近边缘越快，贴到边缘时达到 max；
 * 指针不在区间内，或者两个边缘带都没沾到时返回 0。
 */
export function edgeScrollStep(pos, start, end, edge = EDGE, max = EDGE_SPEED) {
  if (!(edge > 0) || !(max > 0)) return 0;
  if (!(pos >= start && pos <= end)) return 0;
  const up = (start + edge - pos) / edge; // 落在上（左）边缘带时大于 0
  const down = (pos - (end - edge)) / edge; // 落在下（右）边缘带时大于 0
  if (up <= 0 && down <= 0) return 0;
  return up > down ? -Math.ceil(up * max) : Math.ceil(down * max);
}

/** 记下一组元素此刻的位置，交给 flip() 和移动后的位置做对比 */
export function snapshot(els) {
  const before = new Map();
  for (const el of els) {
    const rect = el.getBoundingClientRect();
    before.set(el, { top: rect.top, left: rect.left });
  }
  return before;
}

/**
 * FLIP：before 是移动前用 snapshot() 记下的 Map<元素, { top, left }>，
 * 给位置变了的元素补一段"从原处滑到新处"的位移动画。
 */
export function flip(before, duration = FLIP_MS) {
  if (!before?.size || duration <= 0 || prefersReducedMotion()) return;
  for (const [el, first] of before) {
    if (!el.isConnected || typeof el.animate !== 'function') continue;
    const last = el.getBoundingClientRect();
    const dx = last.left - first.left;
    const dy = last.top - first.top;
    // 不到半像素的抖动不值得动
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    el.animate(
      [{ transform: `translate3d(${-dx}px, ${-dy}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
      { duration, easing: FLIP_EASE },
    );
  }
}

// 已登记的容器。同一时刻最多只有一个手势在进行，所以下面两个状态是模块级的。
const registry = new WeakMap(); // 容器 → 配置
const groups = new Map(); // group 名 → 该组的容器，保持登记顺序
let pending = null; // 按下了、还没超过阈值的指针
let drag = null; // 进行中的拖动

/**
 * 让容器里的条目可以拖动排序，返回卸载函数（移除全部监听）。
 * 同一个容器只支持登记一次，重复登记会先卸载旧的。
 * 松手时如果位置或容器变了，会在现场恢复之后调用 onDrop({ item, from, to, before })：
 * before 是它应该排到哪个条目之前，null 表示排到末尾。
 */
export function sortable(container, options = {}) {
  if (!container || typeof container.addEventListener !== 'function') throw new TypeError('sortable：需要传入容器元素');
  if (!options.itemSelector) throw new TypeError('sortable：需要传入 itemSelector');
  registry.get(container)?.destroy();

  const entry = {
    container,
    itemSelector: options.itemSelector,
    handleSelector: options.handleSelector || null,
    group: options.group || null,
    direction: options.direction === 'horizontal' ? 'horizontal' : 'vertical',
    canDrag: typeof options.canDrag === 'function' ? options.canDrag : null,
    onDrop: typeof options.onDrop === 'function' ? options.onDrop : null,
    offs: [],
  };
  // 容器上常驻的两个监听：按下时判断要不要起拖；拦掉条目里链接、图片的原生拖拽
  entry.offs.push(
    on(container, 'pointerdown', (event) => pointerDown(event, entry), true),
    on(
      container,
      'dragstart',
      (event) => {
        const item = itemOf(entry, event.target);
        if (item && isDraggable(entry, item)) event.preventDefault();
      },
      true,
    ),
  );
  if (entry.group !== null) {
    if (!groups.has(entry.group)) groups.set(entry.group, new Set());
    groups.get(entry.group).add(container);
  }
  registry.set(container, entry);

  entry.destroy = () => {
    // 已经卸载过，或者被后来的一次登记顶替了：旧句柄不能再动新的登记
    if (registry.get(container) !== entry) return;
    clearOffs(entry.offs);
    registry.delete(container);
    const members = groups.get(entry.group);
    members?.delete(container);
    if (members?.size === 0) groups.delete(entry.group);
    if (pending?.entry === entry) endPending();
    if (drag?.entry === entry) cancelDrag({ swallow: false });
  };
  return entry.destroy;
}

/* ---------- 按下：判断这次按下要不要拖 ---------- */

function pointerDown(event, entry) {
  // 只认主指针的主键：鼠标左键、触屏和触控笔的第一个触点
  if (event.button !== 0 || event.isPrimary === false) return;
  // 容器嵌套时交给最内层的 sortable
  for (let node = event.target; node && node !== entry.container; node = node.parentElement) {
    if (registry.has(node)) return;
  }
  const item = itemOf(entry, event.target);
  if (!item || !isDraggable(entry, item)) return;
  let handle = null;
  if (entry.handleSelector) {
    handle = event.target.closest(entry.handleSelector);
    if (!handle || !item.contains(handle)) return;
  }
  // 输入框、可编辑区域里按下是为了选字和聚焦，不拿来拖
  if (isTyping(event.target)) return;
  // 上一次手势的结尾事件被系统截走了（右键菜单、切换窗口等）：先清场，别卡在半路
  endPending();
  if (drag) cancelDrag({ swallow: false });

  const win = entry.container.ownerDocument.defaultView;
  pending = { entry, item, handle, pointerId: event.pointerId, x: event.clientX, y: event.clientY, offs: [] };
  pending.offs.push(
    on(win, 'pointermove', pendingMove, true),
    on(win, 'pointerup', endPending, true),
    on(win, 'pointercancel', endPending, true),
    // blur 不用捕获：否则页面里任何元素失焦都会先经过 window 的捕获阶段
    on(win, 'blur', endPending),
  );
}

function endPending(event) {
  if (pending && event?.pointerId != null && event.pointerId !== pending.pointerId) return;
  const state = pending;
  pending = null;
  if (state) clearOffs(state.offs);
}

function pendingMove(event) {
  const state = pending;
  if (!state || event.pointerId !== state.pointerId) return;
  // 抬起事件没送到时鼠标还会继续动，但已经没有按键按着了，不可能是拖动
  if (event.pointerType !== 'touch' && event.buttons === 0) return endPending();
  if (pastThreshold(state.x, state.y, event.clientX, event.clientY)) startDrag(event);
}

/* ---------- 拖动 ---------- */

function startDrag(event) {
  const seed = pending;
  const { entry, item, pointerId, handle } = seed;
  endPending();

  const { container } = entry;
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const rect = item.getBoundingClientRect();
  const placeholder = doc.createElement('div');
  placeholder.className = 'drag-placeholder';
  placeholder.setAttribute('aria-hidden', 'true');
  // 和被拖元素一样大才能原样顶替它的位置；flex: none 防止在弹性列里被压扁
  placeholder.style.cssText = `width:${rect.width}px;height:${rect.height}px;flex:none`;

  const style = { ...DRAG_STYLE, width: `${rect.width}px`, height: `${rect.height}px` };
  const state = {
    win,
    entry,
    item,
    pointerId,
    placeholder,
    from: container,
    ref: item.nextSibling, // 收场时把被拖元素放回它前面
    originalBefore: nextItem(entry, item), // 原来排在哪个条目之前
    targets: targetsOf(entry),
    scrollers: new Map(),
    grabX: seed.x - rect.left, // 按下时指针在条目的哪个位置，拖动全程保持不变
    grabY: seed.y - rect.top,
    baseX: 0,
    baseY: 0,
    shiftX: 0,
    shiftY: 0,
    x: event.clientX, // 起拖时指针已经离开按下点几像素了，直接从当前位置开始跟
    y: event.clientY,
    time: 0,
    raf: 0,
    over: null,
    offs: [],
    restore: [
      saveStyle(item, [...Object.keys(style), 'transform']),
      handle && handle !== item ? saveStyle(handle, ['touch-action']) : null,
      // -webkit- 前缀留给还不认无前缀 user-select 的 Safari
      saveStyle(doc.body, ['user-select', '-webkit-user-select']),
    ],
  };
  drag = state;
  for (const target of state.targets) state.scrollers.set(target.container, scrollChain(target.container, doc, win));

  // 拖动期间不让选字；按住文字起拖时已经选上的一点先清掉
  doc.body.style.setProperty('user-select', 'none');
  doc.body.style.setProperty('-webkit-user-select', 'none');
  const selection = win.getSelection?.();
  if (selection?.rangeCount && (container.contains(selection.anchorNode) || container.contains(selection.focusNode))) {
    selection.removeAllRanges();
  }

  // 占位元素顶到原位置，被拖元素脱离文档流
  container.insertBefore(placeholder, item);
  for (const [prop, value] of Object.entries(style)) item.style.setProperty(prop, value);
  if (handle && handle !== item) handle.style.touchAction = 'none';
  item.classList.add('is-dragging');
  measureBase(state);
  moveGhost(state);
  setOver(state, container);

  // 指针捕获：拖出窗口再松手也能收到 pointerup
  if (typeof container.setPointerCapture === 'function') {
    try {
      container.setPointerCapture(pointerId);
    } catch {
      return cancelDrag({ swallow: false }); // 指针已经不在了
    }
  }

  state.offs.push(
    on(win, 'pointermove', dragMove, true),
    on(win, 'pointerup', (e) => e.pointerId === state.pointerId && dropDrag(e), true),
    on(win, 'pointercancel', (e) => e.pointerId === state.pointerId && cancelDrag({ released: true }), true),
    on(win, 'keydown', onDragKeydown, true),
    on(win, 'contextmenu', (e) => e.preventDefault(), true),
    on(win, 'scroll', () => schedule(state), true),
    on(win, 'blur', () => cancelDrag()),
  );
  schedule(state);
}

function onDragKeydown(event) {
  if (event.key !== 'Escape') return;
  // 拖动是当前最上层的操作，Esc 归它，不再往下传给快捷键和浮层
  event.preventDefault();
  event.stopPropagation();
  cancelDrag();
}

function dragMove(event) {
  const state = drag;
  if (!state || event.pointerId !== state.pointerId) return;
  // 抬起事件被系统截走了：已经没有按键按着，按松手处理，免得条目一直粘在指针上
  if (event.pointerType !== 'touch' && event.buttons === 0) return dropDrag(event);
  state.x = event.clientX;
  state.y = event.clientY;
  schedule(state);
}

function schedule(state) {
  if (!state.raf) state.raf = state.win.requestAnimationFrame((time) => frame(state, time));
}

function frame(state, time) {
  state.raf = 0;
  if (drag !== state) return;
  // 拖到一半界面被重渲染、被拖元素已经不在文档里：只能取消
  if (!state.item.isConnected || !state.placeholder.isConnected) return cancelDrag();
  // 高刷新率屏幕每帧更短，按时间折算，滚动速度才一致
  const scale = state.time ? Math.min((time - state.time) / FRAME_MS, 2) : 1;
  state.time = time;
  const hit = retarget(state);
  const scrolled = hit && autoScroll(state, hit, scale);
  moveGhost(state);
  if (scrolled) schedule(state);
}

/** 让被拖元素跟着指针走。取整到整像素：合成层停在半像素上文字会发虚 */
function moveGhost(state) {
  state.shiftX = Math.round(state.x - state.grabX - state.baseX);
  state.shiftY = Math.round(state.y - state.grabY - state.baseY);
  state.item.style.transform = `translate3d(${state.shiftX}px, ${state.shiftY}px, 0)`;
}

/** 量一下 fixed 的参照原点：通常是视口左上角，但祖先带 transform 时会变成那个祖先 */
function measureBase(state) {
  const rect = state.item.getBoundingClientRect();
  state.baseX = rect.left - state.shiftX;
  state.baseY = rect.top - state.shiftY;
}

/** 按指针当前位置挪占位元素。指针不在任何容器上（比如两列之间的缝隙）时保留上一个有效位置 */
function retarget(state, animate = true) {
  const hit = hitContainer(
    state.targets.map((target) => ({ el: target.container, rect: target.container.getBoundingClientRect() })),
    state.x,
    state.y,
  );
  if (!hit) return null;
  placePlaceholder(state, state.targets.find((target) => target.container === hit.el), animate);
  return hit.el;
}

function placePlaceholder(state, target, animate) {
  const { container } = target;
  const { placeholder, item } = state;
  const items = itemsOf(target, state);
  const index = insertIndex(items.map((el) => el.getBoundingClientRect()), state.x, state.y, target.direction);
  // anchor：占位元素要插到它前面。命中某个条目时就是那个条目；排到末尾时是最后一个条目之后的第一个
  // "其它"元素（表尾、空状态之类，没有就是 null）。占位元素和被拖元素不算数，要跳过。
  const children = [...container.children];
  let at = items.length ? children.indexOf(items[items.length - 1]) + 1 : 0;
  while (children[at] === placeholder || children[at] === item) at += 1;
  const anchor = items[index] ?? children[at] ?? null;
  setOver(state, container);
  // 已经在位就不用动（被拖元素夹在中间也算在位）
  const next = placeholder.nextElementSibling;
  if (placeholder.parentElement === container && (next === anchor || (next === item && item.nextElementSibling === anchor))) {
    return;
  }

  // 同一组的条目都记一下：占位元素换了容器时，两边的条目都会挪
  const before = animate ? snapshot(state.targets.flatMap((other) => itemsOf(other, state))) : null;
  const parent = item.parentElement;
  container.insertBefore(placeholder, anchor);
  // 被拖元素是 fixed 的，不占位置，让它一直跟在占位元素后面：这样其余条目之间
  // ".list-row + .list-row" 之类的相邻样式在拖动期间照样成立
  container.insertBefore(item, placeholder.nextSibling);
  flip(before);
  // 换了容器，fixed 的参照原点可能跟着变（比如新一列带 transform）
  if (item.parentElement !== parent) {
    measureBase(state);
    moveGhost(state);
  }
}

/** 自动滚动：指针贴近某个滚动祖先的边缘就滚一点。由内向外找，第一个当真滚得动的算数 */
function autoScroll(state, container, scale) {
  for (const info of state.scrollers.get(container) ?? []) {
    const { el } = info;
    // 根滚动元素的包围盒有整篇文档那么大，它的边缘带要按视口算
    const rect = info.viewport
      ? { left: 0, top: 0, right: state.win.innerWidth, bottom: state.win.innerHeight }
      : el.getBoundingClientRect();
    let x = 0;
    let y = 0;
    if (info.x && el.scrollWidth > el.clientWidth) x = edgeScrollStep(state.x, rect.left, rect.right) * scale;
    if (info.y && el.scrollHeight > el.clientHeight) y = edgeScrollStep(state.y, rect.top, rect.bottom) * scale;
    if (!x && !y) continue;
    const before = `${el.scrollLeft}:${el.scrollTop}`;
    try {
      // 明确要瞬时滚动：容器若设了 scroll-behavior: smooth，逐帧叠加平滑滚动会打架
      el.scrollBy({ left: x, top: y, behavior: 'instant' });
    } catch {
      el.scrollLeft += x;
      el.scrollTop += y;
    }
    return `${el.scrollLeft}:${el.scrollTop}` !== before;
  }
  return false;
}

/* ---------- 收场 ---------- */

/** 松手落下：按最终位置算出 to / before，恢复现场，位置确实变了才回调 onDrop */
function dropDrag(event) {
  const state = drag;
  if (!state) return;
  if (event) {
    state.x = event.clientX;
    state.y = event.clientY;
  }
  if (!state.placeholder.isConnected) return cancelDrag({ released: Boolean(event) });
  // 最后按松手的位置再算一次，刚好停在条目中点附近时才准
  retarget(state, false);
  const to = state.placeholder.parentElement ?? state.from;
  const target = state.targets.find((other) => other.container === to) ?? state.entry;
  const before = nextItem(target, state.placeholder, state.item);
  closeDrag(state);
  swallowNextClick(state.win, state.pointerId, true);
  if (to !== state.from || before !== state.originalBefore) {
    state.entry.onDrop?.({ item: state.item, from: state.from, to, before });
  }
}

/** 取消：恢复现场，不回调 onDrop。released 表示指针是否已经抬起，决定 click 要不要等 */
function cancelDrag({ swallow = true, released = false } = {}) {
  const state = drag;
  if (!state) return;
  closeDrag(state);
  if (swallow) swallowNextClick(state.win, state.pointerId, released);
}

function closeDrag(state) {
  drag = null;
  clearOffs(state.offs);
  state.win.cancelAnimationFrame(state.raf);
  restore(state);
}

function restore(state) {
  const { item, placeholder, from } = state;
  state.over?.classList.remove('is-drag-over');
  placeholder.remove();
  for (const undo of state.restore) undo?.();
  item.classList.remove('is-dragging');
  // 放回原来的 DOM 位置；原来的后邻居已经不在了就排到末尾
  const ref = state.ref && state.ref.parentNode === from ? state.ref : null;
  if (from.isConnected && (item.parentNode !== from || item.nextSibling !== ref)) from.insertBefore(item, ref);
  try {
    if (from.hasPointerCapture(state.pointerId)) from.releasePointerCapture(state.pointerId);
  } catch {
    // 指针已经不在了
  }
}

/**
 * 吞掉拖动之后的那一次 click。拖动是从按下开始的，松手时浏览器照样会补一个 click，
 * 不拦就会误触"打开条目"。在 window 的捕获阶段拦，内层的处理器都收不到。
 * click 紧跟在 pointerup 之后；Esc 取消后还按着不放时，要等指针抬起才会来，
 * 所以 released 为 false 时先等这次抬起再起超时。新的按下说明上一次的 click 不会再来了。
 */
function swallowNextClick(win, pointerId, released) {
  let timer = 0;
  const offs = [
    on(
      win,
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        done();
      },
      true,
    ),
    on(win, 'pointerdown', done, true),
  ];
  function done() {
    win.clearTimeout(timer);
    clearOffs(offs);
  }
  function arm() {
    win.clearTimeout(timer);
    timer = win.setTimeout(done, SWALLOW_MS);
  }
  if (released) return arm();
  offs.push(
    on(win, 'pointerup', (event) => event.pointerId === pointerId && arm(), true),
    on(win, 'pointercancel', (event) => event.pointerId === pointerId && done(), true),
  );
  timer = win.setTimeout(done, SWALLOW_HOLD_MS);
}

/* ---------- 小工具 ---------- */

/** 事件目标所在的条目：必须是容器的直接子元素，否则返回 null */
function itemOf(entry, target) {
  if (!(target instanceof Element)) return null;
  const item = target.closest(entry.itemSelector);
  return item && item.parentElement === entry.container ? item : null;
}

function isDraggable(entry, item) {
  return !entry.canDrag || entry.canDrag(item) !== false;
}

/** 容器里参与排序的条目（直接子元素），不含被拖元素和占位元素 */
function itemsOf(target, state = null) {
  const items = [];
  for (const el of target.container.children) {
    if (el !== state?.item && el !== state?.placeholder && el.matches(target.itemSelector)) items.push(el);
  }
  return items;
}

/** node 之后最近的条目，没有则返回 null；skip 用来跳过被拖元素 */
function nextItem(target, node, skip = null) {
  for (let el = node.nextElementSibling; el; el = el.nextElementSibling) {
    if (el !== skip && el.matches(target.itemSelector)) return el;
  }
  return null;
}

/** 这次拖动可能落进去的容器：同 group 的全部，没分组就只有自己 */
function targetsOf(entry) {
  const set = groups.get(entry.group);
  if (!set) return [entry];
  // 视图卸载时忘了 destroy 的容器已经不在文档里，顺手从组里清掉，免得越积越多
  for (const container of set) if (!container.isConnected) set.delete(container);
  return [...set].map((container) => registry.get(container)).filter(Boolean);
}

/**
 * 容器往上的滚动祖先，由内到外：哪几个方向允许滚动，以及是不是整页滚动。
 * 内层设了 overflow: auto 但内容没溢出时滚不动，这时要轮到外层。
 */
function scrollChain(container, doc, win) {
  const chain = [];
  for (let el = container.parentElement; el; el = el.parentElement) {
    const style = win.getComputedStyle(el);
    const x = SCROLLABLE.test(style.overflowX);
    const y = SCROLLABLE.test(style.overflowY);
    if (x || y) chain.push({ el, x, y });
  }
  if (doc.scrollingElement) chain.push({ el: doc.scrollingElement, x: true, y: true, viewport: true });
  return chain;
}

function setOver(state, container) {
  if (state.over === container) return;
  state.over?.classList.remove('is-drag-over');
  container.classList.add('is-drag-over');
  state.over = container;
}

/** 记下 el 的一批内联样式，返回恢复函数：没动过的属性恢复后回到写入前的值 */
function saveStyle(el, props) {
  const saved = props.map((prop) => [prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
  return () => {
    for (const [prop, value, priority] of saved) {
      if (value) el.style.setProperty(prop, value, priority);
      else el.style.removeProperty(prop);
    }
  };
}

function clearOffs(offs) {
  for (const off of offs.splice(0)) off();
}

function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
