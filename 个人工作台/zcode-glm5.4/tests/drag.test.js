import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { edgeScrollStep, flip, hitContainer, insertIndex, pastThreshold, snapshot, sortable } from '../public/assets/js/core/drag.js';

/* ============================================================
   一、纯函数
   ============================================================ */

// 一组条目的包围盒：每行高 40、间距 8，从 0 开始排；horizontal 时改成横排
function stack(count, horizontal = false) {
  return Array.from({ length: count }, (_, i) => {
    const start = i * 48;
    return horizontal
      ? { top: 0, bottom: 30, left: start, right: start + 40 }
      : { top: start, bottom: start + 40, left: 0, right: 300 };
  });
}

describe('insertIndex', () => {
  test('空数组返回 0', () => {
    assert.equal(insertIndex([], 10, 10), 0);
    assert.equal(insertIndex([], 10, 10, 'horizontal'), 0);
    assert.equal(insertIndex([], -999, 9999), 0);
  });

  test('竖排：在最前 / 中间 / 最后', () => {
    const rects = stack(3); // [0,40] [48,88] [96,136]
    assert.equal(insertIndex(rects, 0, -50), 0);
    assert.equal(insertIndex(rects, 0, 19), 0);
    assert.equal(insertIndex(rects, 0, 21), 1);
    assert.equal(insertIndex(rects, 0, 44), 1); // 落在两条之间的缝隙里
    assert.equal(insertIndex(rects, 0, 70), 2);
    assert.equal(insertIndex(rects, 0, 200), 3);
  });

  test('恰好落在中点上：算已经过了这个条目', () => {
    const rects = stack(3);
    assert.equal(insertIndex(rects, 0, 19.999), 0);
    assert.equal(insertIndex(rects, 0, 20), 1);
    assert.equal(insertIndex(rects, 0, 68), 2);
    assert.equal(insertIndex(rects, 0, 116), 3);
  });

  test('竖排只看 y，横排只看 x', () => {
    const vertical = stack(3);
    assert.equal(insertIndex(vertical, -5000, 70, 'vertical'), 2);
    assert.equal(insertIndex(vertical, 5000, 70, 'vertical'), 2);
    const horizontal = stack(3, true); // [0,40] [48,88] [96,136]
    assert.equal(insertIndex(horizontal, -1, 9999, 'horizontal'), 0);
    assert.equal(insertIndex(horizontal, 19, -9999, 'horizontal'), 0);
    assert.equal(insertIndex(horizontal, 20, 15, 'horizontal'), 1); // 中点上
    assert.equal(insertIndex(horizontal, 60, 0, 'horizontal'), 1); // 两条之间的缝隙
    assert.equal(insertIndex(horizontal, 70, 0, 'horizontal'), 2);
    assert.equal(insertIndex(horizontal, 500, 0, 'horizontal'), 3);
  });

  test('direction 省略时按竖排', () => {
    const rects = stack(3);
    assert.equal(insertIndex(rects, 500, 70), insertIndex(rects, -500, 70, 'vertical'));
  });
});

describe('hitContainer', () => {
  const a = { el: 'a', rect: { left: 0, top: 0, right: 100, bottom: 100 } };
  const b = { el: 'b', rect: { left: 120, top: 0, right: 220, bottom: 100 } };
  const big = { el: 'big', rect: { left: -1000, top: -1000, right: 1000, bottom: 1000 } };

  test('命中时返回那一项本身', () => {
    assert.equal(hitContainer([a, b], 50, 50), a);
    assert.equal(hitContainer([a, b], 150, 50), b);
  });

  test('上下左右差一点、或者落在两列之间的缝隙里，都是 null', () => {
    assert.equal(hitContainer([a, b], -1, 50), null);
    assert.equal(hitContainer([a, b], 50, -1), null);
    assert.equal(hitContainer([a, b], 50, 101), null);
    assert.equal(hitContainer([a, b], 110, 50), null);
  });

  test('贴着边界算命中：四条边、四个角', () => {
    const points = [
      [0, 0],
      [100, 0],
      [0, 100],
      [100, 100],
      [0, 50],
      [100, 50],
      [50, 0],
      [50, 100],
    ];
    for (const [x, y] of points) assert.equal(hitContainer([a, b], x, y), a, `(${x}, ${y})`);
  });

  test('多个容器重叠时取第一个命中的', () => {
    assert.equal(hitContainer([big, a, b], 50, 50), big);
    assert.equal(hitContainer([a, b, big], 50, 50), a);
    assert.equal(hitContainer([a, b, big], 500, 500), big);
  });

  test('没有候选时返回 null；NaN 坐标不会误命中', () => {
    assert.equal(hitContainer([], 0, 0), null);
    assert.equal(hitContainer([big], NaN, 50), null);
    assert.equal(hitContainer([big], 50, undefined), null);
  });
});

describe('pastThreshold', () => {
  test('不动、或者正好 4px，都还没到开始拖动的门槛', () => {
    assert.equal(pastThreshold(10, 10, 10, 10), false);
    assert.equal(pastThreshold(10, 10, 14, 10), false);
    assert.equal(pastThreshold(10, 10, 6, 10), false);
    assert.equal(pastThreshold(10, 10, 10, 14), false);
  });

  test('超过 4px 才算，按直线距离', () => {
    assert.equal(pastThreshold(10, 10, 14.01, 10), true);
    assert.equal(pastThreshold(10, 10, 10, 5.99), true);
    assert.equal(pastThreshold(10, 10, 13, 13), true); // 斜向 3+3，直线约 4.24
    assert.equal(pastThreshold(10, 10, 12.8, 12.8), false); // 直线约 3.96
  });

  test('阈值可以改', () => {
    assert.equal(pastThreshold(0, 0, 10, 0, 10), false);
    assert.equal(pastThreshold(0, 0, 11, 0, 10), true);
  });
});

describe('edgeScrollStep', () => {
  test('指针在中间、或者刚好在边缘带上，不滚', () => {
    assert.equal(edgeScrollStep(200, 0, 400), 0);
    assert.equal(edgeScrollStep(40, 0, 400), 0);
    assert.equal(edgeScrollStep(360, 0, 400), 0);
  });

  test('贴着上边缘滚得最快，往里越慢（线性），方向为负', () => {
    assert.equal(edgeScrollStep(0, 0, 400), -10);
    assert.equal(edgeScrollStep(10, 0, 400), -8);
    assert.equal(edgeScrollStep(20, 0, 400), -5);
    assert.equal(edgeScrollStep(30, 0, 400), -3);
    assert.equal(edgeScrollStep(39, 0, 400), -1); // 刚进边缘带至少滚 1px
  });

  test('下边缘对称，方向为正', () => {
    assert.equal(edgeScrollStep(400, 0, 400), 10);
    assert.equal(edgeScrollStep(390, 0, 400), 8);
    assert.equal(edgeScrollStep(380, 0, 400), 5);
    assert.equal(edgeScrollStep(361, 0, 400), 1);
  });

  test('指针已经不在容器里时不滚', () => {
    assert.equal(edgeScrollStep(-1, 0, 400), 0);
    assert.equal(edgeScrollStep(401, 0, 400), 0);
  });

  test('容器比两个边缘带加起来还矮时，离哪边近往哪边滚', () => {
    assert.equal(edgeScrollStep(10, 0, 60), -8);
    assert.equal(edgeScrollStep(50, 0, 60), 8);
  });

  test('edge / max 可以调，不是正数时不滚', () => {
    assert.equal(edgeScrollStep(395, 0, 400, 10, 4), 2); // 进了边缘带一半：4 × 0.5
    assert.equal(edgeScrollStep(395, 0, 400, 5), 0); // 离边缘 5px，没进 5px 宽的边缘带
    assert.equal(edgeScrollStep(395, 0, 400, 0), 0);
    assert.equal(edgeScrollStep(395, 0, 400, 40, -1), 0);
  });
});

describe('snapshot / flip', () => {
  // 只带 getBoundingClientRect 和 animate 的假元素，calls 记下播过的动画
  function fakeEl(top = 0, left = 0) {
    const el = { calls: [], isConnected: true, getBoundingClientRect: () => ({ top, left }) };
    el.animate = (keyframes, options) => el.calls.push({ keyframes, options });
    return el;
  }
  const EASE = 'cubic-bezier(.2,.75,.25,1)';

  test('snapshot 记下的是每个元素此刻的 top / left', () => {
    const a = fakeEl(10, 20);
    const b = fakeEl(30, 40);
    const before = snapshot([a, b]);
    assert.deepEqual([...before], [
      [a, { top: 10, left: 20 }],
      [b, { top: 30, left: 40 }],
    ]);
  });

  test('位置变了的元素：先摆回原处，再动画滑到新位置', () => {
    const el = fakeEl(120, 8);
    flip(new Map([[el, { top: 100, left: 8 }]]));
    assert.deepEqual(el.calls, [
      {
        keyframes: [{ transform: 'translate3d(0px, -20px, 0)' }, { transform: 'translate3d(0, 0, 0)' }],
        options: { duration: 160, easing: EASE },
      },
    ]);
    const both = fakeEl(130, 90);
    flip(new Map([[both, { top: 100, left: 40 }]]));
    assert.equal(both.calls[0].keyframes[0].transform, 'translate3d(-50px, -30px, 0)');
  });

  test('duration 可以调；为 0 时直接就位', () => {
    const el = fakeEl(50, 0);
    flip(new Map([[el, { top: 0, left: 0 }]]), 300);
    assert.equal(el.calls[0].options.duration, 300);
    flip(new Map([[el, { top: 0, left: 0 }]]), 0);
    assert.equal(el.calls.length, 1);
  });

  test('没动的、位移不到半像素的、已经不在文档里的元素都不播', () => {
    const still = fakeEl(100, 0);
    const tiny = fakeEl(100.3, 0);
    const gone = { ...fakeEl(300, 0), isConnected: false };
    flip(
      new Map([
        [still, { top: 100, left: 0 }],
        [tiny, { top: 100, left: 0 }],
        [gone, { top: 100, left: 0 }],
      ]),
    );
    assert.equal(still.calls.length, 0);
    assert.equal(tiny.calls.length, 0);
    assert.equal(gone.calls.length, 0);
  });

  test('元素没有 animate（老浏览器）、或者 before 为空时静默跳过', () => {
    const bare = { isConnected: true, getBoundingClientRect: () => ({ top: 50, left: 0 }) };
    assert.doesNotThrow(() => flip(new Map([[bare, { top: 0, left: 0 }]])));
    assert.doesNotThrow(() => flip(new Map()));
    assert.doesNotThrow(() => flip(null));
  });

  test('系统要求"减少动态效果"时不播', () => {
    globalThis.matchMedia = () => ({ matches: true });
    try {
      const el = fakeEl(50, 0);
      flip(new Map([[el, { top: 0, left: 0 }]]));
      assert.equal(el.calls.length, 0);
    } finally {
      delete globalThis.matchMedia;
    }
  });
});

/* ============================================================
   二、sortable 的完整流程
   Node 里没有 DOM，下面是一个极简的假 DOM：只实现 drag.js 用到的那几个 API，
   事件按"捕获 → 目标 → 冒泡"派发，布局不算，坐标由用例直接给。
   ============================================================ */

const dash = (key) => key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);

function makeStyle() {
  const props = new Map();
  const api = {
    getPropertyValue: (name) => props.get(name)?.value ?? '',
    getPropertyPriority: (name) => props.get(name)?.priority ?? '',
    setProperty(name, value, priority = '') {
      props.set(name, { value: String(value), priority });
    },
    removeProperty(name) {
      props.delete(name);
    },
  };
  return new Proxy(api, {
    get: (target, key) => {
      if (typeof key !== 'string') return undefined;
      return key in target ? target[key] : target.getPropertyValue(dash(key));
    },
    set: (target, key, value) => {
      if (key === 'cssText') {
        for (const decl of String(value).split(';')) {
          const [name, val] = decl.split(':');
          if (name && val != null) target.setProperty(name.trim(), val.trim());
        }
      } else if (typeof key === 'string') {
        target.setProperty(dash(key), value);
      }
      return true;
    },
  });
}

// 选择器只支持这里用到的几种：标签、.类、#id、[attr]、[attr="v"]、:not(...)，以及空格表示的后代关系
function matchCompound(el, compound) {
  const parsed = /^([a-z][\w-]*)?((?:[.#][\w-]+|\[[^\]]+\]|:not\([^)]*\))*)$/i.exec(compound);
  if (!parsed) return false;
  if (parsed[1] && el.tagName !== parsed[1].toUpperCase()) return false;
  const parts = parsed[2].match(/[.#][\w-]+|\[[^\]]+\]|:not\([^)]*\)/g) ?? [];
  return parts.every((part) => {
    if (part[0] === '.') return el.classList.contains(part.slice(1));
    if (part[0] === '#') return el.getAttribute('id') === part.slice(1);
    if (part.startsWith(':not(')) return !matchCompound(el, part.slice(5, -1));
    const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part) ?? [];
    return value === undefined ? el.hasAttribute(name) : el.getAttribute(name) === value;
  });
}

function matches(el, selector) {
  return selector.split(',').some((part) => {
    const chain = part.trim().split(/\s+/);
    if (!matchCompound(el, chain.pop())) return false;
    for (let node = el.parentNode; chain.length; node = node?.parentNode) {
      if (!node) return false;
      if (matchCompound(node, chain[chain.length - 1])) chain.pop();
    }
    return true;
  });
}

function dispatch(target, type, init = {}) {
  const event = {
    type,
    target,
    defaultPrevented: false,
    stopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.stopped = true;
    },
    ...init,
  };
  const doc = target instanceof FakeElement ? target.ownerDocument : target instanceof FakeDocument ? target : null;
  const win = doc?.defaultView ?? (target instanceof FakeWindow ? target : null);
  const ancestors = [];
  for (let node = target; node; node = node.parentNode) ancestors.unshift(node);
  const path = [...new Set([win, doc, ...ancestors].filter(Boolean))];
  const run = (capture) => {
    for (const node of capture ? path : [...path].reverse()) {
      for (const one of node.listeners.get(type) ?? []) {
        if (one.capture === capture) one.fn(event);
        if (event.stopped) return;
      }
    }
  };
  run(true);
  if (!event.stopped) run(false);
  return event;
}

class Events {
  listeners = new Map();

  addEventListener(type, fn, options) {
    const capture = options === true || Boolean(options?.capture);
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), { fn, capture }]);
  }

  removeEventListener(type, fn, options) {
    const capture = options === true || Boolean(options?.capture);
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((one) => one.fn !== fn || one.capture !== capture));
  }

  /** 还挂着几个监听（可以一次数几种事件） */
  count(...types) {
    return types.reduce((sum, type) => sum + (this.listeners.get(type)?.length ?? 0), 0);
  }
}

class FakeElement extends Events {
  constructor(tag, doc) {
    super();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.parentNode = null;
    this.childNodes = [];
    this.attrs = new Map();
    this.style = makeStyle();
    this.rect = null;
    this.captures = new Set();
    this.animations = [];
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.scrollHeight = 0;
    this.scrollWidth = 0;
    this.clientHeight = 0;
    this.clientWidth = 0;
  }

  get className() {
    return this.getAttribute('class') ?? '';
  }

  set className(value) {
    this.attrs.set('class', value);
  }

  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    return {
      add: (...add) => (this.className = [...new Set([...names(), ...add])].join(' ')),
      remove: (...remove) => (this.className = names().filter((name) => !remove.includes(name)).join(' ')),
      contains: (name) => names().includes(name),
    };
  }

  get children() {
    return this.childNodes;
  }

  get parentElement() {
    return this.parentNode;
  }

  get firstElementChild() {
    return this.childNodes[0] ?? null;
  }

  get nextSibling() {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null;
  }

  get nextElementSibling() {
    return this.nextSibling;
  }

  get isConnected() {
    for (let node = this; node; node = node.parentNode) if (node === this.ownerDocument.documentElement) return true;
    return false;
  }

  getAttribute(name) {
    return this.attrs.get(name) ?? null;
  }

  setAttribute(name, value) {
    this.attrs.set(name, String(value));
  }

  hasAttribute(name) {
    return this.attrs.has(name);
  }

  append(...nodes) {
    for (const node of nodes) this.insertBefore(node, null);
  }

  insertBefore(node, ref) {
    if (ref === node) ref = node.nextSibling; // 和真实 DOM 一致：插到自己前面等于不动
    node.remove();
    const index = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    if (ref && index < 0) throw new Error('insertBefore：ref 不是子节点');
    this.childNodes.splice(index, 0, node);
    node.parentNode = this;
    return node;
  }

  remove() {
    const parent = this.parentNode;
    if (parent) parent.childNodes.splice(parent.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }

  contains(node) {
    for (let cur = node; cur; cur = cur.parentNode) if (cur === this) return true;
    return false;
  }

  matches(selector) {
    return matches(this, selector);
  }

  closest(selector) {
    for (let node = this; node; node = node.parentNode) if (node.matches(selector)) return node;
    return null;
  }

  getBoundingClientRect() {
    this.ownerDocument.relayout?.();
    const { width = 0, height = 0 } = this.rect ?? {};
    // fixed 元素：位置由 transform 决定。原点默认是视口左上角；
    // 祖先设了 fixedOrigin 时以它为原点，用来模拟"祖先带 transform"的那种列
    if (this.style.getPropertyValue('position') === 'fixed') {
      const [, tx = '0', ty = '0'] = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(this.style.getPropertyValue('transform')) ?? [];
      let originX = 0;
      let originY = 0;
      for (let node = this.parentNode; node; node = node.parentNode) {
        if (node.fixedOrigin) [originX, originY] = [node.fixedOrigin.x, node.fixedOrigin.y];
      }
      const x = Number(tx) + originX;
      const y = Number(ty) + originY;
      return { top: y, left: x, right: x + width, bottom: y + height, width, height };
    }
    return this.rect ?? { top: 0, left: 0, right: 0, bottom: 0, width, height };
  }

  setPointerCapture(id) {
    this.captures.add(id);
  }

  hasPointerCapture(id) {
    return this.captures.has(id);
  }

  releasePointerCapture(id) {
    this.captures.delete(id);
  }

  scrollBy({ left = 0, top = 0 }) {
    this.scrollLeft += left;
    this.scrollTop = Math.max(0, Math.min(this.scrollTop + top, this.scrollHeight - this.clientHeight));
  }

  animate(keyframes, options) {
    this.animations.push({ keyframes, options });
  }

  dispatch(type, init) {
    return dispatch(this, type, init);
  }
}

class FakeDocument extends Events {
  constructor(win) {
    super();
    this.defaultView = win;
    this.documentElement = new FakeElement('html', this);
    this.scrollingElement = this.documentElement;
    this.body = new FakeElement('body', this);
    this.documentElement.append(this.body);
  }

  createElement(tag) {
    return new FakeElement(tag, this);
  }

  dispatch(type, init) {
    return dispatch(this, type, init);
  }
}

class FakeWindow extends Events {
  frames = new Map();
  timers = new Map();
  computed = new Map();
  selection = null;
  #id = 0;

  getComputedStyle(el) {
    return this.computed.get(el) ?? {};
  }

  getSelection() {
    return this.selection;
  }

  requestAnimationFrame(fn) {
    this.frames.set(++this.#id, fn);
    return this.#id;
  }

  cancelAnimationFrame(id) {
    this.frames.delete(id);
  }

  setTimeout(fn, ms) {
    this.timers.set(++this.#id, { fn, ms });
    return this.#id;
  }

  clearTimeout(id) {
    this.timers.delete(id);
  }

  dispatch(type, init) {
    return dispatch(this, type, init);
  }

  /** 跑完排队中的动画帧（回调里又排的新帧也一起跑完） */
  flushFrames(time = 16) {
    for (const [id, fn] of [...this.frames]) {
      this.frames.delete(id);
      fn(time);
    }
  }
}

const ROW_H = 46;
const css = (el, prop) => el.style.getPropertyValue(prop);
const rowY = (index) => 100 + ROW_H * index + ROW_H / 2;
const pointerInit = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
const pointer = (target, type, x, y, extra = {}) => target.dispatch(type, { ...pointerInit, clientX: x, clientY: y, ...extra });
// 每个用例建好的 sortable 登记在用例结束后统一卸载：登记是模块级的，不清理会串到下一个用例
const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** 断言容器的子元素依次正是这些 */
function assertOrder(container, ...els) {
  assert.equal(container.children.length, els.length, `子元素个数应为 ${els.length}`);
  els.forEach((el, index) => assert.equal(container.children[index], el, `第 ${index} 个子元素不符`));
}

/** 一块看板：columns 列并排（每列 rows[i] 个条目），从上到下从 left=100 起每列宽 400 */
function board({ columns = 1, rows = 3, ...options } = {}) {
  const win = new FakeWindow();
  const doc = new FakeDocument(win);
  globalThis.Element = FakeElement; // drag.js 和 dom.js 用 instanceof Element 判断事件目标

  const lists = [];
  const items = [];
  const destroys = [];
  const drops = [];
  for (let column = 0; column < columns; column += 1) {
    const count = Array.isArray(rows) ? rows[column] : rows;
    const rowsEl = Array.from({ length: count }, (_, i) => {
      const row = doc.createElement('div');
      row.className = 'todo-row';
      row.setAttribute('data-id', `c${column}r${i}`);
      return row;
    });
    const list = doc.createElement('div');
    list.className = 'list';
    list.append(...rowsEl);
    doc.body.append(list);
    lists.push(list);
    items.push(rowsEl);
    destroys.push(
      sortable(list, {
        itemSelector: '.todo-row',
        group: columns > 1 ? 'board' : null,
        onDrop: (info) => drops.push(info),
        ...options,
      }),
    );
  }
  cleanups.push(() => destroys.forEach((destroy) => destroy()));
  // 布局：脱离文档流的（被拖元素）不占位置，其余子元素从上往下摞
  doc.relayout = () => {
    lists.forEach((list, column) => {
      const left = 100 + column * 420;
      let top = 100;
      for (const child of list.children) {
        if (css(child, 'position') === 'fixed') continue;
        child.rect = { top, bottom: top + ROW_H, left, right: left + 400, width: 400, height: ROW_H };
        top += ROW_H;
      }
      list.rect = { top: 100, bottom: top, left, right: left + 400, width: 400, height: top - 100 };
    });
  };
  doc.relayout();
  return { win, doc, lists, items, destroys, drops };
}

const placeholderOf = (list) => list.children.find((el) => el.classList.contains('drag-placeholder'));

/** 从第一列第一行起拖，并把占位元素挪到末尾；返回占位元素 */
function dragFirstRowToEnd({ win, lists, items }) {
  const [first] = items[0];
  pointer(first, 'pointerdown', 300, rowY(0));
  pointer(first, 'pointermove', 300, rowY(0) + 5);
  pointer(first, 'pointermove', 300, rowY(items[0].length - 1) + 20);
  win.flushFrames();
  const placeholder = placeholderOf(lists[0]);
  assert.ok(placeholder, '应有占位元素');
  // 占位元素挪到了末尾；被拖元素在 DOM 里始终紧跟在它后面
  assertOrder(lists[0], ...items[0].slice(1), placeholder, first);
  return placeholder;
}

describe('sortable 完整流程', () => {
  test('没超过 4px 就是普通点击：不起拖、不留痕迹，条目里的按钮照常可点', () => {
    const { win, doc, lists, items, drops } = board();
    const button = doc.createElement('button');
    items[0][0].append(button);
    let clicks = 0;
    button.addEventListener('click', () => {
      clicks += 1;
    });

    pointer(button, 'pointerdown', 300, rowY(0));
    pointer(button, 'pointermove', 300, rowY(0) + 4); // 正好 4px
    pointer(button, 'pointerup', 300, rowY(0) + 4);
    button.dispatch('click');

    assert.equal(clicks, 1);
    assert.equal(items[0][0].classList.contains('is-dragging'), false);
    assertOrder(lists[0], ...items[0]);
    assert.equal(drops.length, 0);
    assert.equal(win.count('pointermove', 'pointerup', 'pointercancel', 'blur', 'click', 'pointerdown'), 0);
  });

  test('起拖后：占位元素顶到原位、被拖元素 fixed 跟随指针；松手回调 onDrop 并恢复现场', () => {
    const { win, doc, lists, items, drops } = board();
    const [list] = lists;
    const [first, second, third] = items[0];
    let clicks = 0;
    first.addEventListener('click', () => {
      clicks += 1;
    });

    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 5);
    const [placeholder] = list.children;
    assertOrder(list, placeholder, first, second, third);
    assert.equal(placeholder.className, 'drag-placeholder');
    assert.equal(css(placeholder, 'width'), '400px');
    assert.equal(css(placeholder, 'height'), '46px');
    assert.equal(first.classList.contains('is-dragging'), true);
    assert.equal(css(first, 'position'), 'fixed');
    assert.equal(css(first, 'z-index'), '3');
    assert.equal(css(first, 'pointer-events'), 'none');
    assert.equal(css(first, 'touch-action'), 'none');
    assert.equal(css(first, 'transition'), 'none'); // 条目自带 transform 过渡时，被拖元素会追不上指针
    assert.equal(css(first, 'transform'), 'translate3d(100px, 105px, 0)'); // 指针挪了 5px，条目也跟着挪 5px
    assert.equal(list.classList.contains('is-drag-over'), true);
    assert.equal(css(doc.body, 'user-select'), 'none');
    assert.equal(win.count('pointermove', 'pointerup', 'pointercancel', 'keydown', 'contextmenu', 'scroll', 'blur'), 7);

    pointer(first, 'pointermove', 300, rowY(2) + 20); // 到了最后一行的中点以下
    win.flushFrames();
    assertOrder(list, second, third, placeholder, first);
    // 被让开位置的两条用 FLIP 平滑过渡；被拖元素自己不参与
    assert.deepEqual(second.animations, [
      {
        keyframes: [{ transform: 'translate3d(0px, 46px, 0)' }, { transform: 'translate3d(0, 0, 0)' }],
        options: { duration: 160, easing: 'cubic-bezier(.2,.75,.25,1)' },
      },
    ]);
    assert.deepEqual(third.animations, second.animations);
    assert.equal(first.animations.length, 0);

    pointer(first, 'pointerup', 300, rowY(2) + 20);
    assert.equal(drops.length, 1);
    assert.equal(drops[0].item, first);
    assert.equal(drops[0].from, list);
    assert.equal(drops[0].to, list);
    assert.equal(drops[0].before, null); // 排到末尾
    // 现场恢复：占位元素没了，被拖元素回到原位，内联样式和类名都清掉
    assertOrder(list, first, second, third);
    assert.equal(first.classList.contains('is-dragging'), false);
    assert.equal(css(first, 'position') + css(first, 'transform') + css(first, 'width'), '');
    assert.equal(css(doc.body, 'user-select'), '');
    assert.equal(list.classList.contains('is-drag-over'), false);
    assert.equal(list.hasPointerCapture(1), false);
    assert.equal(win.count('pointermove', 'pointerup', 'pointercancel', 'keydown', 'contextmenu', 'scroll', 'blur'), 0);
    assert.equal(win.frames.size, 0);
    // 松手后紧跟的那次 click 被吞掉，之后的点击不受影响
    const swallowed = first.dispatch('click');
    assert.equal(swallowed.defaultPrevented, true);
    assert.equal(clicks, 0);
    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointerup', 300, rowY(0));
    first.dispatch('click');
    assert.equal(clicks, 1);
    assert.equal(win.count('click', 'pointerdown'), 0);
    assert.equal(win.timers.size, 0);
  });

  test('拖了一圈又放回原位（容器和位置都没变）时不回调 onDrop', () => {
    const { win, lists, items, drops } = board();
    const [first, second, third] = items[0];

    pointer(second, 'pointerdown', 300, rowY(1));
    pointer(second, 'pointermove', 300, rowY(0) + 5);
    pointer(second, 'pointermove', 300, rowY(1) + 30); // 挪到下一行的上半部，插入点没变
    win.flushFrames();
    // 占位元素挪到了它后面，自己紧跟在占位元素后面；插入点没变
    const placeholder = lists[0].children[1];
    assert.equal(placeholder.className, 'drag-placeholder');
    assertOrder(lists[0], first, placeholder, second, third);

    pointer(second, 'pointerup', 300, rowY(1) + 30);
    assert.equal(drops.length, 0);
    assertOrder(lists[0], first, second, third);
  });

  test('最后一帧之后指针又挪了：按松手时的坐标算插入点', () => {
    const { win, lists, items, drops } = board();
    const [first, second, third] = items[0];

    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 5);
    pointer(first, 'pointerup', 300, rowY(1) + 30); // 中间没有渲染过任何一帧

    assert.equal(drops.length, 1);
    assert.equal(drops[0].before, third);
    assertOrder(lists[0], first, second, third);
    assert.equal(win.frames.size, 0);
  });

  test('跨容器：占位元素实时挪到另一列，松手时 from / to / before 如实上报', () => {
    const { win, lists, items, drops } = board({ columns: 2, rows: [3, 2] });
    const [left, right] = lists;
    const [a1, a2, a3] = items[0];
    const [b1, b2] = items[1];

    pointer(a1, 'pointerdown', 300, rowY(0));
    pointer(a1, 'pointermove', 300, rowY(0) + 5);
    pointer(a1, 'pointermove', 520, rowY(0) + 30); // 右列第一、二行之间
    win.flushFrames();
    const placeholder = placeholderOf(right);
    assert.ok(placeholder, '右列应有占位元素');
    assertOrder(right, b1, placeholder, a1, b2);
    assertOrder(left, a2, a3);
    assert.equal(left.classList.contains('is-drag-over'), false);
    assert.equal(right.classList.contains('is-drag-over'), true);
    assert.deepEqual(b2.animations[0].keyframes, [{ transform: 'translate3d(0px, -46px, 0)' }, { transform: 'translate3d(0, 0, 0)' }]);

    pointer(a1, 'pointerup', 520, rowY(0) + 30);
    assert.equal(drops.length, 1);
    assert.equal(drops[0].item, a1);
    assert.equal(drops[0].from, left);
    assert.equal(drops[0].to, right);
    assert.equal(drops[0].before, b2);
    // 界面交给调用方重排：落下后两列都回到拖动前的样子
    assertOrder(left, a1, a2, a3);
    assertOrder(right, b1, b2);
    assert.equal(right.classList.contains('is-drag-over'), false);
  });

  test('换到带 transform 的一列：fixed 的参照原点变了，被拖元素仍然贴在指针下', () => {
    const { win, lists, items } = board({ columns: 2, rows: [3, 2] });
    lists[1].fixedOrigin = { x: 300, y: -40 };
    const [a1] = items[0];

    pointer(a1, 'pointerdown', 300, rowY(0));
    pointer(a1, 'pointermove', 300, rowY(0) + 5);
    assert.equal(css(a1, 'transform'), 'translate3d(100px, 105px, 0)');
    pointer(a1, 'pointermove', 520, rowY(0) + 30);
    win.flushFrames();
    assert.equal(a1.parentElement, lists[1]);
    assert.equal(css(a1, 'transform'), 'translate3d(20px, 170px, 0)'); // 指针相对按下点挪了 (220, 30)

    pointer(a1, 'pointerup', 520, rowY(0) + 30);
    assertOrder(lists[0], ...items[0]);
    assertOrder(lists[1], ...items[1]);
  });

  test('容器被移出文档但忘了卸载：不再算作可以落入的目标', () => {
    const { win, lists, items, drops } = board({ columns: 2, rows: [3, 2] });
    lists[1].remove();
    const [a1] = items[0];

    pointer(a1, 'pointerdown', 300, rowY(0));
    pointer(a1, 'pointermove', 300, rowY(0) + 5);
    pointer(a1, 'pointermove', 520, rowY(1)); // 原来右列所在的位置
    win.flushFrames();
    assertOrder(lists[1], ...items[1]);
    assert.equal(lists[1].classList.contains('is-drag-over'), false);
    assert.ok(placeholderOf(lists[0]), '占位元素应该还在左列');

    pointer(a1, 'pointerup', 520, rowY(1));
    assert.equal(drops.length, 0); // 落回原位，不算移动
    assertOrder(lists[0], ...items[0]);
  });

  test('没有 group 的容器互不相通：拖到别的列表上，占位元素留在自己这边的上一个有效位置', () => {
    const { win, lists, items, drops } = board({ columns: 2, group: '' });
    const [left, right] = lists;

    pointer(items[0][0], 'pointerdown', 300, rowY(0));
    pointer(items[0][0], 'pointermove', 300, rowY(0) + 5);
    pointer(items[0][0], 'pointermove', 300, rowY(2) + 20);
    win.flushFrames();
    const placeholder = placeholderOf(left);
    assert.ok(placeholder, '左列应有占位元素');

    pointer(items[0][0], 'pointermove', 520, rowY(1)); // 移到另一列上
    win.flushFrames();
    assertOrder(left, items[0][1], items[0][2], placeholder, items[0][0]);
    assertOrder(right, ...items[1]);
    assert.equal(right.classList.contains('is-drag-over'), false);
    assert.equal(left.classList.contains('is-drag-over'), true);

    pointer(items[0][0], 'pointerup', 520, rowY(1));
    assert.equal(drops.length, 1);
    assert.equal(drops[0].to, left);
    assert.equal(drops[0].before, null);
  });

  test('Esc 取消：恢复现场、不回调 onDrop；之后松手补出来的 click 仍然被吞掉', () => {
    const { win, lists, items, drops } = board();
    const [first] = items[0];
    let clicks = 0;
    let keydowns = 0;
    first.addEventListener('click', () => {
      clicks += 1;
    });
    lists[0].addEventListener('keydown', () => {
      keydowns += 1;
    });

    dragFirstRowToEnd({ win, lists, items });
    const escaped = first.dispatch('keydown', { key: 'Escape' });

    assert.equal(escaped.defaultPrevented, true);
    assert.equal(keydowns, 0); // Esc 归拖动，不再往下传给快捷键和浮层
    assert.equal(drops.length, 0);
    assertOrder(lists[0], ...items[0]);
    assert.equal(first.classList.contains('is-dragging'), false);
    assert.equal(css(first, 'transform'), '');
    assert.equal(lists[0].classList.contains('is-drag-over'), false);
    assert.equal(win.count('pointermove', 'keydown', 'contextmenu', 'scroll', 'blur'), 0);
    assert.equal(win.count('click', 'pointerdown', 'pointerup', 'pointercancel'), 4); // 只剩下等那个 click 的监听
    // 还按着没松：click 要等指针抬起之后才来
    pointer(first, 'pointerup', 300, rowY(2) + 20);
    const swallowed = first.dispatch('click');
    assert.equal(swallowed.defaultPrevented, true);
    assert.equal(clicks, 0);
    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointerup', 300, rowY(0));
    first.dispatch('click');
    assert.equal(clicks, 1);
    assert.equal(win.count('click', 'pointerdown', 'pointerup', 'pointercancel'), 0);
    assert.equal(win.timers.size, 0);
  });

  // 每种收场方式之后，window 上还留着几个"等那个 click"的监听：
  // 指针已经不在了（pointercancel）或还按着（失焦）时各不相同；卸载则不留
  const aborts = [
    ['pointercancel', ({ win }) => win.dispatch('pointercancel', { pointerId: 1 }), 2],
    ['窗口失焦', ({ win }) => win.dispatch('blur'), 4],
    ['拖动中途卸载', ({ destroys }) => destroys[0](), 0],
  ];
  for (const [name, abort, waiting] of aborts) {
    test(`${name}：按取消收场，恢复现场且不回调 onDrop`, () => {
      const fixture = board();
      dragFirstRowToEnd(fixture);
      abort(fixture);
      const { win, doc, lists, items, drops } = fixture;
      assert.equal(drops.length, 0);
      assertOrder(lists[0], ...items[0]);
      assert.equal(items[0][0].classList.contains('is-dragging'), false);
      assert.equal(css(items[0][0], 'position'), '');
      assert.equal(css(doc.body, 'user-select'), '');
      assert.equal(lists[0].classList.contains('is-drag-over'), false);
      assert.equal(win.count('pointermove', 'keydown', 'contextmenu', 'scroll', 'blur'), 0);
      assert.equal(win.count('click', 'pointerdown', 'pointerup', 'pointercancel'), waiting);
      assert.equal(win.frames.size, 0);
    });
  }

  test('抬起事件被系统截走：鼠标已经没有按键还在动，按松手收场，不让条目粘在指针上', () => {
    const { win, lists, items, drops } = board();
    const [first] = items[0];

    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 5);
    pointer(first, 'pointermove', 300, rowY(2) + 20, { buttons: 0 });
    assert.equal(drops.length, 1);
    assert.equal(drops[0].before, null);
    assertOrder(lists[0], ...items[0]);
    assert.equal(win.count('pointermove', 'keydown'), 0);

    // 还没起拖时也一样：没有按键的移动不可能是拖动
    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 30, { buttons: 0 });
    assert.equal(first.classList.contains('is-dragging'), false);
    assert.equal(win.count('pointermove'), 0);
  });

  test('handleSelector：只有按住把手才能拖', () => {
    const { doc, lists, items, drops } = board({ handleSelector: '.grip' });
    const [first] = items[0];
    const grip = doc.createElement('span');
    grip.className = 'grip';
    const body = doc.createElement('span');
    first.append(grip, body);

    pointer(body, 'pointerdown', 300, rowY(0));
    pointer(body, 'pointermove', 300, rowY(0) + 30);
    pointer(body, 'pointerup', 300, rowY(0) + 30);
    assert.equal(first.classList.contains('is-dragging'), false);
    assertOrder(lists[0], ...items[0]);
    assert.equal(drops.length, 0);

    pointer(grip, 'pointerdown', 300, rowY(0));
    pointer(grip, 'pointermove', 300, rowY(0) + 5);
    assert.equal(first.classList.contains('is-dragging'), true);
    assert.equal(css(grip, 'touch-action'), 'none');
    pointer(grip, 'pointerup', 300, rowY(0) + 5);
    assert.equal(css(grip, 'touch-action'), '');
    assert.equal(css(first, 'touch-action'), '');
  });

  test('canDrag 返回 false 的条目、输入框上按下：都拖不动', () => {
    const { doc, items } = board({ canDrag: (item) => item.getAttribute('data-id') !== 'c0r0' });
    const [first, second] = items[0];
    const input = doc.createElement('input');
    second.append(input);

    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 30);
    pointer(first, 'pointerup', 300, rowY(0) + 30);
    assert.equal(first.classList.contains('is-dragging'), false);

    pointer(input, 'pointerdown', 300, rowY(1));
    pointer(input, 'pointermove', 300, rowY(1) + 30);
    pointer(input, 'pointerup', 300, rowY(1) + 30);
    assert.equal(second.classList.contains('is-dragging'), false);

    pointer(second, 'pointerdown', 300, rowY(1));
    pointer(second, 'pointermove', 300, rowY(1) + 5);
    assert.equal(second.classList.contains('is-dragging'), true);
    pointer(second, 'pointerup', 300, rowY(1) + 5);
  });

  test('被拖元素原有的内联样式在收场后原样恢复', () => {
    const { items } = board();
    const [first] = items[0];
    first.style.setProperty('margin-top', '4px');
    first.style.setProperty('z-index', '7', 'important');
    first.style.setProperty('transform', 'scale(1.01)');
    first.style.setProperty('transition', 'background 0.3s');

    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 5);
    assert.equal(css(first, 'margin-top'), '0');
    assert.equal(css(first, 'z-index'), '3');
    assert.equal(css(first, 'transition'), 'none');

    pointer(first, 'pointerup', 300, rowY(0) + 5);
    assert.equal(css(first, 'margin-top'), '4px');
    assert.equal(css(first, 'z-index'), '7');
    assert.equal(first.style.getPropertyPriority('z-index'), 'important');
    assert.equal(css(first, 'transform'), 'scale(1.01)');
    assert.equal(css(first, 'transition'), 'background 0.3s');
  });

  test('指针贴近可滚动容器的边缘时自动滚动，并逐帧继续推进', () => {
    const { win, doc, lists, items } = board({ rows: 6 });
    const page = doc.createElement('div');
    win.computed.set(page, { overflowX: 'hidden', overflowY: 'auto' });
    page.rect = { top: 0, bottom: 300, left: 0, right: 700, width: 700, height: 300 };
    page.scrollHeight = 600;
    page.clientHeight = 300;
    doc.body.insertBefore(page, lists[0]);
    page.append(lists[0]);
    const [first] = items[0];

    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 5);
    pointer(first, 'pointermove', 300, 295); // 离 page 下边缘 5px
    win.flushFrames();
    assert.equal(page.scrollTop, 9);
    assert.equal(win.frames.size, 1); // 还在边缘带里，下一帧接着滚

    pointer(first, 'pointerup', 300, 295);
    assert.equal(win.frames.size, 0);
  });

  test('内层滚动容器滚不动（内容没溢出）时，轮到外层滚', () => {
    const { win, doc, lists, items } = board({ rows: 6 });
    const outer = doc.createElement('div');
    const inner = doc.createElement('div');
    win.computed.set(outer, { overflowX: 'hidden', overflowY: 'auto' });
    win.computed.set(inner, { overflowX: 'hidden', overflowY: 'auto' });
    outer.rect = { top: 0, bottom: 300, left: 0, right: 700, width: 700, height: 300 };
    inner.rect = { top: 0, bottom: 300, left: 0, right: 700, width: 700, height: 300 };
    outer.scrollHeight = 600;
    outer.clientHeight = 300;
    inner.scrollHeight = 300; // 没溢出
    inner.clientHeight = 300;
    doc.body.insertBefore(outer, lists[0]);
    outer.append(inner);
    inner.append(lists[0]);
    const [first] = items[0];

    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 5);
    pointer(first, 'pointermove', 300, 295); // 同时贴近内外两层的下边缘
    win.flushFrames();
    assert.equal(inner.scrollTop, 0);
    assert.equal(outer.scrollTop, 9);
    pointer(first, 'pointerup', 300, 295);
  });

  test('同一个容器重复登记会先卸载旧的；卸载后不再响应，也不留监听', () => {
    const { win, lists, items, destroys, drops } = board();
    const [list] = lists;
    const [first] = items[0];
    let called = 0;
    const destroy = sortable(list, { itemSelector: '.todo-row', onDrop: () => (called += 1) });
    assert.equal(list.count('pointerdown', 'dragstart'), 2);

    destroys[0](); // 旧句柄已经失效，不影响新的登记
    assert.equal(list.count('pointerdown', 'dragstart'), 2);
    dragFirstRowToEnd({ win, lists, items });
    pointer(first, 'pointerup', 300, rowY(2) + 20);
    assert.equal(called, 1);
    assert.equal(drops.length, 0);

    destroy();
    assert.equal(list.count('pointerdown', 'dragstart'), 0);
    pointer(first, 'pointerdown', 300, rowY(0));
    pointer(first, 'pointermove', 300, rowY(0) + 30);
    pointer(first, 'pointerup', 300, rowY(0) + 30);
    assert.equal(first.classList.contains('is-dragging'), false);
    assert.equal(win.count('pointermove'), 0);
    destroy(); // 重复卸载不出错
  });

  test('缺少必要的参数时直接报错，方便及早发现', () => {
    const { doc } = board();
    assert.throws(() => sortable(null, { itemSelector: '.x' }), TypeError);
    assert.throws(() => sortable(doc.createElement('div'), {}), TypeError);
  });
});
