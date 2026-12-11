// Toasts, modal dialogs and the overlay stack. Escape closes the top-most overlay.

import { h } from './dom.js';
import { icon } from './icons.js';

const overlays = [];
let sequence = 0;

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || overlays.length === 0) return;
  const top = overlays[overlays.length - 1];
  event.preventDefault();
  top.close();
});

/** Registers an overlay (drawer, dialog, palette). Returns a function that unregisters it. */
export function registerOverlay(entry) {
  overlays.push(entry);
  return () => {
    const index = overlays.indexOf(entry);
    if (index !== -1) overlays.splice(index, 1);
  };
}

export function hasOverlay() {
  return overlays.length > 0;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function openModal({ title, body, footer = [], size = 'md', onClose, initialFocus }) {
  const previouslyFocused = document.activeElement;
  const titleId = `modal-title-${++sequence}`;
  let closed = false;
  let unregister = () => {};

  const close = () => {
    if (closed) return;
    closed = true;
    unregister();
    backdrop.remove();
    if (previouslyFocused && previouslyFocused.isConnected) previouslyFocused.focus({ preventScroll: true });
    onClose?.();
  };

  const panel = h(
    'div',
    { class: `modal modal-${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h(
      'header',
      { class: 'modal-header' },
      h('h2', { class: 'modal-title', id: titleId }, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭', onclick: close }, icon('x')),
    ),
    h('div', { class: 'modal-body' }, body),
    footer.length ? h('footer', { class: 'modal-footer' }, footer) : null,
  );

  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const items = [...panel.querySelectorAll(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const backdrop = h('div', { class: 'modal-backdrop' }, panel);
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) close();
  });

  document.body.append(backdrop);
  unregister = registerOverlay({ close });
  requestAnimationFrame(() => backdrop.classList.add('is-open'));

  const focusTarget = initialFocus ?? panel.querySelector(FOCUSABLE);
  focusTarget?.focus({ preventScroll: true });

  return { close, panel };
}

/** Resolves true when the user confirms, false when they cancel or close the dialog. */
export function confirmDialog({ title, message, confirmLabel = '确定', cancelLabel = '取消', danger = false }) {
  return new Promise((resolve) => {
    let confirmed = false;
    const cancelButton = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => modal.close() }, cancelLabel);
    const confirmButton = h(
      'button',
      {
        class: danger ? 'btn btn-danger' : 'btn btn-primary',
        type: 'button',
        onclick: () => {
          confirmed = true;
          modal.close();
        },
      },
      confirmLabel,
    );
    const modal = openModal({
      title,
      size: 'sm',
      body: h('p', { class: 'modal-message' }, message),
      footer: [cancelButton, confirmButton],
      initialFocus: danger ? cancelButton : confirmButton,
      onClose: () => resolve(confirmed),
    });
  });
}

let toastRegion = null;

export function toast(message, { tone = 'default', duration = 2800 } = {}) {
  if (!toastRegion) {
    toastRegion = h('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastRegion);
  }
  const el = h('div', { class: `toast toast-${tone}` }, h('span', null, message));
  toastRegion.append(el);
  requestAnimationFrame(() => el.classList.add('is-visible'));
  setTimeout(() => {
    el.classList.remove('is-visible');
    setTimeout(() => el.remove(), 250);
  }, duration);
}

/** Shows API error messages (written for users). Other errors get the fallback text and go to the console. */
export function reportError(err, fallback = '操作失败，请重试。') {
  const isApiError = err?.name === 'ApiError';
  if (!isApiError) console.error(err);
  toast(isApiError && err.message ? err.message : fallback, { tone: 'error', duration: 4200 });
}
