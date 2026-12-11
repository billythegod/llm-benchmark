/* 交互外壳：Toast、弹窗、确认框 */

import { esc, icon } from './util.js';

/* --------------------------------- Toast --------------------------------- */

let toastRoot = null;

function root() {
  if (!toastRoot) toastRoot = document.getElementById('toastRoot');
  return toastRoot;
}

export function toast(message, type = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast';
  const glyph = type === 'error' ? 'alert' : type === 'info' ? 'sparkles' : 'check';
  el.innerHTML = `${icon(glyph)}<span>${esc(message)}</span>`;
  if (type === 'error') el.style.background = 'var(--red)';
  root()?.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 240);
  }, type === 'error' ? 3200 : 1900);
}

/* --------------------------------- Modal --------------------------------- */

let activeModal = null;

export function closeModal() {
  if (!activeModal) return;
  const { backdrop, onClose } = activeModal;
  activeModal = null;
  backdrop.classList.add('out');
  document.removeEventListener('keydown', onKeydown);
  setTimeout(() => backdrop.remove(), 160);
  if (typeof onClose === 'function') onClose();
}

function onKeydown(e) {
  if (e.key === 'Escape' && activeModal) {
    e.stopPropagation();
    closeModal();
  }
}

export function openModal({ title, body, footer, size = '', onMount, onClose, dismissible = true }) {
  closeModal();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title || '对话框')}">
      <div class="modal-head">
        <h3>${esc(title || '')}</h3>
        <span class="spacer"></span>
        ${dismissible ? `<button class="icon-btn" data-close aria-label="关闭">${icon('x')}</button>` : ''}
      </div>
      <div class="modal-body"></div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;

  const bodyEl = backdrop.querySelector('.modal-body');
  if (body instanceof Node) bodyEl.appendChild(body);
  else bodyEl.innerHTML = body || '';

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop && dismissible) closeModal();
  });
  backdrop.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));

  document.getElementById('modalRoot').appendChild(backdrop);
  activeModal = { backdrop, onClose };
  document.addEventListener('keydown', onKeydown);

  const focusTarget = backdrop.querySelector('[autofocus]') || backdrop.querySelector('input:not([type=hidden]), textarea, button');
  if (focusTarget) setTimeout(() => focusTarget.focus(), 30);

  if (typeof onMount === 'function') onMount(backdrop, closeModal);
  return { backdrop, close: closeModal };
}

/* --------------------------------- 确认框 --------------------------------- */

export function confirmDialog({ title = '确认操作', message = '', confirmText = '确定', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const body = document.createElement('div');
    body.className = 'confirm-text';
    body.innerHTML = message;

    const footer = `
      <span class="spacer"></span>
      <button class="btn ghost" data-cancel>取消</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(confirmText)}</button>`;

    const { backdrop } = openModal({
      title,
      body,
      footer,
      size: 'narrow',
      onClose: () => finish(false),
      onMount: (el, close) => {
        el.querySelector('[data-cancel]').addEventListener('click', () => {
          finish(false);
          close();
        });
        el.querySelector('[data-ok]').addEventListener('click', () => {
          finish(true);
          close();
        });
      },
    });

    // 点击遮罩关闭时 onClose 会 resolve(false)
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });
  });
}

/* --------------------------------- 空状态 --------------------------------- */

export function emptyState(iconName, title, hint = '', action = '') {
  return `
    <div class="empty">
      <div class="empty-icon">${icon(iconName)}</div>
      <strong>${esc(title)}</strong>
      ${hint ? `<span>${esc(hint)}</span>` : ''}
      ${action}
    </div>`;
}

/* --------------------------------- 格式化 --------------------------------- */

export function projectChip(project) {
  if (!project) return '';
  return `<span class="proj"><i style="background:${esc(project.color)}"></i>${esc(project.name)}</span>`;
}

export function tagList(tags = []) {
  return tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');
}

export function priorityDot(priority) {
  const p = Math.min(4, Math.max(1, Number(priority) || 1));
  return `<span class="dot-prio p${p}" title="优先级 ${p}"></span>`;
}