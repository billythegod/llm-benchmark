// 行内快速录入：列表顶部常驻的一行，回车创建，可以连续录入。
//
//   taskComposer({ projectId, placeholder, onCreated }) → { el, focus(), setValue(text), setDefaults({ projectId }) }
//
// 一行文字里可以直接带属性：#标签  !高  ^明天  @14:30  /项目
// 输入框下面那排提示可以点：点了就把对应的语法填进去，不想记语法也能用。
import { h } from '../../core/dom.js';
import { relDate } from '../../core/dates.js';
import { icon } from '../../core/icons.js';
import { add, getState, sel } from '../../core/store.js';
import { describeParts, parseQuick } from '../../core/parse.js';
import { menu } from '../../core/popover.js';
import { openDatePicker } from '../../core/datepicker.js';
import { promptDialog } from '../../core/dialog.js';
import { cx } from '../../core/util.js';

const TOKENS = {
  priority: /!\s*(?:高|中|低|[123])(?=\s|$)/,
  due: /\^\S+/,
  time: /@\d{1,2}:\d{2}(?=\s|$)/,
  project: /\s\/[^\s/，。！？、；：,.!?;:]+(?=\s|$)/,
};
const PRIORITY_TEXT = { none: '', high: '!高', medium: '!中', low: '!低' };
const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;

export function taskComposer(opts = {}) {
  const settings = { projectId: opts.projectId ?? null };
  const placeholder = opts.placeholder ?? '新建任务，回车保存';

  const input = h('input', {
    class: 'composer-input input-bare',
    type: 'text',
    placeholder,
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': placeholder,
  });
  const preview = h('div', { class: 'composer-preview', 'aria-hidden': 'true' });
  const dotEl = h('i', { class: 'dot composer-dot hidden' });
  const hint = h('div', { class: 'composer-hint' });

  const el = h(
    'div',
    { class: 'composer' },
    h('div', { class: 'composer-row' }, h('span', { class: 'composer-plus' }, icon('plus', { size: 16 })), dotEl, input, preview, h('kbd', { class: 'kbd' }, '↵')),
    hint,
  );

  const projects = () => sel.activeProjects(getState());
  const parse = () => parseQuick(input.value, { projects: projects(), today: getState().today });

  /** 画输入框右侧的属性预览 */
  function refresh() {
    const raw = input.value.trim();
    preview.replaceChildren();
    if (raw) {
      for (const part of describeParts(parse(), getState().projects)) {
        preview.append(h('span', { class: cx('pill', part.tone === 'accent' && 'pill-accent', part.tone === 'high' && 'pill-danger', part.tone === 'medium' && 'pill-warning') }, part.label));
      }
    }
    preview.hidden = !raw;
    el.classList.toggle('has-text', Boolean(raw));
  }

  /** 把某一类语法标记换成新的（传空串就是去掉），其余文字保持不变 */
  function setToken(kind, text) {
    let value = input.value.replace(TOKENS[kind], '').replace(/\s{2,}/g, ' ').trim();
    if (text) value = `${value} ${text}`.trim();
    input.value = value;
    input.focus();
    refresh();
  }

  function append(text) {
    const base = input.value.replace(/\s+$/, '');
    input.value = base ? `${base} ${text}` : text;
    input.focus();
    refresh();
  }

  const chip = (label, title, onClick) => h('button', { class: 'composer-chip', type: 'button', title, onClick }, label);
  hint.append(
    h('span', { class: 'composer-hint-text' }, '可以写在同一行：'),
    chip('#标签', '加一个标签', () => append('#')),
    chip('!优先级', '设置优先级', (event) => {
      menu({
        anchor: event.currentTarget,
        placement: 'bottom-start',
        items: [
          { label: '无', onClick: () => setToken('priority', '') },
          { label: '高', danger: true, onClick: () => setToken('priority', '!高') },
          { label: '中', onClick: () => setToken('priority', '!中') },
          { label: '低', onClick: () => setToken('priority', '!低') },
        ],
      });
    }),
    chip('^日期', '设置到期日', (event) => {
      openDatePicker({
        anchor: event.currentTarget,
        placement: 'bottom-start',
        value: parse().due,
        onSelect: (key) => {
          // 能用"明天 / 周五"这种说法就用说法，否则写完整日期
          if (key) setToken('due', `^${relDate(key, getState().today)}`);
        },
      });
    }),
    chip('@时间', '设置到期时间', async () => {
      const value = await promptDialog({ title: '到期时间', label: '几点？（24 小时制）', value: '09:00', confirmText: '确定', validate: (text) => (TIME_FORMAT.test(text) ? '' : '请按 HH:mm 填写，比如 09:30') });
      if (value) setToken('time', `@${value}`);
    }),
    chip('/项目', '放进某个项目', (event) => {
      const list = projects();
      menu({
        anchor: event.currentTarget,
        placement: 'bottom-start',
        items: list.length
          ? list.map((project) => ({ label: project.name, icon: h('i', { class: 'dot', style: { '--dot': `var(--pc-${project.color || 'slate'})` } }), onClick: () => setToken('project', `/${project.name}`) }))
          : [{ label: '还没有项目', disabled: true }],
      });
    }),
  );

  function submit() {
    const raw = input.value.trim();
    if (!raw) return;
    const parsed = parse();
    add('tasks', {
      title: parsed.title || raw,
      tags: parsed.tags,
      priority: parsed.priority,
      due: parsed.due,
      dueTime: parsed.dueTime,
      projectId: parsed.projectId ?? settings.projectId,
    })
      .then((task) => opts.onCreated?.(task))
      .catch(() => {
        /* store 已经提示过；保留输入让人改 */
      });
    input.value = '';
    refresh();
  }

  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      input.value = '';
      refresh();
      input.blur();
    }
  });

  function paintDot() {
    const project = settings.projectId ? getState().projects.find((item) => item.id === settings.projectId) : null;
    dotEl.classList.toggle('hidden', !project);
    if (project) dotEl.style.setProperty('--dot', `var(--pc-${project.color || 'slate'})`);
  }
  paintDot();

  return {
    el,
    focus() {
      input.focus();
      input.select();
    },
    setValue(text) {
      input.value = text ?? '';
      refresh();
    },
    setDefaults(patch = {}) {
      if ('projectId' in patch) settings.projectId = patch.projectId;
      paintDot();
    },
  };
}
