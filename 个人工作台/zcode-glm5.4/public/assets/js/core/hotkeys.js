// 全局快捷键。统一在 document 上监听，按注册顺序匹配，命中一个就停。
// when: 'notyping'（默认，焦点在输入框里时不触发）| 'always' | (event) => boolean
import { isTyping, normalizeKey } from './dom.js';

export const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

const bindings = [];
let attached = false;

function onKeyDown(event) {
  if (event.defaultPrevented) return;
  const command = IS_MAC ? event.metaKey : event.ctrlKey;
  const other = IS_MAC ? event.ctrlKey : event.metaKey;
  for (const binding of bindings) {
    if (command !== Boolean(binding.mod)) continue;
    if (Boolean(binding.shift) !== event.shiftKey) continue;
    if (Boolean(binding.alt) !== event.altKey) continue;
    if (other && !binding.ctrl) continue;
    if (binding.when === 'notyping' && isTyping(event.target)) continue;
    if (typeof binding.when === 'function' && !binding.when(event)) continue;
    if (normalizeKey(event) !== binding.key) continue;
    const handled = binding.handler(event);
    if (handled === false) continue;
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
}

/**
 * 注册快捷键。key 用物理键位字母：'k'、'1'、'/'、'Escape'、'Enter'。
 * mod 在 Mac 上是 ⌘，其它系统上是 Ctrl。
 */
export function addHotkey(binding) {
  bindings.push(binding);
  if (!attached) {
    attached = true;
    document.addEventListener('keydown', onKeyDown);
  }
  return () => {
    const index = bindings.indexOf(binding);
    if (index >= 0) bindings.splice(index, 1);
  };
}

/** '⌘K' / '⇧/' / 'Esc' 这样的展示文字；单字母统一大写，和说明文档一致 */
export function hotkeyLabel({ key, mod, shift, alt, ctrl } = {}) {
  const parts = [];
  if (mod || ctrl) parts.push(IS_MAC ? '⌘' : 'Ctrl');
  if (alt) parts.push(IS_MAC ? '⌥' : 'Alt');
  if (shift && key.length === 1) parts.push('⇧');
  const label = { Escape: 'Esc', Enter: '↵', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ' ': 'Space' }[key] ?? key;
  const shown = label.length === 1 ? label.toUpperCase() : label;
  parts.push(shift && key.length > 1 ? `Shift+${shown}` : shown);
  return parts.join(IS_MAC ? '' : '+');
}

/** 已注册且带有 description 的快捷键，供帮助面板展示 */
export function listHotkeys() {
  return bindings.filter((binding) => binding.description);
}
