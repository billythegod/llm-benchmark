// Tag editor: type a tag and press Enter or comma. Backspace on an empty field removes the last tag.

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

const MAX_TAGS = 20;
const MAX_LENGTH = 24;
let sequence = 0;

export function tagInput({ tags, suggestions = [], onChange, label = '标签', focusKey }) {
  let current = [...tags];
  const listId = `tag-options-${++sequence}`;

  const chips = h('div', { class: 'tag-chips' });
  const input = h('input', {
    type: 'text',
    class: 'tag-field',
    autocomplete: 'off',
    list: listId,
    'aria-label': label,
    'data-focus-key': focusKey,
    placeholder: current.length ? '' : '输入标签，按回车添加',
  });
  const options = h('datalist', { id: listId }, suggestions.map((name) => h('option', { value: name })));
  const root = h('div', { class: 'tag-input', onclick: () => input.focus() }, chips, input, options);

  const renderChips = () => {
    chips.replaceChildren(
      ...current.map((tag) =>
        h(
          'span',
          { class: 'tag tag-removable' },
          `#${tag}`,
          h(
            'button',
            {
              type: 'button',
              class: 'tag-remove',
              'aria-label': `移除标签 ${tag}`,
              onclick: (event) => {
                event.stopPropagation();
                commit(current.filter((item) => item !== tag));
              },
            },
            icon('x', 'icon icon-xs'),
          ),
        ),
      ),
    );
    input.placeholder = current.length ? '' : '输入标签，按回车添加';
  };

  const commit = (next) => {
    current = next;
    renderChips();
    onChange?.([...current]);
  };

  const addFromInput = () => {
    const value = input.value.trim().replace(/^#+/, '').trim().slice(0, MAX_LENGTH);
    input.value = '';
    if (!value || current.length >= MAX_TAGS) return;
    if (current.some((tag) => tag.toLowerCase() === value.toLowerCase())) return;
    commit([...current, value]);
  };

  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault();
      addFromInput();
    } else if (event.key === 'Backspace' && input.value === '' && current.length > 0) {
      commit(current.slice(0, -1));
    }
  });
  input.addEventListener('blur', addFromInput);

  renderChips();
  return root;
}
