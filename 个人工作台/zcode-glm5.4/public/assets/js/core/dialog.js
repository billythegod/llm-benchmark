// 模态对话框。Esc 关闭、点遮罩关闭（都由 core/overlay.js 统一处理），关闭后把焦点还给打开前的元素。
//
//   openDialog({ title, content, actions, width }) → { el, body, close }
//     actions: [{ label, kind: 'primary' | 'danger' | 'ghost' | 'default', onClick: ({ close }) => any }]
//     onClick 的返回值严格等于 false 时，对话框保持打开
//   confirmDialog({ title, message, danger })       → Promise<boolean>
//   promptDialog({ title, label, value, validate }) → Promise<string | null>
import { h } from './dom.js';
import { icon } from './icons.js';
import { pushOverlay, removeOverlay } from './overlay.js';
import { cx } from './util.js';

const KIND_CLASS = { primary: 'btn-primary', danger: 'btn-danger', ghost: 'btn-ghost', default: '' };
// 打开着的对话框：切换页面时由 app 统一关掉，免得上一页的对话框挡住下一页
const openDialogs = new Set();

export function closeAllDialogs() {
  for (const dialog of [...openDialogs]) dialog.close();
}

export function openDialog({ title = null, content = null, actions = null, width = 440, className = '', onClose = null } = {}) {
  const mount = document.getElementById('dialog-root') ?? document.body;
  const previousFocus = document.activeElement;
  let closed = false;

  const body = h('div', { class: 'dialog-body' });
  if (content != null) body.append(typeof content === 'string' ? h('div', {}, content) : content);

  const list = Array.isArray(actions) ? actions.filter(Boolean) : [];
  const foot = list.length
    ? h(
        'div',
        { class: 'dialog-foot' },
        ...list.map((action) =>
          h(
            'button',
            {
              type: 'button',
              class: cx('btn', KIND_CLASS[action.kind ?? 'default']),
              onClick: async () => {
                // 返回 false（或解析成 false 的 Promise）表示"别关"
                const keep = await action.onClick?.({ close, body, el: card });
                if (keep !== false) close();
              },
            },
            action.icon ? icon(action.icon, { size: 16 }) : null,
            action.label,
          ),
        ),
      )
    : null;

  const closeButton = h('button', { class: 'btn btn-ghost btn-icon btn-sm dialog-close', type: 'button', 'aria-label': '关闭', onClick: () => close() }, icon('x', { size: 16 }));
  const card = h(
    'div',
    {
      class: cx('dialog', className),
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': typeof title === 'string' ? title : '对话框',
      style: { maxWidth: `${width}px` },
    },
    title != null ? h('div', { class: 'dialog-head' }, h('div', { class: 'dialog-title' }, title), closeButton) : null,
    body,
    foot,
  );
  const backdrop = h('div', { class: 'dialog-backdrop' }, card);

  function close() {
    if (closed) return;
    closed = true;
    openDialogs.delete(handle);
    removeOverlay(entry);
    backdrop.classList.add('is-leaving');
    backdrop.addEventListener('animationend', () => backdrop.remove(), { once: true });
    setTimeout(() => backdrop.remove(), 320);
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
      previousFocus.focus({ preventScroll: true });
    }
  }

  const entry = pushOverlay({ el: card, onEscape: () => close(), onClose: () => onClose?.() });
  mount.append(backdrop);
  const handle = { el: card, body, close };
  openDialogs.add(handle);

  // 焦点：显式指定的 → 第一个输入框 → 对话框里的主按钮 → 最后一个操作按钮
  const target = body.querySelector('[autofocus]')
    ?? body.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])')
    ?? card.querySelector('.btn-primary')
    ?? foot?.querySelector('.btn:last-child');
  target?.focus?.({ preventScroll: true });

  return handle;
}

/** 确认框：resolve(true / false) */
export function confirmDialog({ title, message = '', confirmText = '确定', cancelText = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    let result = false;
    openDialog({
      title,
      width: 400,
      content: message ? h('div', { class: 'dialog-message' }, message) : null,
      actions: [
        { label: cancelText, kind: 'ghost', onClick: () => { result = false; } },
        { label: confirmText, kind: danger ? 'danger' : 'primary', onClick: () => { result = true; } },
      ],
      onClose: () => resolve(result),
    });
  });
}

/**
 * 单行输入框：resolve(输入的文字)，取消或关闭 resolve(null)。
 * validate(text) 返回错误提示文字，空串表示通过。
 */
export function promptDialog({ title, label = '', value = '', placeholder = '', confirmText = '确定', validate = null } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', { class: 'input', type: 'text', value, placeholder, autofocus: true, 'aria-label': label || title || '输入' });
    const error = h('div', { class: 'dialog-error hidden', role: 'alert' });
    const submit = () => {
      const text = input.value.trim();
      const problem = validate ? validate(text) : '';
      if (problem) {
        error.textContent = problem;
        error.classList.remove('hidden');
        input.focus();
        return false;
      }
      result = text;
      return true;
    };
    const dialog = openDialog({
      title,
      width: 420,
      content: h('div', { class: 'dialog-field' }, label ? h('label', { class: 'dialog-label' }, label) : null, input, error),
      actions: [
        { label: '取消', kind: 'ghost', onClick: () => { result = null; } },
        { label: confirmText, kind: 'primary', onClick: submit },
      ],
      onClose: () => resolve(result),
    });
    // 回车等同点"确定"；输入法选词时的回车不算
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      dialog.el.querySelector('.dialog-foot .btn:last-child')?.click();
    });
    input.addEventListener('input', () => error.classList.add('hidden'));
    if (value) input.select();
  });
}
