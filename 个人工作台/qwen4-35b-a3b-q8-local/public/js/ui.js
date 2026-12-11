/* 通用 UI 原语：toast / 模态框 / 确认框 / 下拉菜单 */
import { h, $, esc } from './util.js';
import { icon } from './icons.js';

/* -------------------------------- toast -------------------------------- */

const toastHost = () => $('#toastHost');

export function toast(message, { actionLabel, onAction, type = 'info', duration = 3600 } = {}) {
  const host = toastHost();
  const el = h('div', { class: `toast${type === 'error' ? ' err' : ''}` },
    h('span', { class: 'dot' }),
    h('span', {}, message),
    actionLabel ? h('button', {
      onclick: () => { onAction?.(); close(); },
    }, actionLabel) : null
  );
  host.append(el);
  let timer = setTimeout(close, duration);
  function close() {
    clearTimeout(timer);
    el.classList.add('out');
    setTimeout(() => el.remove(), 180);
  }
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => { timer = setTimeout(close, 1600); });
  return close;
}

export const confirmToast = (msg, onUndo) => toast(msg, { actionLabel: '撤销', onAction: onUndo });

/* -------------------------------- modal -------------------------------- */

const modalOverlay = () => $('#modalOverlay');
let modalCleanup = null;

export function closeModal() {
  const ov = modalOverlay();
  if (ov.hidden) return;
  ov.hidden = true;
  $('#modal').innerHTML = '';
  modalCleanup?.();
  modalCleanup = null;
}

/**
 * @param {{title?:string, desc?:string, body?:HTMLElement, fields?:Array,
 *          confirmText?:string, cancelText?:string, danger?:boolean, wide?:boolean,
 *          onConfirm?:(form:HTMLFormElement)=>any, initial?:Object}} opts
 */
export function openModal(opts = {}) {
  const ov = modalOverlay();
  const box = $('#modal');
  box.className = 'modal' + (opts.wide ? ' wide' : '');
  box.innerHTML = '';

  const form = h('form', { onsubmit: (e) => e.preventDefault() });
  const bodyEl = h('div', { class: 'modal-body' });

  if (opts.title) bodyEl.append(h('div', { class: 'modal-head', style: { padding: '0' } },
    h('h3', {}, opts.title),
    opts.desc ? h('p', {}, opts.desc) : null
  ));
  if (opts.body) bodyEl.append(opts.body);
  if (opts.fields) for (const f of opts.fields) bodyEl.append(renderField(f, opts.initial || {}));

  const cancelBtn = h('button', { class: 'btn ghost', type: 'button', onclick: closeModal }, opts.cancelText || '取消');
  const okBtn = h('button', {
    class: 'btn ' + (opts.danger ? 'danger' : 'primary'),
    type: 'submit',
  }, opts.confirmText || '确定');

  form.append(bodyEl, h('div', { class: 'modal-foot' }, cancelBtn, okBtn));
  box.append(form);
  ov.hidden = false;

  const submit = async () => {
    try {
      okBtn.disabled = true;
      const r = await opts.onConfirm?.(form);
      if (r !== false) closeModal();
    } catch (err) {
      toast(err.message || '操作失败', { type: 'error' });
    } finally {
      okBtn.disabled = false;
    }
  };
  form.addEventListener('submit', submit);

  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeModal(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
  };
  document.addEventListener('keydown', onKey);
  modalCleanup = () => document.removeEventListener('keydown', onKey);

  setTimeout(() => {
    const first = box.querySelector('input:not([type=hidden]), textarea, select');
    (first || okBtn).focus();
    if (first?.select) first.select();
  }, 30);

  return { form, close: closeModal };
}

function renderField(f, initial) {
  const val = initial[f.key] ?? f.value ?? '';
  let input;
  if (f.type === 'textarea') {
    input = h('textarea', { class: 'md-edit', rows: f.rows || 4, placeholder: f.placeholder || '' }, val);
  } else if (f.type === 'select') {
    input = h('select', { class: 'field' },
      ...(f.options || []).map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const l = typeof o === 'string' ? o : o.label;
        return h('option', { value: v, selected: String(v) === String(val) }, l);
      })
    );
  } else {
    input = h('input', {
      class: 'field', type: f.type || 'text', value: val,
      placeholder: f.placeholder || '', list: f.list || null, step: f.step || null,
    });
  }
  input.name = f.key;
  const wrap = f.type === 'textarea' ? input : h('', {}, input);
  return h('div', {}, f.label ? h('label', { class: 'fl' }, f.label) : null, wrap);
}

export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    out[el.name] = el.value;
  }
  return out;
}

export function confirmDialog({ title, desc, confirmText = '确定', danger = false }) {
  return new Promise((resolve) => {
    openModal({
      title, desc, confirmText, danger,
      onConfirm: () => { resolve(true); },
      cancelText: '取消',
    });
    const obs = new MutationObserver(() => {
      if ($('#modalOverlay').hidden) { obs.disconnect(); resolve(false); }
    });
    obs.observe($('#modalOverlay'), { attributes: true, attributeFilter: ['hidden'] });
  });
}

/* ------------------------------ 下拉菜单 ------------------------------ */

export function openMenu(anchor, items) {
  closeMenu();
  const rect = anchor.getBoundingClientRect();
  const menu = h('div', {
    class: 'menu card',
    style: {
      position: 'fixed', zIndex: '300', minWidth: '170px', padding: '5px',
      left: `${Math.min(rect.left, window.innerWidth - 200)}px`,
      top: `${rect.bottom + 6}px`,
    },
  }, ...items.filter(Boolean).map((it) => {
    if (it === '-') return h('div', { class: 'menu-sep' });
    return h('button', {
      class: 'menu-item' + (it.danger ? ' danger' : ''),
      onclick: () => { closeMenu(); it.onClick?.(); },
    }, icon(it.icon || 'dots'), h('span', { style: { flex: '1' } }, it.label), it.hint ? h('kbd', {}, it.hint) : null);
  }));
  document.body.append(menu);
  // 上方空间不足则向上弹出
  requestAnimationFrame(() => {
    const r = menu.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8) menu.style.top = `${Math.max(8, rect.top - r.height - 6)}px`;
  });
  const off = (e) => { if (!menu.contains(e.target)) { closeMenu(); document.removeEventListener('mousedown', off, true); } };
  setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  menu._off = off;
}

export function closeMenu() {
  document.querySelectorAll('.menu').forEach((m) => {
    if (m._off) document.removeEventListener('mousedown', m._off, true);
    m.remove();
  });
}