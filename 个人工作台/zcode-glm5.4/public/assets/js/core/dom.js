// 轻量 DOM 工具。约定：
//   - 视图用 h() 构建节点，动态区域用 reconcile() 按 key 复用节点；
//   - 输入框等带状态的节点只 patch、不重建，避免打断输入法和焦点。

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set([
  'svg', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'g', 'defs',
  'lineargradient', 'radialgradient', 'stop', 'text', 'use', 'mask', 'clippath', 'foreignobject',
]);

// 这些键永远按 HTML 属性写，而不是 DOM 属性
const ATTR_ONLY = new Set([
  'for', 'type', 'list', 'form', 'name', 'min', 'max', 'step', 'maxlength', 'minlength', 'autocomplete',
  'role', 'target', 'rel', 'download', 'accept', 'pattern', 'inputmode', 'encoding', 'tabindex',
  'colspan', 'rowspan', 'start', 'contenteditable', 'translate', 'spellcheck',
]);

const BOOL_PROPS = new Set([
  'disabled', 'checked', 'selected', 'hidden', 'open', 'readOnly', 'required', 'draggable', 'multiple',
  'autoFocus', 'defaultChecked', 'defaultValue', 'indeterminate', 'reversed', 'noWrap', 'playsInline',
]);

// el → Map<事件名, 处理函数>，方便 patch 时替换监听器
const listeners = new WeakMap();

function isNode(value) {
  return typeof Node !== 'undefined' && value instanceof Node;
}

function isChild(value) {
  return isNode(value) || typeof value === 'string' || typeof value === 'number' || Array.isArray(value);
}

function listen(el, type, fn) {
  let map = listeners.get(el);
  if (!map) {
    map = new Map();
    listeners.set(el, map);
  }
  const prev = map.get(type);
  if (prev) el.removeEventListener(type, prev);
  el.addEventListener(type, fn);
  map.set(type, fn);
}

// 浏览器原生的 append / replaceChildren 碰到 null 会把它当成文字 "null" 插进页面。
// 这个项目里大量使用"条件不成立就传 null"的写法，所以在这里统一改成自动跳过空值，
// 免得哪一处漏掉就在界面上冒出一个 null。Node 环境（单元测试）里没有这些，跳过。
if (typeof Element !== 'undefined') {
  for (const prototype of [Element.prototype, DocumentFragment.prototype, Document.prototype]) {
    for (const name of ['append', 'prepend', 'replaceChildren', 'before', 'after']) {
      const original = prototype[name];
      if (typeof original !== 'function') continue;
      prototype[name] = function patched(...nodes) {
        return original.apply(this, nodes.filter((node) => node !== null && node !== undefined && typeof node !== 'boolean'));
      };
    }
  }
}

function append(el, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) {
      append(el, child);
    } else {
      el.appendChild(isNode(child) ? child : document.createTextNode(String(child)));
    }
  }
}

function setProp(el, key, value) {
  if (key === 'class' || key === 'className') {
    // SVG 元素的 className 是只读的，只能走 attribute
    if (el.namespaceURI === SVG_NS) el.setAttribute('class', value ?? '');
    else el.className = value ?? '';
    return;
  }
  if (key === 'style') {
    if (value == null) el.removeAttribute('style');
    else if (typeof value === 'string') el.style.cssText = value;
    else Object.assign(el.style, value);
    return;
  }
  if (key === 'dataset') {
    if (value) Object.assign(el.dataset, value);
    return;
  }
  if (key === 'text') {
    el.textContent = value ?? '';
    return;
  }
  if (key === 'html') {
    el.innerHTML = value ?? '';
    return;
  }
  if (key === 'ref' && typeof value === 'function') {
    value(el);
    return;
  }
  if (key.startsWith('on') && typeof value === 'function') {
    listen(el, key.slice(2).toLowerCase(), value);
    return;
  }
  if (value == null || value === false) {
    if (BOOL_PROPS.has(key)) el[key] = false;
    else el.removeAttribute(key);
    return;
  }
  if (key === 'value') {
    if (el.value !== value) el.value = value ?? '';
    return;
  }
  if (BOOL_PROPS.has(key)) {
    el[key] = true;
    return;
  }
  const asAttr =
    el.namespaceURI === SVG_NS || key.includes('-') || key.startsWith('aria') || ATTR_ONLY.has(key) || !(key in el);
  if (asAttr) el.setAttribute(key, value === true ? '' : String(value));
  else el[key] = value;
}

/**
 * 构建元素。h('div', { class, onClick, ... }, ...children)
 * - children 里的 null / false 会被跳过，方便写条件渲染
 * - ref: (el) => {} 可以拿到节点引用
 * - svg 相关标签自动用 SVG 命名空间，属性一律按 attribute 写
 */
export function h(tag, props, ...children) {
  if (props == null || isChild(props)) {
    if (props != null) children.unshift(props);
    props = null;
  }
  const el = SVG_TAGS.has(tag.toLowerCase())
    ? document.createElementNS(SVG_NS, tag.toLowerCase())
    : document.createElement(tag);
  if (!props) {
    append(el, children);
    return el;
  }
  applyProps(el, props);
  append(el, children);
  // select 的 value 要等 option 就位后才生效
  if (el.tagName === 'SELECT' && 'value' in props) setProp(el, 'value', props.value);
  return el;
}

function applyProps(el, props) {
  for (const key in props) setProp(el, key, props[key]);
}

/** 更新已有元素的属性；事件监听会被替换而不是叠加 */
export function patch(el, props) {
  for (const key in props) {
    const value = props[key];
    if (key === 'class' || key === 'className') {
      const cls = value ?? '';
      const current = el.namespaceURI === SVG_NS ? el.getAttribute('class') ?? '' : el.className;
      if (current !== cls) setProp(el, 'class', cls);
    } else if (key === 'text') {
      const text = String(value ?? '');
      if (el.textContent !== text) el.textContent = text;
    } else if (key === 'style' && value && typeof value === 'object') {
      Object.assign(el.style, value);
    } else {
      setProp(el, key, value);
    }
  }
  return el;
}

export function text(value) {
  return document.createTextNode(String(value ?? ''));
}

export function frag(...children) {
  const fragment = document.createDocumentFragment();
  append(fragment, children);
  return fragment;
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

/**
 * 按 key 复用子节点：parent 里只放被管理的节点，不要混入其它元素。
 * 节点上会挂一个 _key，用来在前后两次渲染之间对上号。
 * update 对新建的节点也会执行一次，所以 create 里只负责搭结构，填内容统一写在 update 里。
 */
export function reconcile(parent, items, { key = (item) => item.id, create, update = () => {} } = {}) {
  const old = new Map();
  for (const node of parent.children) {
    if (node._key !== undefined) old.set(node._key, node);
  }
  const keep = new Set();
  const nodes = new Array(items.length);
  items.forEach((item, index) => {
    const itemKey = key(item);
    let node = old.get(itemKey);
    if (node) {
      keep.add(itemKey);
    } else {
      node = create(item, index);
      node._key = itemKey;
    }
    update(node, item, index);
    nodes[index] = node;
  });
  for (const [itemKey, node] of old) {
    if (!keep.has(itemKey)) node.remove();
  }
  nodes.forEach((node, index) => {
    if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] ?? null);
  });
}

/** 事件委托：返回取消函数 */
export function delegate(root, type, selector, handler) {
  const fn = (event) => {
    const target = event.target instanceof Element ? event.target.closest(selector) : null;
    if (target && root.contains(target)) handler(event, target);
  };
  root.addEventListener(type, fn);
  return () => root.removeEventListener(type, fn);
}

export function on(el, type, handler, options) {
  el.addEventListener(type, handler, options);
  return () => el.removeEventListener(type, handler, options);
}

/** 焦点是否在输入框 / 可编辑区域里 */
export function isTyping(target = document.activeElement) {
  if (!(target instanceof Element)) return false;
  if (target.isContentEditable) return true;
  return !!target.closest('input, textarea, select');
}

/** 让 textarea 跟着内容长高 */
export function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.max(el.scrollHeight, parseInt(getComputedStyle(el).minHeight, 10) || 0)}px`;
}

/** 把 keydown 的物理键位归一化：KeyK → k，Digit1 → 1 */
export function normalizeKey(event) {
  const { code, key } = event;
  if (code?.startsWith('Key')) return code.slice(3).toLowerCase();
  if (code?.startsWith('Digit')) return code.slice(5);
  const named = { Slash: '/', Comma: ',', Period: '.', Space: ' ', Equal: '=', Minus: '-', Quote: "'" };
  if (named[code]) return named[code];
  return (key || '').toLowerCase();
}

export function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** 复制文本到剪贴板，失败时返回 false */
export async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** 触发浏览器下载 */
export function download(filename, content, type = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 元素在容器里不可见时才滚动 */
export function scrollIntoViewIfNeeded(el, container, behavior = 'smooth') {
  if (!el || !container) return;
  const elRect = el.getBoundingClientRect();
  const box = container.getBoundingClientRect();
  if (elRect.top < box.top) container.scrollBy({ top: elRect.top - box.top - 12, behavior });
  else if (elRect.bottom > box.bottom) {
    container.scrollBy({ top: elRect.bottom - box.bottom + 12, behavior });
  }
}
