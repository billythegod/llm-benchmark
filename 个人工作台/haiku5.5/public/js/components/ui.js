// Shared presentational components.

import { h, svgElement } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { PRIORITY_LABEL, STATUS_LABEL } from '../lib/domain.js';
import { dueInfo, monthDay } from '../lib/dates.js';

/** Round checkbox used for tasks and to-dos. Stops the click from reaching the row. */
export function checkCircle({ checked, label, onToggle, large = false, focusKey }) {
  return h(
    'button',
    {
      type: 'button',
      role: 'checkbox',
      class: `check${checked ? ' is-checked' : ''}${large ? ' check-lg' : ''}`,
      'aria-checked': String(checked),
      'aria-label': label,
      title: label,
      'data-focus-key': focusKey,
      onclick: (event) => {
        event.stopPropagation();
        onToggle(!checked);
      },
    },
    checked ? icon('check', 'icon check-icon') : null,
  );
}

export function segmented({ options, value, onChange, label }) {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  for (const option of options) {
    const active = option.value === value;
    group.append(
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          class: active ? 'is-active' : '',
          'aria-checked': String(active),
          onclick: () => {
            if (!active) onChange(option.value);
          },
        },
        option.icon ? icon(option.icon) : null,
        option.label,
      ),
    );
  }
  return group;
}

export function progressRing(percent, { size = 44, stroke = 4 } = {}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const svg = svgElement('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, class: 'ring' });
  const center = size / 2;
  svg.append(
    svgElement('circle', { class: 'ring-track', cx: center, cy: center, r: radius, 'stroke-width': stroke, fill: 'none' }),
    svgElement('circle', {
      class: 'ring-bar',
      cx: center,
      cy: center,
      r: radius,
      'stroke-width': stroke,
      fill: 'none',
      'stroke-linecap': 'round',
      'stroke-dasharray': circumference,
      'stroke-dashoffset': circumference * (1 - Math.min(100, Math.max(0, percent)) / 100),
      transform: `rotate(-90 ${center} ${center})`,
    }),
  );
  return svg;
}

export function progressBar(percent) {
  const value = Math.min(100, Math.max(0, percent));
  return h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': String(Math.round(value)), 'aria-valuemin': '0', 'aria-valuemax': '100' },
    h('div', { class: 'progress-fill', style: { width: `${value}%` } }),
  );
}

export function emptyState({ iconName = 'inbox', title, text, action = null }) {
  return h(
    'div',
    { class: 'empty' },
    h('div', { class: 'empty-icon' }, icon(iconName)),
    h('h3', { class: 'empty-title' }, title),
    text ? h('p', { class: 'empty-text' }, text) : null,
    action,
  );
}

export function iconButton({ iconName, label, onClick, className = '', active = false, focusKey }) {
  return h(
    'button',
    {
      type: 'button',
      class: `icon-btn${className ? ` ${className}` : ''}${active ? ' is-active' : ''}`,
      'aria-label': label,
      title: label,
      'data-focus-key': focusKey,
      onclick: onClick,
    },
    icon(iconName),
  );
}

export function priorityTag(priority) {
  if (!priority || priority === 'none') return null;
  return h('span', { class: `prio prio-${priority}`, title: `优先级：${PRIORITY_LABEL[priority]}` }, PRIORITY_LABEL[priority]);
}

export function statusPill(status) {
  return h('span', { class: `status-pill status-${status}` }, STATUS_LABEL[status]);
}

export function dueBadge(dueDate, today, done = false) {
  if (!dueDate) return null;
  const info = done ? { tone: 'done', label: monthDay(dueDate, today) } : dueInfo(dueDate, today);
  return h('span', { class: `due due-${info.tone}`, title: '截止日期' }, icon('clock', 'icon icon-xs'), info.label);
}

export function tagChip(tag) {
  return h('span', { class: 'tag' }, `#${tag}`);
}
