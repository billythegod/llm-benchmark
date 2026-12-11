// 日期选择：锚定在按钮旁的日历气泡，以及一个显示相对日期的"日期字段"按钮。
//
//   openDatePicker({ anchor, value, onSelect })  选择或清除后回调 onSelect('YYYY-MM-DD' | null) 并关闭
//   dateField({ value, onChange, placeholder })  → { el, set(value) }
import { h, on } from './dom.js';
import { icon } from './icons.js';
import { addDays, diffDays, dueInfo, fromKey, isValidKey, relDate, startOfWeek, toKey, weekday, WEEKDAY_SHORT } from './dates.js';
import { openPopover } from './popover.js';
import { getState } from './store.js';
import { cx } from './util.js';

const todayKey = () => getState().today || toKey();

export function openDatePicker({ anchor, value = null, onSelect, placement = 'bottom-start', allowClear = true } = {}) {
  const today = todayKey();
  let selected = isValidKey(value) ? value : null;
  let cursor = selected ?? today;
  const start = fromKey(cursor);
  let year = start.getFullYear();
  let month = start.getMonth();

  const title = h('button', { class: 'dp-title', type: 'button', 'aria-label': '回到今天', onClick: () => go(today) });
  const grid = h('div', { class: 'dp-grid', role: 'grid', 'aria-label': '选择日期' });
  const head = h(
    'div',
    { class: 'dp-head' },
    h('button', { class: 'dp-nav', type: 'button', 'aria-label': '上个月', onClick: () => shift(-1) }, icon('chevron-left', { size: 16 })),
    title,
    h('button', { class: 'dp-nav', type: 'button', 'aria-label': '下个月', onClick: () => shift(1) }, icon('chevron-right', { size: 16 })),
  );
  const weekStart = () => getState().settings.weekStart ?? 1;
  const weekRow = h('div', { class: 'dp-week', 'aria-hidden': 'true' });
  const quick = h('div', { class: 'dp-quick' });
  const el = h('div', { class: 'dp' }, head, weekRow, grid, quick);

  function go(key) {
    const date = fromKey(key);
    year = date.getFullYear();
    month = date.getMonth();
    cursor = key;
    render();
  }

  function shift(delta) {
    const date = new Date(year, month + delta, 1);
    year = date.getFullYear();
    month = date.getMonth();
    render();
  }

  function pick(key) {
    selected = key;
    onSelect?.(key);
    popover.close();
  }

  function render() {
    const now = todayKey();
    const startOfWeekDay = weekStart();
    title.textContent = `${year}年${month + 1}月`;
    weekRow.replaceChildren(...Array.from({ length: 7 }, (_, index) => h('span', {}, WEEKDAY_SHORT[(startOfWeekDay + index - 1 + 7) % 7])));

    // 从本月第一周的头一格画到月末那一周的最后一格（可能是 4、5 或 6 行）
    const first = startOfWeek(toKey(new Date(year, month, 1)), startOfWeekDay);
    const last = toKey(new Date(year, month + 1, 0));
    const startIso = startOfWeekDay === 0 ? 7 : startOfWeekDay;
    const total = diffDays(last, first) + 1 + (6 - ((weekday(last) - startIso + 7) % 7));
    const cells = [];
    for (let index = 0; index < total; index += 1) {
      const key = addDays(first, index);
      const inMonth = fromKey(key).getMonth() === month;
      cells.push(
        h(
          'button',
          {
            type: 'button',
            class: cx('dp-day', !inMonth && 'is-other', key === now && 'is-today', key === selected && 'is-selected', key === cursor && 'is-cursor'),
            role: 'gridcell',
            'aria-label': `${key}${key === now ? '，今天' : ''}${key === selected ? '，已选' : ''}`,
            'aria-selected': key === selected ? 'true' : 'false',
            'data-key': key,
            onClick: () => pick(key),
          },
          String(fromKey(key).getDate()),
        ),
      );
    }
    grid.replaceChildren(...cells);

    const saturday = addDays(startOfWeek(now, 1), 5);
    const options = [
      { label: '今天', key: now },
      { label: '明天', key: addDays(now, 1) },
      { label: '周末', key: saturday >= now ? saturday : addDays(saturday, 7) },
      { label: '下周一', key: addDays(startOfWeek(addDays(now, 7), 1), 0) },
    ];
    quick.replaceChildren(
      ...options.map((option) =>
        h('button', { class: cx('chip', 'chip-sm', option.key === selected && 'on'), type: 'button', onClick: () => pick(option.key) }, option.label),
      ),
      selected && allowClear ? h('button', { class: 'chip chip-sm dp-clear', type: 'button', onClick: () => pick(null) }, '清除') : null,
    );
  }

  const offs = [
    on(el, 'keydown', (event) => {
      const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
      if (event.key in moves) {
        event.preventDefault();
        go(addDays(cursor, moves[event.key]));
      } else if (event.key === 'Enter' && cursor) {
        event.preventDefault();
        pick(cursor);
      }
    }),
  ];

  const popover = openPopover({
    anchor,
    placement,
    className: 'popover-datepicker',
    content: el,
    focus: true,
    maxHeight: 420,
    minWidth: 272,
    onClose: () => {
      for (const off of offs) off();
    },
  });
  render();
  return { close: popover.close, el: popover.el };
}

/** 日期字段按钮：有值时显示"明天 / 周五 / 11月30日"，按到期情况着色；右侧的 × 只清除、不打开日历 */
export function dateField({ value = null, onChange, placeholder = '添加日期', showClear = true, compact = false } = {}) {
  const text = h('span', { class: 'date-field-text' });
  const clear = h('button', { class: 'date-field-clear', type: 'button', 'aria-label': '清除日期', onClick: (event) => { event.stopPropagation(); onChange?.(null); } }, icon('x', { size: 12 }));
  const button = h(
    'button',
    {
      type: 'button',
      class: cx('date-field', compact && 'date-field-compact'),
      onClick: () => openDatePicker({ anchor: button, value: current, onSelect: (key) => key != null && onChange?.(key) }),
    },
    icon('calendar', { size: compact ? 13 : 14 }),
    text,
    clear,
  );
  let current = isValidKey(value) ? value : null;

  function paint() {
    const info = dueInfo(current, todayKey());
    button.dataset.tone = current ? info.tone : 'none';
    text.textContent = current ? relDate(current, todayKey()) : placeholder;
    button.title = current ? current : placeholder;
    button.setAttribute('aria-label', current ? `到期日 ${current}` : placeholder);
    clear.classList.toggle('hidden', !(current && showClear));
  }

  paint();
  return {
    el: button,
    get value() {
      return current;
    },
    set(key) {
      current = isValidKey(key) ? key : null;
      paint();
    },
  };
}
