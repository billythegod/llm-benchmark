/* 笔记视图：列表 + 编辑器（自动保存、Markdown 预览、标签） */

import { store, notesSorted } from '../store.js';
import {
  esc,
  icon,
  markdown,
  plainPreview,
  relativeTime,
  wordCount,
  debounce,
  todayKey,
} from '../util.js';
import { toast, confirmDialog, emptyState } from '../ui.js';

/* 选中模式：split（默认）/ edit / preview */
const ui = {
  q: '',
  selectedId: null,
  mode: 'split', // edit | split | preview
  draft: null, // { id, title, body, tags, dirty }
  pending: null, // 从其他页面跳转过来时期待选中的笔记
};

/* ------------------------------- 自动保存 ------------------------------- */

const saveState = { timer: null, status: 'idle' };

function setSaveStatus(status) {
  saveState.status = status;
  const el = document.querySelector('[data-save-state]');
  if (!el) return;
  el.classList.toggle('saving', status === 'saving');
  el.innerHTML = `<i></i>${status === 'saving' ? '保存中…' : status === 'error' ? '保存失败' : '已保存'}`;
}

async function flushSave() {
  if (saveState.timer) {
    clearTimeout(saveState.timer);
    saveState.timer = null;
  }
  const draft = ui.draft;
  if (!draft || !draft.dirty) return;
  const note = store.notes.find((n) => n.id === draft.id);
  if (!note) return;
  draft.dirty = false;
  setSaveStatus('saving');
  try {
    await store.updateNote(
      draft.id,
      { title: draft.title, body: draft.body, tags: draft.tags },
      true
    );
    if (ui.draft?.id === draft.id && !ui.draft.dirty) setSaveStatus('saved');
    paintListMeta(draft.id);
  } catch (err) {
    draft.dirty = true;
    setSaveStatus('error');
    toast(err.message, 'error');
  }
}

const scheduleSave = debounce(() => flushSave(), 700);

function markDirty() {
  if (!ui.draft) return;
  ui.draft.dirty = true;
  setSaveStatus('saving');
  scheduleSave();
}

/* ------------------------------- 列表 ------------------------------- */

function filteredNotes() {
  const q = ui.q.trim().toLowerCase();
  return notesSorted().filter((n) => {
    if (!q) return true;
    return (
      (n.title || '').toLowerCase().includes(q) ||
      (n.body || '').toLowerCase().includes(q) ||
      (n.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });
}

function noteItem(note) {
  const active = note.id === ui.selectedId;
  return `
    <div class="note-item ${active ? 'active' : ''}" data-note="${esc(note.id)}" role="button" tabindex="0">
      <div class="ni-title">
        ${note.pinned ? icon('pin') : ''}
        <span style="overflow:hidden;text-overflow:ellipsis">${esc(note.title || '无标题笔记')}</span>
      </div>
      <div class="ni-snippet">${esc(plainPreview(note.body, 48) || '空白笔记')}</div>
      <div class="ni-date">${relativeTime(note.updatedAt)}</div>
    </div>`;
}

function listPane() {
  const notes = filteredNotes();
  return `
    <div class="card note-side">
      <div class="ns-head">
        <div class="search-box">
          ${icon('search')}
          <input data-focus="note-search" placeholder="搜索笔记…" value="${esc(ui.q)}" />
        </div>
        <button class="icon-btn" data-new title="新建笔记" aria-label="新建笔记">${icon('plus')}</button>
      </div>
      <div class="note-items" data-note-list>
        ${notes.length ? notes.map(noteItem).join('') : `<div style="padding:22px 12px;text-align:center;color:var(--faint);font-size:12.5px">${ui.q ? '没有匹配的笔记' : '还没有笔记'}</div>`}
      </div>
      <div class="ns-foot"><span data-count>${notes.length} 篇</span><span>自动保存</span></div>
    </div>`;
}

/* ------------------------------- 编辑器 ------------------------------- */

function currentNote() {
  return store.notes.find((n) => n.id === ui.selectedId) || null;
}

function editorPane() {
  const note = currentNote();
  if (!note) {
    return `
      <div class="card note-editor">
        <div class="note-empty">
          <div class="inner">
            ${icon('notes')}
            <strong style="color:var(--text-2)">选择一篇笔记，或者新建一篇</strong>
            <span style="font-size:12.5px">笔记支持 Markdown，输入时自动保存到本地。</span>
            <button class="btn primary" data-new style="margin-top:6px">${icon('plus')}新建笔记</button>
          </div>
        </div>
      </div>`;
  }

  if (ui.draft && ui.draft.id === note.id) {
    // 保留正在编辑的内容，避免重渲染打断输入
    note.title = ui.draft.title;
    note.body = ui.draft.body;
    note.tags = ui.draft.tags;
  } else if (ui.draft && ui.draft.id !== note.id) {
    ui.draft = null;
  }

  const bodyClass =
    ui.mode === 'preview' ? 'preview-only' : ui.mode === 'edit' ? '' : '';

  return `
    <div class="card note-editor">
      <div class="ne-head">
        <input class="ne-title" data-focus="note-title" placeholder="无标题笔记" value="${esc(note.title || '')}" />
        <span class="spacer"></span>
        <button class="icon-btn" data-pin title="${note.pinned ? '取消置顶' : '置顶'}" aria-label="置顶" style="${note.pinned ? 'color:var(--amber)' : ''}">${icon('pin')}</button>
        <button class="icon-btn" data-download title="导出为 Markdown" aria-label="导出">${icon('download')}</button>
        <button class="icon-btn" data-delete title="删除笔记" aria-label="删除">${icon('trash')}</button>
      </div>

      <div class="ne-meta">
        <span class="save-state" data-save-state><i></i>${saveState.status === 'saving' ? '保存中…' : '已保存'}</span>
        <span>·</span>
        <span data-count>${wordCount(note.body)} 字</span>
        <span>·</span>
        <span>${relativeTime(note.updatedAt)}更新</span>
        <span style="flex:1"></span>
        <div class="ne-tags">
          ${(note.tags || [])
            .map((t) => `<span class="tag" data-remove-tag="${esc(t)}" title="点击移除">${esc(t)}</span>`)
            .join('')}
          <input class="tag-input" data-focus="tag-input" placeholder="+ 标签" style="width:62px;border:none;background:none;outline:none;font-size:11.5px;color:var(--muted)" />
        </div>
      </div>

      <div class="ne-toolbar">
        <button class="icon-btn" data-md="bold" title="加粗">${icon('bold')}</button>
        <button class="icon-btn" data-md="italic" title="斜体">${icon('italic')}</button>
        <button class="icon-btn" data-md="code" title="行内代码">${icon('code')}</button>
        <span class="sep"></span>
        <button class="icon-btn" data-md="ul" title="无序列表">${icon('list')}</button>
        <button class="icon-btn" data-md="task" title="待办列表">${icon('tasks')}</button>
        <button class="icon-btn" data-md="quote" title="引用">${icon('notes')}</button>
        <button class="icon-btn" data-md="h2" title="二级标题">${icon('heading')}</button>
        <span class="spacer"></span>
        <button class="icon-btn ${ui.mode === 'edit' ? 'on' : ''}" data-mode="edit" title="仅编辑">${icon('edit')}</button>
        <button class="icon-btn ${ui.mode === 'split' ? 'on' : ''}" data-mode="split" title="分栏预览">${icon('monitor')}</button>
        <button class="icon-btn ${ui.mode === 'preview' ? 'on' : ''}" data-mode="preview" title="仅预览">${icon('eye')}</button>
      </div>

      <div class="ne-body ${bodyClass}">
        <textarea data-focus="note-body" placeholder="开始写点什么…（支持 Markdown）">${esc(note.body || '')}</textarea>
        <div class="ne-preview md">${markdown(note.body)}</div>
      </div>
    </div>`;
}

function paintListMeta(id) {
  const note = store.notes.find((n) => n.id === id);
  if (!note) return;
  const item = document.querySelector(`[data-note="${CSS.escape(id)}"]`);
  if (item) {
    const snippet = item.querySelector('.ni-snippet');
    if (snippet) snippet.textContent = plainPreview(note.body, 48) || '空白笔记';
    const date = item.querySelector('.ni-date');
    if (date) date.textContent = relativeTime(note.updatedAt);
    const title = item.querySelector('.ni-title span');
    if (title && !note.title) title.textContent = '无标题笔记';
    if (title && note.title) title.textContent = note.title;
  }
  const list = document.querySelector('[data-note-list]');
  if (list && !ui.q) {
    const active = list.querySelector('.note-item.active');
    if (active && active.dataset.note === id) {
      const items = [...list.querySelectorAll('.note-item')];
      const others = items.filter((el) => el !== active);
      if (others.length && items[0] !== active && note.pinned) list.prepend(active);
    }
  }
}

/* ------------------------------- 渲染 ------------------------------- */

export function render() {
  return `
    <div class="notes-layout">
      ${listPane()}
      ${editorPane()}
    </div>`;
}

export function mount(root) {
  if (ui.pending && store.notes.some((n) => n.id === ui.pending)) {
    ui.selectedId = ui.pending;
    ui.pending = null;
    ui.draft = null;
  }
  if (!ui.selectedId || !store.notes.some((n) => n.id === ui.selectedId)) {
    const first = filteredNotes()[0] || notesSorted()[0];
    ui.selectedId = first ? first.id : null;
    ui.draft = null;
  }

  root.innerHTML = render();
  bind(root);
}

function bind(root) {
  // 列表
  const search = root.querySelector('[data-focus="note-search"]');
  search?.addEventListener('input', (e) => {
    ui.q = e.target.value;
    const pos = e.target.selectionStart;
    root.innerHTML = render();
    bind(root);
    const next = root.querySelector('[data-focus="note-search"]');
    next?.focus();
    next?.setSelectionRange(pos, pos);
  });

  root.querySelectorAll('[data-note]').forEach((b) => {
    b.addEventListener('click', () => selectNote(b.dataset.note));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectNote(b.dataset.note);
      }
    });
  });

  root.querySelectorAll('[data-new]').forEach((b) =>
    b.addEventListener('click', async () => {
      await flushSave();
      try {
        const note = await store.createNote({ title: '', body: '' });
        ui.selectedId = note.id;
        ui.draft = null;
        ui.q = '';
        store.emit();
        mount(root);
        const titleInput = root.querySelector('[data-focus="note-title"]');
        titleInput?.focus();
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );

  const note = currentNote();
  if (!note) return;

  const titleEl = root.querySelector('[data-focus="note-title"]');
  const bodyEl = root.querySelector('[data-focus="note-body"]');
  const previewEl = root.querySelector('.ne-preview');

  const syncDraft = () => {
    if (!ui.draft || ui.draft.id !== note.id) {
      ui.draft = { id: note.id, title: note.title, body: note.body, tags: note.tags || [], dirty: false };
    }
    ui.draft.title = titleEl.value;
    ui.draft.body = bodyEl.value;
  };

  const onInput = () => {
    syncDraft();
    markDirty();
    if (previewEl) previewEl.innerHTML = markdown(bodyEl.value);
    const countEl = root.querySelector('[data-count]');
    if (countEl) countEl.textContent = `${wordCount(bodyEl.value)} 字`;
    paintListMeta(note.id);
  };

  titleEl?.addEventListener('input', onInput);
  bodyEl?.addEventListener('input', onInput);

  bodyEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = bodyEl.selectionStart;
      const end = bodyEl.selectionEnd;
      bodyEl.setRangeText('  ', start, end, 'end');
      onInput();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      flushSave();
    }
  });

  // 标签
  const tagInput = root.querySelector('[data-focus="tag-input"]');
  tagInput?.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const value = tagInput.value.trim().replace(/^#/, '');
    if (!value) return;
    const tags = Array.from(new Set([...(ui.draft?.tags || note.tags || []), value])).slice(0, 10);
    tagInput.value = '';
    if (ui.draft) ui.draft.tags = tags;
    note.tags = tags;
    note.updatedAt = new Date().toISOString();
    await flushSave();
    root.innerHTML = render();
    bind(root);
  });

  root.querySelectorAll('[data-remove-tag]').forEach((el) =>
    el.addEventListener('click', async () => {
      const tag = el.dataset.removeTag;
      const tags = (ui.draft?.tags || note.tags || []).filter((t) => t !== tag);
      if (ui.draft) ui.draft.tags = tags;
      note.tags = tags;
      note.updatedAt = new Date().toISOString();
      await flushSave();
      root.innerHTML = render();
      bind(root);
    })
  );

  // 工具栏
  root.querySelectorAll('[data-md]').forEach((b) =>
    b.addEventListener('click', () => {
      applyMarkdown(b.dataset.md);
      onInput();
      bodyEl?.focus();
    })
  );

  root.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.mode = b.dataset.mode;
      const body = root.querySelector('.ne-body');
      if (body) body.classList.toggle('preview-only', ui.mode === 'preview');
      root.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
      if (ui.mode !== 'edit') {
        const p = root.querySelector('.ne-preview');
        if (p) p.innerHTML = markdown(bodyEl.value);
      }
    })
  );

  root.querySelector('[data-pin]')?.addEventListener('click', async () => {
    try {
      await flushSave();
      await store.updateNote(note.id, { pinned: !note.pinned });
      toast(note.pinned ? '已置顶' : '已取消置顶');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  root.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '删除笔记',
      message: `确定删除「<b>${esc(note.title || '无标题笔记')}</b>」吗？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await store.deleteNote(note.id);
      ui.selectedId = null;
      ui.draft = null;
      toast('笔记已删除');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  root.querySelector('[data-download]')?.addEventListener('click', () => {
    const blob = new Blob([`# ${note.title || '无标题笔记'}\n\n${note.body || ''}`], {
      type: 'text/markdown;charset=utf-8',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(note.title || '无标题笔记').replace(/[\\/:*?"<>|]/g, '_')}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('已导出 Markdown');
  });

  // 离开视图前确保保存
  if (!bind.boundUnload) {
    bind.boundUnload = true;
    window.addEventListener('beforeunload', () => {
      if (ui.draft?.dirty) flushSave();
    });
  }
}

function applyMarkdown(kind) {
  const bodyEl = document.querySelector('[data-focus="note-body"]');
  if (!bodyEl) return;
  const start = bodyEl.selectionStart;
  const end = bodyEl.selectionEnd;
  const selected = bodyEl.value.slice(start, end);
  let insert = '';
  let caretOffset = 0;

  const wrap = (before, after = before, placeholder = '文本') => {
    const text = selected || placeholder;
    insert = `${before}${text}${after}`;
    caretOffset = before.length + text.length + after.length;
    bodyEl.setRangeText(insert, start, end, 'end');
    bodyEl.focus();
    bodyEl.setSelectionRange(start + before.length, start + before.length + text.length);
    return;
  };

  switch (kind) {
    case 'bold':
      return wrap('**');
    case 'italic':
      return wrap('*');
    case 'code':
      return wrap('`');
    case 'ul':
      insert = selected
        ? selected
            .split('\n')
            .map((l) => `- ${l}`)
            .join('\n')
        : '- 列表项';
      bodyEl.setRangeText(insert, start, end, 'end');
      bodyEl.focus();
      return;
    case 'task':
      insert = selected
        ? selected
            .split('\n')
            .map((l) => `- [ ] ${l}`)
            .join('\n')
        : '- [ ] 待办事项';
      bodyEl.setRangeText(insert, start, end, 'end');
      bodyEl.focus();
      return;
    case 'quote':
      insert = selected
        ? selected
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n')
        : '> 引用内容';
      bodyEl.setRangeText(insert, start, end, 'end');
      bodyEl.focus();
      return;
    case 'h2':
      insert = selected ? `## ${selected}` : '## 小标题';
      bodyEl.setRangeText(insert, start, end, 'end');
      bodyEl.focus();
      return;
    default:
      return;
  }
}

/* ------------------------------- 对外接口 ------------------------------- */

export async function selectNote(id) {
  await flushSave();
  ui.selectedId = id;
  ui.draft = null;
  const root = document.getElementById('view');
  if (!root) return;
  if (root.querySelector('.notes-layout')) {
    root.innerHTML = render();
    bind(root);
  } else {
    // 从其他页面跳转过来：先切路由，挂载时再选中
    ui.pending = id;
    location.hash = '#/notes';
  }
}

export async function openNote(id) {
  const note = store.notes.find((n) => n.id === id);
  if (note && !note.title) {
    try {
      await store.updateNote(id, { title: '无标题笔记' }, true);
    } catch (_) {
      /* 忽略 */
    }
  }
  selectNote(id);
}

export function resetNotes() {
  ui.q = '';
  ui.selectedId = null;
  ui.draft = null;
}