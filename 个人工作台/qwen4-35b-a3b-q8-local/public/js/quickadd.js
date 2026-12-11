/* 快速录入框：带实时语法解析预览 */
import { h, today } from './util.js';
import { icon } from './icons.js';
import { parseQuick } from './parse.js';
import { QUICK_HELP } from './parse.js';
import { openModal } from './ui.js';

/**
 * @param {{type?:'task'|'todo'|'note', date?:string, placeholder?:string,
 *          onSubmit:(parsed:Object, raw:string)=>any, compact?:boolean}} opts
 */
export function quickAdd(opts = {}) {
  const type = opts.type || 'task';
  const input = h('input', {
    class: 'mini-input',
    type: 'text',
    placeholder: opts.placeholder || (type === 'todo'
      ? '添加待办…  试试「交水电费 明天」「晨会 每天」'
      : '添加任务…  试试「写方案 #工作 @项目 !高 due:周五」'),
    'aria-label': '快速添加',
    spellcheck: 'false',
  });

  const preview = h('div', { class: 'qp-preview', style: { display: 'none', gap: '5px', flexWrap: 'wrap', padding: '0 2px 6px 34px' } });
  const hintBtn = h('button', {
    class: 'add-hint', type: 'button', title: '查看输入语法',
    onclick: () => showQuickHelp(),
  }, '语法');

  let lastParsed = null;

  function renderPreview() {
    const raw = input.value.trim();
    preview.innerHTML = '';
    if (!raw || type === 'note') { preview.style.display = 'none'; lastParsed = null; return; }
    const p = parseQuick(raw, { base: opts.date || today() });
    lastParsed = p;
    const bits = [];
    if (p.due) bits.push(['calendar', `截止 ${p.due}`]);
    if (p.priority) bits.push(['flag', `优先级 ${'低中高'[p.priority - 1]}`]);
    if (p.project) bits.push(['folder', p.project]);
    for (const t of p.tags) bits.push(['tag', '#' + t]);
    if (p.repeat) bits.push(['repeat', { daily: '每天', weekdays: '工作日', weekly: '每周', monthly: '每月' }[p.repeat]]);
    if (type === 'task' && p.due && p.due < today()) bits.push(['clock', '已逾期']);
    if (!bits.length) { preview.style.display = 'none'; return; }
    preview.style.display = 'flex';
    for (const [ic, txt] of bits) {
      preview.append(h('span', { class: 'chip' }, icon(ic), txt));
    }
    preview.append(h('span', { class: 'add-hint', style: { marginLeft: 'auto' } }, '↵ 保存 · esc 取消'));
  }

  input.addEventListener('input', renderPreview);
  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; opts.onCancel?.(); blur(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const raw = input.value.trim();
      if (!raw) { blur(); return; }
      const parsed = parseQuick(raw, { base: opts.date || today() });
      if (!parsed.title && !parsed.tags.length) { toastWarn('请输入内容'); return; }
      input.value = '';
      renderPreview();
      try {
        await opts.onSubmit?.(parsed, raw);
      } catch (err) {
        console.error(err);
      }
      if (!opts.keepOpen) blur(); else input.focus();
    }
    e.stopPropagation();
  });

  function blur() { opts.onBlur?.(); }

  const box = h('div', {},
    h('div', { class: 'add-box' },
      h('span', { style: { color: 'var(--accent)', display: 'flex' } }, icon('plus')),
      input,
      hintBtn
    ),
    preview
  );

  box.focusInput = () => setTimeout(() => input.focus(), 20);
  return box;
}

function toastWarn(msg) {
  import('./ui.js').then(({ toast }) => toast(msg, { type: 'error', duration: 1800 }));
}

export function showQuickHelp() {
  const body = h('div', { class: 'md', style: { fontSize: '12.5px' } },
    h('p', { style: { color: 'var(--text-2)', marginBottom: '10px' } },
      '在任意输入框中直接书写，系统会自动识别以下标记：'),
    h('table', {},
      h('tbody', {},
        ...QUICK_HELP.map(([ex, desc]) => h('tr', {},
          h('td', {}, h('code', {}, ex)),
          h('td', { style: { color: 'var(--text-2)' } }, desc)
        )),
        h('tr', {}, h('td', {}, h('code', {}, '#标签')), h('td', { style: { color: 'var(--text-2)' } }, '标签，可用逗号或空格连写多个')),
        h('tr', {}, h('td', {}, h('code', {}, '@项目名')), h('td', { style: { color: 'var(--text-2)' } }, '所属项目')),
        h('tr', {}, h('td', {}, h('code', {}, '!高 / !2 / !低')), h('td', { style: { color: 'var(--text-2)' } }, '优先级：高 / 中 / 低')),
        h('tr', {}, h('td', {}, h('code', {}, 'due:周五 · 截止:12-30 · ~下周一')), h('td', { style: { color: 'var(--text-2)' } }, '截止日期')),
        h('tr', {}, h('td', {}, h('code', {}, '2026-01-05 · 1/9')), h('td', { style: { color: 'var(--text-2)' } }, '具体日期（默认已过则顺延到明年）')),
        h('tr', {}, h('td', {}, h('code', {}, '今天 明天 后天 周五 下周一 周末')), h('td', { style: { color: 'var(--text-2)' } }, '独立词组会被识别为截止日')),
        h('tr', {}, h('td', {}, h('code', {}, '每天 / 工作日 / 每周 / 每月')), h('td', { style: { color: 'var(--text-2)' } }, '重复待办，完成后自动生成下一期'))
      )
    ),
    h('p', { style: { color: 'var(--text-3)', marginTop: '10px', fontSize: '11.5px' } },
      '提示：日期词需前后有空格才会被识别，例如「周一例会」不会被当成日期。')
  );
  openModal({ title: '输入语法', body, confirmText: '知道了', wide: true });
}