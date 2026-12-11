// Small DOM helpers. Strings are always inserted as text nodes, never parsed as HTML.

const PROPERTY_KEYS = new Set(['value', 'checked', 'disabled', 'selected', 'readOnly', 'indeterminate']);

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** h('button', { class: 'btn', onclick }, 'Save') */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  applyProps(el, props);
  append(el, children);
  return el;
}

function applyProps(el, props) {
  if (!props) return;
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') Object.assign(el.style, value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (PROPERTY_KEYS.has(key)) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
}

export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || typeof child === 'boolean') continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function svgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

/**
 * Rebuilds `container` with `build()` and keeps keyboard focus where it was.
 * Elements with a data-focus-key keep their focus, text value and caret position.
 */
export function rebuild(container, build) {
  const active = document.activeElement;
  let restore = null;
  if (active && container.contains(active) && active.dataset && active.dataset.focusKey) {
    const isText = active.tagName === 'INPUT' || active.tagName === 'TEXTAREA';
    restore = {
      key: active.dataset.focusKey,
      value: isText ? active.value : null,
      start: isText ? active.selectionStart : null,
      end: isText ? active.selectionEnd : null,
    };
  }

  build();

  if (!restore) return;
  const target = [...container.querySelectorAll('[data-focus-key]')].find(
    (el) => el.dataset.focusKey === restore.key,
  );
  if (!target) return;
  if (restore.value !== null) target.value = restore.value;
  target.focus({ preventScroll: true });
  if (restore.start !== null && typeof target.setSelectionRange === 'function') {
    try {
      target.setSelectionRange(restore.start, restore.end);
    } catch {
      // Some input types do not support selection; the focus is still restored.
    }
  }
}

export function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}
