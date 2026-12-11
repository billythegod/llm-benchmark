// 通用 UI 小组件：返回带 set() 方法的对象，方便在状态变化时就地更新而不是重建。
import { h, patch } from './dom.js';
import { dueInfo } from './dates.js';
import { icon } from './icons.js';
import { cx, clamp } from './util.js';

/** 圆形复选框。checkbox({ checked, onChange, label }) → { el, checked, set(value) } */
export function checkbox({ checked = false, onChange, label = '完成', size = 20, cls = '' } = {}) {
  const el = h(
    'button',
    { type: 'button', class: cx('checkbox', cls), role: 'checkbox', 'aria-checked': String(Boolean(checked)), 'aria-label': label },
    h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M20 6 9 17l-5-5' })),
  );
  if (size !== 20) {
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
  }
  // 复选框通常放在可点击的行里：点击只切换自己，不触发行的打开
  el.addEventListener('click', (event) => {
    event.stopPropagation();
    onChange?.(el.getAttribute('aria-checked') !== 'true');
  });
  return {
    el,
    get checked() {
      return el.getAttribute('aria-checked') === 'true';
    },
    set(value) {
      el.setAttribute('aria-checked', String(Boolean(value)));
    },
  };
}

/** 纯图标按钮。iconButton('trash', { label: '删除', onClick, tip: '删除', size: 'sm' }) */
export function iconButton(name, { label, onClick, tip = null, pos = null, size = 'md', cls = '', disabled = false } = {}) {
  return h(
    'button',
    {
      type: 'button',
      class: cx('btn btn-ghost btn-icon', size === 'sm' && 'btn-sm', size === 'xs' && 'btn-xs', cls),
      'aria-label': label,
      'data-tip': tip,
      'data-tip-pos': pos,
      disabled,
      onClick,
    },
    icon(name, { size: size === 'md' ? 17 : size === 'sm' ? 15 : 13 }),
  );
}

export function button(label, { icon: iconName = null, kind = '', size = '', cls = '', onClick, ...rest } = {}) {
  return h(
    'button',
    { type: 'button', class: cx('btn', kind && `btn-${kind}`, size && `btn-${size}`, cls), onClick, ...rest },
    iconName ? icon(iconName, { size: 16 }) : null,
    label,
  );
}

/** 细进度条。progressBar(0.4) → { el, set(ratio) } */
export function progressBar(ratio = 0, { tone = null, cls = '' } = {}) {
  const fill = h('i', { style: { width: `${clamp(ratio, 0, 1) * 100}%` } });
  if (tone) fill.style.background = tone;
  const el = h('div', { class: cx('progress', cls) }, fill);
  return {
    el,
    set(value) {
      fill.style.width = `${clamp(value, 0, 1) * 100}%`;
    },
  };
}

/** 圆环进度。progressRing(0.6, { size: 56 }) → { el, set(ratio) } */
export function progressRing(ratio = 0, { size = 48, stroke = 4, color = 'var(--accent)', cls = '' } = {}) {
  const radius = (size - stroke) / 2;
  const half = size / 2;
  const circumference = 2 * Math.PI * radius;
  const bar = h('circle', {
    cx: half,
    cy: half,
    r: radius,
    fill: 'none',
    stroke: color,
    'stroke-width': stroke,
    'stroke-linecap': 'round',
    strokeDasharray: circumference,
    transform: `rotate(-90 ${half} ${half})`,
    style: { transition: 'stroke-dashoffset 0.5s var(--ease)' },
  });
  const el = h(
    'svg',
    { class: cx('ring', cls), viewBox: `0 0 ${size} ${size}`, width: size, height: size, 'aria-hidden': 'true' },
    h('circle', { cx: half, cy: half, r: radius, fill: 'none', stroke: 'var(--surface-3)', 'stroke-width': stroke }),
    bar,
  );
  const set = (value) => {
    bar.style.strokeDashoffset = String(circumference * (1 - clamp(value, 0, 1)));
  };
  set(ratio);
  return { el, set };
}

/** 空状态。emptyState({ icon, title, text, action: Node }) */
export function emptyState({ icon: name = 'inbox', title, text = '', action = null } = {}) {
  return h(
    'div',
    { class: 'empty' },
    name ? h('div', { class: 'empty-icon' }, icon(name, { size: 22 })) : null,
    title ? h('div', { class: 'empty-title' }, title) : null,
    text ? h('div', { class: 'empty-text' }, text) : null,
    action,
  );
}

/** 区块标题行：sectionHead({ title, icon, count, actions: [Node] }) */
export function sectionHead({ title, icon: name = null, count = null, actions = [], cls = '' } = {}) {
  const actionsBox = h('div', { class: 'section-actions' }, ...(Array.isArray(actions) ? actions : [actions]));
  const el = h(
    'div',
    { class: cx('section-head', cls) },
    h('div', { class: 'section-title' }, name ? icon(name, { size: 16 }) : null, title, count != null ? h('span', { class: 'section-count' }, String(count)) : null),
    actionsBox,
  );
  return {
    el,
    setCount(value) {
      const node = el.querySelector('.section-count');
      if (value == null) node?.remove();
      else if (node) node.textContent = String(value);
      else el.querySelector('.section-title')?.append(h('span', { class: 'section-count' }, String(value)));
    },
  };
}

/**
 * 页面容器。page({ title, sub, actions, narrow, flush }, ...children) → <main class="page">
 * flush: 不套 .page-inner，给需要自己撑满整页的视图用（比如三栏的笔记页）
 */
export function page({ title = null, sub = null, actions = null, narrow = false, flush = false, cls = '' } = {}, ...children) {
  const main = h('main', { class: cx('page', flush && 'page-flush', cls, 'page-enter') });
  if (flush) {
    main.append(...children);
    return main;
  }
  const inner = h('div', { class: cx('page-inner', narrow && 'narrow') });
  if (title != null || actions) {
    inner.append(
      h(
        'div',
        { class: 'page-head' },
        h('div', { class: 'grow' }, h('h1', { class: 'page-title' }, title), sub ? h('div', { class: 'page-sub' }, sub) : null),
        actions ? h('div', { class: 'page-actions' }, ...(Array.isArray(actions) ? actions : [actions])) : null,
      ),
    );
  }
  inner.append(...children);
  main.append(inner);
  return main;
}

/** 筛选片。chip({ label, icon, on, onClick }) → { el, set(on) } */
export function chip({ label, icon: name = null, on = false, onClick, title = null } = {}) {
  const el = h(
    'button',
    { type: 'button', class: cx('chip', on && 'on'), 'aria-pressed': String(Boolean(on)), onClick, title },
    name ? icon(name, { size: 14 }) : null,
    label,
  );
  return {
    el,
    set(value) {
      el.classList.toggle('on', Boolean(value));
      el.setAttribute('aria-pressed', String(Boolean(value)));
    },
  };
}

/** 分段控件。segmented({ options: [{ value, label, icon }], value, onChange }) → { el, set(value) } */
export function segmented({ options, value, onChange, ariaLabel = '切换视图' } = {}) {
  const el = h('div', { class: 'segmented', role: 'tablist', 'aria-label': ariaLabel });
  const draw = (current) => {
    el.replaceChildren(
      ...options.map((option) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: cx(option.value === current && 'on'),
            'aria-selected': String(option.value === current),
            'data-tip': option.tip ?? null,
            onClick: () => onChange?.(option.value),
          },
          option.icon ? icon(option.icon, { size: 15 }) : null,
          option.label,
        ),
      ),
    );
  };
  draw(value);
  return { el, set: draw };
}

/** 标签。tagEl('工作', { onClick }) */
export function tagEl(name, { onClick = null, title = null } = {}) {
  return h(
    'span',
    { class: cx('tag', !onClick && 'tag-static'), onClick, title: title ?? (onClick ? `筛选 #${name}` : null) },
    icon('hash', { size: 12 }),
    name,
  );
}

/** 项目可用的颜色键，对应 tokens.css 里的 --pc-* */
export const PROJECT_COLORS = ['blue', 'indigo', 'purple', 'pink', 'red', 'orange', 'amber', 'green', 'teal', 'slate'];

/** 项目色点。dot('blue') → 用 var(--pc-blue) */
export function dot(color, { lg = false, cls = '' } = {}) {
  return h('i', { class: cx('dot', lg && 'dot-lg', cls), style: { '--dot': `var(--pc-${color || 'slate'})` } });
}

export function kbd(text) {
  return h('kbd', { class: 'kbd' }, text);
}

/** 开关。switchEl({ checked, onChange, label }) → { el, checked, set } */
export function switchEl({ checked = false, onChange, label = '开关' } = {}) {
  const el = h('button', {
    type: 'button',
    class: 'switch',
    role: 'switch',
    'aria-checked': String(Boolean(checked)),
    'aria-label': label,
    onClick: () => onChange?.(el.getAttribute('aria-checked') !== 'true'),
  });
  return {
    el,
    get checked() {
      return el.getAttribute('aria-checked') === 'true';
    },
    set(value) {
      el.setAttribute('aria-checked', String(Boolean(value)));
    },
  };
}

/** 到期时间文字。dueLabel(dateKey | null) → <span class="due" data-tone="…"> */
export function dueLabel(key, today) {
  const info = dueInfo(key, today);
  if (!key) return null;
  return h('span', { class: 'due', 'data-tone': info.tone, title: key }, icon('calendar', { size: 13 }), info.text);
}

/** 小节标题 + 可折叠内容 */
export function divider() {
  return h('div', { class: 'divider' });
}

/** 就地更新一段文字 */
export function setText(el, value) {
  patch(el, { text: value });
}
