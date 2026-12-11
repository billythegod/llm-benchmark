/* 可复用组件：复选框、标签片、任务/待办行、拖拽排序 */
import { h, $, esc, today, humanDate, diffDays } from './util.js';
import { icon } from './icons.js';

const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>';

export function checkbox(on, onToggle, { round = false, label = '' } = {}) {
  const el = h('button', {
    class: `cb${on ? ' on' : ''}${round ? ' round' : ''}`,
    type: 'button',
    'aria-pressed': on ? 'true' : 'false',
    'aria-label': label || (on ? '标记未完成' : '标记完成'),
    html: on ? CHECK_SVG : '',
    onclick: (e) => { e.stopPropagation(); onToggle?.(); },
  });
  return el;
}

export function prioChip(p) {
  if (!p) return null;
  const map = { 3: ['高', 'p3'], 2: ['中', 'p2'], 1: ['低', 'p1'] };
  const [label, cls] = map[p] || ['', 'p1'];
  return h('span', { class: `prio ${cls}`, title: `优先级：${label}` },
    icon('flag'), label);
}

export function dueChip(due, { done = false } = {}) {
  if (!due) return null;
  const t = today();
  const d = diffDays(due, t);
  let cls = 'due';
  if (!done) {
    if (d < 0) cls += ' over';
    else if (d <= 1) cls += ' soon';
  }
  return h('span', { class: `chip ${cls}`, title: `截止 ${due}` },
    icon('calendar'), done ? due.slice(5) : humanDate(due));
}

export function projectChip(name) {
  if (!name) return null;
  return h('span', { class: 'chip proj', title: `项目：${name}` }, icon('folder'), name);
}

export function tagChips(tags, onPick) {
  return (tags || []).map((t) => h('button', {
    class: 'chip tag', title: `标签 #${t}`,
    onclick: (e) => { e.stopPropagation(); onPick?.(t); },
  }, '#', t));
}

export function repeatChip(rule) {
  if (!rule) return null;
  const map = { daily: '每天', weekdays: '工作日', weekly: '每周', monthly: '每月' };
  return h('span', { class: 'chip', title: `重复：${map[rule]}` }, icon('repeat'), map[rule] || rule);
}

/* ------------------------------ 拖拽排序 ------------------------------ */

/**
 * 为容器启用拖拽排序
 * @param {HTMLElement} container
 * @param {{item:string, onDrop:(ids:string[])=>void, disabled?:boolean}} opts
 */
export function dragSort(container, opts) {
  let dragging = null;

  container.addEventListener('dragstart', (e) => {
    const row = e.target.closest(opts.item);
    if (!row || opts.disabled?.()) return;
    dragging = row;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', row.dataset.id || ''); } catch {}
  });

  container.addEventListener('dragend', () => {
    dragging?.classList.remove('dragging');
    dragging = null;
    container.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
  });

  container.addEventListener('dragover', (e) => {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const row = e.target.closest(opts.item);
    container.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    if (!row || row === dragging) return;
    const r = row.getBoundingClientRect();
    row.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
  });

  container.addEventListener('drop', (e) => {
    if (!dragging) return;
    e.preventDefault();
    const target = e.target.closest(opts.item);
    const ids = Array.from(container.querySelectorAll(opts.item)).map((n) => n.dataset.id).filter(Boolean);
    if (target && target !== dragging) {
      const r = target.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      const from = ids.indexOf(dragging.dataset.id);
      ids.splice(from, 1);
      let to = ids.indexOf(target.dataset.id);
      if (!before) to += 1;
      ids.splice(to, 0, dragging.dataset.id);
    }
    dragging.classList.remove('dragging');
    container.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    dragging = null;
    opts.onDrop(ids);
  });
}

/** 使元素可拖拽 */
export function draggable(el) {
  el.draggable = true;
  return el;
}

/* --------------------------- 空状态 / 加载 --------------------------- */

export function emptyState(iconName, text, hint) {
  return h('div', { class: 'empty' },
    icon(iconName),
    h('p', {}, text),
    hint ? h('p', { style: { fontSize: '11.5px', opacity: '.8' } }, hint) : null
  );
}

export function sectionHead(title, count, actions = []) {
  return h('div', { class: 'section-head' },
    h('h2', {}, title),
    count !== null && count !== undefined ? h('span', { class: 'n' }, String(count)) : null,
    h('span', { class: 'spacer' }),
    ...actions
  );
}