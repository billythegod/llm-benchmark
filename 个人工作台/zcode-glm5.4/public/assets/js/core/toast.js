// 轻提示：屏幕底部居中堆叠，可带一个操作按钮（常用于"撤销"）。
import { h } from './dom.js';
import { icon } from './icons.js';

const TYPE_ICON = { success: 'circle-check', error: 'circle-x', warning: 'alert-circle', info: 'info' };
const live = new Map();

function show(message, { type = 'info', duration, action = null, key = null } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return { close() {} };
  // 同 key 的提示只保留一条，避免连续操作时堆一屏
  if (key && live.has(key)) live.get(key).close(true);

  const stay = duration === 0;
  const ttl = stay ? 0 : duration ?? (type === 'error' ? 5600 : 3200);
  let timer = null;
  const toast = h(
    'div',
    { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(TYPE_ICON[type] ?? 'info', { size: 17 }),
    h('div', { class: 'toast-msg' }, message),
    action
      ? h(
          'button',
          {
            type: 'button',
            class: 'toast-action',
            onClick: () => {
              close();
              action.onClick?.();
            },
          },
          action.label,
        )
      : null,
    stay ? null : h('button', { type: 'button', class: 'toast-close', 'aria-label': '关闭', onClick: () => close() }, icon('x', { size: 14 })),
  );

  const arm = () => {
    clearTimeout(timer);
    if (ttl > 0) timer = setTimeout(() => close(), ttl);
  };
  const close = (immediate = false) => {
    clearTimeout(timer);
    if (key && live.get(key) === handle) live.delete(key);
    if (immediate) {
      toast.remove();
      return;
    }
    toast.classList.add('toast-leaving');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
    setTimeout(() => toast.remove(), 400);
  };

  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', arm);
  root.appendChild(toast);
  arm();
  const handle = { el: toast, close };
  if (key) live.set(key, handle);
  return handle;
}

export function showToast(message, options) {
  return show(message, options);
}

export const toast = {
  show,
  info: (message, options) => show(message, { ...options, type: 'info' }),
  success: (message, options) => show(message, { ...options, type: 'success' }),
  warning: (message, options) => show(message, { ...options, type: 'warning' }),
  error: (message, options) => show(message, { ...options, type: 'error' }),
  /** 删除后的"可撤销"提示：默认停留 5 秒 */
  undo: (message, onUndo, { duration = 5000, label = '撤销' } = {}) =>
    show(message, { type: 'info', duration, action: { label, onClick: onUndo } }),
};

/** 从错误对象里取出适合给人看的一句话 */
export function errorText(error) {
  return error?.message || '操作失败，请重试';
}
