/* 笔记 —— 左侧列表 + 右侧 Markdown 编辑器（自动保存） */
import { h, relTime, debounce, noteExcerpt, parseTags } from '../util.js';
import { icon } from '../icons.js';
import { emptyState } from '../components.js';
import { renderMarkdown } from '../markdown.js';
import { state, actions, notesAlive } from '../store.js';
import { toast, confirmToast } from '../ui.js';

export function meta() {
  const n = notesAlive().length;
  return { title: '笔记', subtitle: n ? `${n} 篇` : '还没有笔记' };
}

export function renderNotes(host, ctx) {
  const ui = state.ui;
  const q = (ui.search || '').trim().toLowerCase();
  let list = notesAlive();

  if (ui.noteTag) list = list.filter((n) => parseTags(n.tags).includes(ui.noteTag));
  if (q) {
    list = list.filter((n) => (n.title + ' ' + n.body + ' ' + n.tags).toLowerCase().includes(q));
  }
  const sortMode = ui.noteSort || 'updated';
  list = [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return b.pinned - a.pinned;
    if (sortMode === 'created') return b.created_at.localeCompare(a.created_at);
    if (sortMode === 'title') return (a.title || '').localeCompare(b.title || '', 'zh');
    return b.updated_at.localeCompare(a.updated_at);
  });

  let current = list.find((n) => n.id === ui.noteId) || null;
  if (!current && list.length && ui.noteId === null) current = null;

  const hostEl = h('div', { class: `split${current ? ' show-detail' : ' no-detail'}` });

  /* ---------------- 左：列表 ---------------- */
  const pane = h('div', { class: 'pane' });
  const toolbar = h('div', { class: 'toolbar' },
    ui.noteTag ? h('button', { class: 'filter-btn on', onclick: () => actions.setUi({ noteTag: '' }) }, '#' + ui.noteTag, icon('x')) : null,
    h('span', { class: 'add-hint' }, `${list.length} 篇`),
    h('span', { class: 'spacer' }),
    h('select', {
      class: 'field', style: { width: 'auto', height: '27px', padding: '0 6px', fontSize: '12px' },
      dataset: { fk: 'notesort' },
      onchange: (e) => actions.setUi({ noteSort: e.target.value }),
    },
      ...[['updated', '最近更新'], ['created', '最近创建'], ['title', '按标题']]
        .map(([v, l]) => h('option', { value: v, selected: (ui.noteSort || 'updated') === v }, l))),
    h('button', { class: 'btn sm primary', onclick: () => newNote() }, icon('plus'), '新建')
  );

  const scroll = h('div', { class: 'pane-scroll', dataset: { fk: 'notes-scroll' }, style: { padding: '10px 12px 60px' } });
  const listEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } });

  if (!list.length) {
    listEl.append(emptyState('note', q ? '没有匹配的笔记' : '还没有笔记', q ? '换个关键词，或按 ⌘K 全局搜索' : '点击右上角「新建」开始记录'));
  }

  for (const n of list) {
    const sel = current?.id === n.id;
    const item = h('button', {
      class: 'notes-list-item' + (sel ? ' sel' : ''),
      dataset: { id: String(n.id) },
      onclick: () => actions.setUi({ noteId: n.id }),
    },
      h('div', { class: 't' },
        n.pinned ? h('span', { class: 'pin', title: '已置顶' }, icon('pin')) : null,
        h('span', { class: 'txt' }, n.title || '无标题笔记')
      ),
      h('div', { class: 's' }, noteExcerpt(n.body, 110) || '（空）'),
      h('div', { class: 'f' },
        ...parseTags(n.tags).slice(0, 4).map((t) => h('span', { class: 'chip tag' }, t)),
        h('time', {}, relTime(n.updated_at))
      )
    );
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      ctx.noteMenu(n, e.currentTarget);
    });
    listEl.append(item);
  }

  scroll.append(listEl);
  pane.append(toolbar, scroll);
  hostEl.append(pane);

  /* ---------------- 右：编辑器 ---------------- */
  if (current) hostEl.append(editor(current, ctx));
  else if (list.length) {
    hostEl.append(h('div', { class: 'pane right empty-detail' },
      h('div', { class: 'detail-body', style: { display: 'grid', placeItems: 'center' } },
        emptyState('pencil', '选择一篇笔记开始编辑', '支持 Markdown 语法'))));
  }

  host.append(hostEl);

  async function newNote() {
    const n = await actions.addNote({ title: '', body: '', tags: ui.noteTag ? ui.noteTag : '' });
    await actions.setUi({ noteId: n.id, search: '' });
    setTimeout(() => document.querySelector('[data-fk="note-title"]')?.focus(), 60);
  }
}

/* ------------------------------ 编辑器 ------------------------------ */

function editor(note, ctx) {
  const saved = h('span', { class: 'saved-dot' }, h('i'), h('span', {}, '已保存'));

  const title = h('input', {
    class: 'note-title', type: 'text', placeholder: '标题',
    dataset: { fk: 'note-title' },
  }, note.title || '');

  const tagInput = h('input', {
    class: 'field', type: 'text', placeholder: '标签，空格分隔',
    style: { maxWidth: '260px', height: '26px', padding: '2px 8px', fontSize: '12px' },
    dataset: { fk: 'note-tags' },
  }, parseTags(note.tags).join(' '));

  const body = h('textarea', {
    class: 'note-body', placeholder: '开始书写…  支持 # 标题、- 列表、**粗体**、`代码`、> 引用、| 表格 |',
    spellcheck: 'false', dataset: { fk: 'note-body' },
  }, note.body || '');

  const preview = h('div', { class: 'md note-preview', style: { display: 'none' } });

  let previewOn = false;
  const previewBtn = h('button', {
    class: 'filter-btn', title: '切换预览 (⌘E)',
    onclick: togglePreview,
  }, icon('eye'), '预览');

  function togglePreview() {
    previewOn = !previewOn;
    previewBtn.classList.toggle('on', previewOn);
    if (previewOn) preview.innerHTML = renderMarkdown(body.value) || '<p style="color:var(--text-3)">（空）</p>';
    body.style.display = previewOn ? 'none' : '';
    preview.style.display = previewOn ? '' : 'none';
  }

  const words = h('span', { class: 'add-hint' }, countWords(body.value));

  /* 自动保存：就地更新左侧列表，避免重建正在输入的编辑器 */
  const flush = debounce(async () => {
    saved.classList.add('dirty');
    saved.lastElementChild.textContent = '保存中';
    const patch = { title: title.value, body: body.value, tags: tagInput.value };
    await actions.patchNote(note.id, patch, { quiet: true });
    saved.classList.remove('dirty');
    saved.lastElementChild.textContent = '已保存 ' + new Date().toTimeString().slice(0, 5);
    patchListRow(note.id, patch);
  }, 700);

  const onEdit = () => {
    words.textContent = countWords(body.value);
    saved.classList.add('dirty');
    saved.lastElementChild.textContent = '未保存';
    flush();
  };
  title.addEventListener('input', onEdit);
  body.addEventListener('input', onEdit);
  tagInput.addEventListener('input', onEdit);
  tagInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tagInput.blur(); } });

  // Markdown 快捷键
  body.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;
    const map = { b: ['**', '**'], i: ['*', '*'], e: null, k: ['[', '](url)'] };
    const key = e.key.toLowerCase();
    if (key === 'e') { e.preventDefault(); togglePreview(); return; }
    if (map[key]) { e.preventDefault(); wrapSel(body, map[key][0], map[key][1]); onEdit(); }
  });

  const head = h('div', { class: 'detail-head' },
    h('button', { class: 'icon-btn', title: '返回列表', onclick: () => actions.setUi({ noteId: null }) }, icon('chevL')),
    h('span', { class: 'spacer', style: { flex: '1' } }),
    saved,
    h('button', {
      class: 'icon-btn' + (note.pinned ? ' on' : ''), title: note.pinned ? '取消置顶' : '置顶',
      style: note.pinned ? { color: 'var(--warn)' } : {},
      onclick: async () => { await actions.patchNote(note.id, { pinned: note.pinned ? 0 : 1 }, { quiet: true }); },
    }, icon('pin')),
    previewBtn,
    h('button', {
      class: 'icon-btn', title: '更多',
      onclick: (e) => ctx.noteMenu(note, e.currentTarget),
    }, icon('dots'))
  );

  const pane = h('div', { class: 'pane right' },
    h('div', { class: 'note-editor' },
      head,
      title,
      h('div', { class: 'note-tags' },
        icon('tag'), tagInput,
        h('span', { class: 'spacer', style: { flex: '1' } }),
        h('span', { class: 'add-hint' }, `更新于 ${relTime(note.updated_at)} · 创建于 ${relTime(note.created_at)}`)
      ),
      body,
      preview,
      h('div', {
        style: {
          flex: 'none', padding: '6px 20px', borderTop: '1px solid var(--border)',
          display: 'flex', gap: '12px', fontSize: '11px', color: 'var(--text-3)', background: 'var(--bg)',
        },
      }, words, h('span', {}, `⌘E 预览 · ⌘B 粗体 · ⌘I 斜体`))
    )
  );

  return pane;
}

function countWords(s) {
  const t = String(s || '').replace(/\s+/g, '');
  return `${t.length} 字`;
}

/** 保存后就地同步左侧列表条目 */
function patchListRow(id, patch) {
  const el = document.querySelector(`.notes-list-item[data-id="${id}"]`);
  if (!el) return;
  const t = el.querySelector('.t .txt');
  if (t) t.textContent = patch.title || '无标题笔记';
  const s = el.querySelector('.s');
  if (s) s.textContent = noteExcerpt(patch.body, 110) || '（空）';
  const f = el.querySelector('.f');
  if (f) {
    f.innerHTML = '';
    for (const tag of parseTags(patch.tags).slice(0, 4)) {
      f.append(h('span', { class: 'chip tag' }, tag));
    }
    f.append(h('time', {}, '刚刚'));
  }
}

function wrapSel(ta, before, after) {
  const { selectionStart: s, selectionEnd: e, value } = ta;
  const sel = value.slice(s, e) || '文本';
  ta.value = value.slice(0, s) + before + sel + after + value.slice(e);
  ta.focus();
  ta.setSelectionRange(s + before.length, s + before.length + sel.length);
}