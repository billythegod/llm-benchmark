// Notes: a searchable list on the left and a Markdown editor on the right. Changes save automatically.

import { h, rebuild } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { getState, subscribe, createNote, updateNote, deleteNote } from '../core/store.js';
import { navigate } from '../core/router.js';
import { confirmDialog, reportError, toast } from '../core/feedback.js';
import { NEW_ITEM_EVENT } from '../core/events.js';
import { registerFlush } from '../core/flush.js';
import { getPrefs, setPref } from '../core/prefs.js';
import { tagInput } from '../components/tag-input.js';
import { emptyState, segmented } from '../components/ui.js';
import { renderMarkdown } from '../lib/markdown.js';
import { sortNotes, tagSummary } from '../lib/domain.js';
import { formatDateTime, relativeTime } from '../lib/dates.js';
import { matchesTerms, parseTerms, snippet } from '../lib/text.js';

const SAVE_DELAY = 600;

// Module state. Only one notes page is mounted at a time.
const ui = {
  query: '',
  project: '',
  tag: '',
  selectedId: null,
  focusTitleFor: null,
  editor: null,
  refs: null,
  filterKey: '',
};

export const notesView = {
  mount(root, route) {
    const listBody = h('div', { class: 'notes-list' });
    const filterRow = h('div', { class: 'filter-row' });
    const editorPane = h('section', { class: 'notes-editor-pane' });
    const search = h('input', {
      type: 'search',
      class: 'search-field',
      placeholder: '搜索标题、正文、标签',
      'aria-label': '搜索笔记',
      value: ui.query,
      'data-focus-key': 'note-search',
      oninput: (event) => {
        ui.query = event.target.value;
        drawList();
      },
    });

    const listPane = h(
      'aside',
      { class: 'notes-list-pane' },
      h(
        'div',
        { class: 'pane-head' },
        h('h1', { class: 'pane-title' }, '笔记'),
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn-solid',
            title: '新建笔记（N）',
            'aria-label': '新建笔记',
            onclick: () => createAndOpen(),
          },
          icon('plus'),
        ),
      ),
      h(
        'div',
        { class: 'pane-tools' },
        h('div', { class: 'search-wrap' }, icon('search', 'icon icon-sm search-icon'), search),
        filterRow,
      ),
      listBody,
    );

    root.append(h('div', { class: 'page page-notes' }, listPane, editorPane));
    ui.refs = { listBody, filterRow, editorPane };
    ui.filterKey = '';

    applyRoute(route);
    drawList();
    if (route.query.has('new')) createAndOpen();

    const unsubscribe = subscribe(() => drawList());
    const onNew = () => createAndOpen();
    window.addEventListener(NEW_ITEM_EVENT, onNew);

    return {
      update(next) {
        if (next.query.has('new')) {
          createAndOpen();
          return;
        }
        applyRoute(next);
        drawList();
      },
      destroy() {
        unsubscribe();
        window.removeEventListener(NEW_ITEM_EVENT, onNew);
        disposeEditor();
        ui.refs = null;
      },
    };
  },
};

function applyRoute(route) {
  if (route.param) {
    if (route.param !== ui.selectedId || !ui.editor) selectNote(route.param);
    return;
  }
  if (!getState().notes.some((note) => note.id === ui.selectedId)) {
    selectNote(firstNoteId());
  }
}

function firstNoteId(exceptId = null) {
  return sortNotes(getState().notes).find((note) => note.id !== exceptId)?.id ?? null;
}

function selectNote(id) {
  ui.selectedId = id;
  renderEditor();
  drawList();
}

async function createAndOpen() {
  try {
    const note = await createNote({
      ...(ui.project ? { project: ui.project } : {}),
      ...(ui.tag ? { tags: [ui.tag] } : {}),
    });
    ui.focusTitleFor = note.id;
    navigate(`#/notes/${note.id}`);
  } catch (err) {
    reportError(err);
  }
}

// ---- list -----------------------------------------------------------------

function drawList() {
  if (!ui.refs) return;
  renderFilters();
  rebuild(ui.refs.listBody, () => ui.refs.listBody.replaceChildren(...listNodes()));
}

function renderFilters() {
  const data = getState();
  const projects = [...new Set(data.notes.map((note) => note.project).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'zh-Hans-CN'),
  );
  const tags = tagSummary(data.notes).map((tag) => tag.name);
  if (ui.project && !projects.includes(ui.project)) ui.project = '';
  if (ui.tag && !tags.some((tag) => tag.toLowerCase() === ui.tag.toLowerCase())) ui.tag = '';

  const key = JSON.stringify([projects, tags, ui.project, ui.tag]);
  if (key === ui.filterKey) return;
  ui.filterKey = key;

  rebuild(ui.refs.filterRow, () =>
    ui.refs.filterRow.replaceChildren(
      h(
        'select',
        {
          class: 'select select-sm',
          'aria-label': '按项目筛选笔记',
          'data-focus-key': 'note-project-filter',
          onchange: (event) => {
            ui.project = event.target.value;
            drawList();
          },
        },
        h('option', { value: '', selected: !ui.project }, '所有项目'),
        projects.map((name) => h('option', { value: name, selected: ui.project === name }, name)),
      ),
      h(
        'select',
        {
          class: 'select select-sm',
          'aria-label': '按标签筛选笔记',
          'data-focus-key': 'note-tag-filter',
          onchange: (event) => {
            ui.tag = event.target.value;
            drawList();
          },
        },
        h('option', { value: '', selected: !ui.tag }, '所有标签'),
        tags.map((name) => h('option', { value: name, selected: ui.tag.toLowerCase() === name.toLowerCase() }, `#${name}`)),
      ),
    ),
  );
}

function listNodes() {
  const data = getState();
  if (data.notes.length === 0) {
    return [
      emptyState({
        iconName: 'file-text',
        title: '还没有笔记',
        text: '点击右上角的 + 新建第一篇笔记。',
        action: h(
          'button',
          { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => createAndOpen() },
          icon('plus', 'icon icon-sm'),
          '新建笔记',
        ),
      }),
    ];
  }

  const terms = parseTerms(ui.query);
  const tag = ui.tag.toLowerCase();
  const notes = sortNotes(data.notes).filter(
    (note) =>
      (!ui.project || note.project === ui.project) &&
      (!tag || note.tags.some((item) => item.toLowerCase() === tag)) &&
      matchesTerms(terms, [note.title, note.body, note.project, ...note.tags]),
  );
  if (notes.length === 0) {
    return [emptyState({ iconName: 'search', title: '没有找到笔记', text: '换个关键词，或清除筛选条件。' })];
  }

  const pinned = notes.filter((note) => note.pinned);
  const others = notes.filter((note) => !note.pinned);
  const nodes = [];
  if (pinned.length) nodes.push(h('div', { class: 'notes-group-title' }, '置顶'), ...pinned.map(noteItem));
  if (others.length) {
    nodes.push(h('div', { class: 'notes-group-title' }, pinned.length ? '其他笔记' : '全部笔记'), ...others.map(noteItem));
  }
  return nodes;
}

function noteItem(note) {
  const active = note.id === ui.selectedId;
  return h(
    'a',
    {
      class: `note-item${active ? ' is-active' : ''}`,
      href: `#/notes/${note.id}`,
      'aria-current': active ? 'true' : null,
    },
    h(
      'div',
      { class: 'note-item-head' },
      note.pinned ? icon('pin', 'icon icon-xs pin-icon') : null,
      h('span', { class: 'note-item-title' }, note.title || '无标题'),
    ),
    h('p', { class: 'note-item-snippet' }, snippet(note.body, 90) || '空白笔记'),
    h(
      'div',
      { class: 'note-item-meta' },
      note.project ? h('span', { class: 'project-chip' }, note.project) : null,
      note.tags.slice(0, 2).map((item) => h('span', { class: 'meta-tag' }, `#${item}`)),
      h('span', null, relativeTime(note.updatedAt)),
    ),
  );
}

// ---- editor ---------------------------------------------------------------

function disposeEditor() {
  if (!ui.editor) return;
  const editor = ui.editor;
  ui.editor = null;
  editor.dispose();
}

function renderEditor() {
  if (!ui.refs) return;
  disposeEditor();
  const data = getState();
  const note = data.notes.find((item) => item.id === ui.selectedId);

  if (!note) {
    ui.refs.editorPane.replaceChildren(
      data.notes.length === 0
        ? emptyState({
            iconName: 'file-text',
            title: '开始记录吧',
            text: '新建的笔记会自动保存在这台电脑上。',
            action: h(
              'button',
              { type: 'button', class: 'btn btn-primary', onclick: () => createAndOpen() },
              icon('plus', 'icon icon-sm'),
              '新建笔记',
            ),
          })
        : emptyState({
            iconName: 'file-text',
            title: '请选择一篇笔记',
            text: '从左侧列表中选择，或点击 + 新建一篇。',
          }),
    );
    return;
  }

  ui.editor = buildEditor(note);
  ui.refs.editorPane.replaceChildren(ui.editor.el);
  if (ui.focusTitleFor === note.id) {
    ui.focusTitleFor = null;
    ui.editor.focusTitle();
  }
}

function buildEditor(note) {
  const session = { id: note.id, pending: {}, timer: null, disposed: false };
  const findNote = () => getState().notes.find((item) => item.id === session.id) ?? null;

  const statusEl = h('span', { class: 'save-status', 'aria-live': 'polite' }, '已保存');
  const setStatus = (text, tone) => {
    statusEl.textContent = text;
    statusEl.dataset.tone = tone;
  };
  const metaLine = h('p', { class: 'editor-meta-line' });
  const refreshMeta = () => {
    const current = findNote();
    if (!current) return;
    metaLine.textContent = `创建于 ${formatDateTime(current.createdAt)} · 最近编辑 ${relativeTime(current.updatedAt)}`;
  };

  async function flush(options = {}) {
    clearTimeout(session.timer);
    session.timer = null;
    const patch = session.pending;
    session.pending = {};
    if (Object.keys(patch).length === 0) return;

    if (!session.disposed) setStatus('保存中…', 'busy');
    try {
      await updateNote(session.id, patch, options);
      if (!session.disposed && Object.keys(session.pending).length === 0) setStatus('已保存', 'ok');
      if (!session.disposed) refreshMeta();
    } catch (err) {
      session.pending = { ...patch, ...session.pending };
      if (!session.disposed) setStatus('保存失败', 'error');
      reportError(err, '笔记没有保存成功，请检查工作台服务是否在运行。');
    }
  }

  function queue(patch) {
    Object.assign(session.pending, patch);
    setStatus('编辑中…', 'busy');
    clearTimeout(session.timer);
    session.timer = setTimeout(flush, SAVE_DELAY);
  }

  const projectListId = `note-projects-${note.id}`;
  const titleInput = h('input', {
    type: 'text',
    class: 'editor-title',
    value: note.title,
    placeholder: '无标题',
    maxlength: 200,
    'aria-label': '笔记标题',
    'data-focus-key': 'note-title',
    oninput: (event) => queue({ title: event.target.value }),
    onkeydown: (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        bodyInput.focus();
      }
    },
  });

  const projectInput = h('input', {
    type: 'text',
    class: 'editor-project',
    value: note.project,
    placeholder: '添加项目',
    maxlength: 40,
    list: projectListId,
    'aria-label': '笔记项目',
    onchange: (event) => queue({ project: event.target.value.trim() }),
    onkeydown: (event) => {
      if (event.key === 'Enter') event.target.blur();
    },
  });

  const projectOptions = h(
    'datalist',
    { id: projectListId },
    [...new Set(getState().notes.map((item) => item.project).filter(Boolean))].map((name) =>
      h('option', { value: name }),
    ),
  );

  const tagField = tagInput({
    tags: note.tags,
    label: '笔记标签',
    suggestions: tagSummary(getState().notes).map((tag) => tag.name),
    onChange: (next) => queue({ tags: next }),
  });

  const preview = h('div', { class: 'md-preview', 'aria-label': '预览' });
  const refreshPreview = () => {
    preview.innerHTML = renderMarkdown(bodyInput.value);
  };

  const bodyInput = h('textarea', {
    class: 'editor-source',
    value: note.body,
    spellcheck: 'false',
    placeholder: '开始写点什么……\n\n支持 Markdown：# 标题、**加粗**、- 列表、- [ ] 待办、`代码`',
    'aria-label': '笔记正文',
    'data-focus-key': 'note-body',
    oninput: (event) => {
      queue({ body: event.target.value });
      refreshPreview();
    },
    onkeydown: onBodyKeys,
  });
  refreshPreview();

  let mode = getPrefs().editorMode;
  const stage = h(
    'div',
    { class: `editor-stage mode-${mode}` },
    h('div', { class: 'editor-pane-write' }, bodyInput),
    h('div', { class: 'editor-pane-read' }, preview),
  );

  const modeHolder = h('div', { class: 'mode-holder' });
  const renderMode = () => {
    modeHolder.replaceChildren(
      segmented({
        label: '编辑模式',
        value: mode,
        options: [
          { value: 'edit', label: '编辑', icon: 'edit' },
          { value: 'split', label: '分栏', icon: 'split' },
          { value: 'preview', label: '预览', icon: 'eye' },
        ],
        onChange: (value) => {
          mode = value;
          setPref('editorMode', value);
          stage.className = `editor-stage mode-${mode}`;
          if (mode !== 'edit') refreshPreview();
          renderMode();
        },
      }),
    );
  };
  renderMode();

  const pinButton = h(
    'button',
    { type: 'button', class: 'icon-btn', onclick: () => togglePin() },
    icon('pin'),
  );
  const syncPin = () => {
    const current = findNote();
    const pinned = Boolean(current?.pinned);
    pinButton.classList.toggle('is-active', pinned);
    pinButton.setAttribute('aria-pressed', String(pinned));
    pinButton.setAttribute('aria-label', pinned ? '取消置顶' : '置顶');
    pinButton.title = pinned ? '取消置顶' : '置顶';
  };
  syncPin();
  refreshMeta();

  async function togglePin() {
    const current = findNote();
    if (!current) return;
    try {
      await updateNote(session.id, { pinned: !current.pinned });
      syncPin();
    } catch (err) {
      reportError(err);
    }
  }

  function exportNote() {
    const title = titleInput.value.trim() || '无标题';
    downloadText(`${title.replace(/[\\/:*?"<>|]/g, '_')}.md`, `# ${title}\n\n${bodyInput.value}\n`);
  }

  async function removeNote() {
    const current = findNote();
    if (!current) return;
    const confirmed = await confirmDialog({
      title: '删除这篇笔记？',
      message: `“${current.title || '无标题'}”会被永久删除，无法恢复。`,
      confirmLabel: '删除',
      danger: true,
    });
    if (!confirmed) return;
    try {
      clearTimeout(session.timer);
      session.pending = {};
      await deleteNote(session.id);
      session.disposed = true;
      toast('笔记已删除');
      const next = firstNoteId(session.id);
      navigate(next ? `#/notes/${next}` : '#/notes');
    } catch (err) {
      reportError(err);
    }
  }

  // Keep the pin button in step with store changes made elsewhere.
  const unsubscribe = subscribe(() => {
    if (!session.disposed) syncPin();
  });

  // Closing or hiding the page sends the last unsaved edit, even inside the 600 ms autosave delay.
  const unregisterFlush = registerFlush(() => {
    if (!session.disposed) flush({ keepalive: true });
  });

  const el = h(
    'div',
    { class: 'editor' },
    h(
      'div',
      { class: 'editor-toolbar' },
      h('div', { class: 'editor-toolbar-group' }, pinButton, modeHolder),
      h(
        'div',
        { class: 'editor-toolbar-group' },
        statusEl,
        h(
          'button',
          { type: 'button', class: 'icon-btn', title: '导出为 Markdown 文件', 'aria-label': '导出为 Markdown 文件', onclick: exportNote },
          icon('download'),
        ),
        h(
          'button',
          { type: 'button', class: 'icon-btn danger-hover', title: '删除笔记', 'aria-label': '删除笔记', onclick: removeNote },
          icon('trash'),
        ),
      ),
    ),
    h(
      'div',
      { class: 'editor-head' },
      titleInput,
      h(
        'div',
        { class: 'editor-meta-row' },
        h('label', { class: 'meta-field' }, icon('folder', 'icon icon-xs'), projectInput, projectOptions),
        h('div', { class: 'meta-field meta-tags' }, icon('tag', 'icon icon-xs'), tagField),
      ),
      metaLine,
    ),
    stage,
  );

  return {
    el,
    focusTitle() {
      titleInput.focus();
    },
    async dispose() {
      session.disposed = true;
      unsubscribe();
      unregisterFlush();
      await flush();
    },
  };
}

// ---- text editing helpers --------------------------------------------------

/** Replaces text in a textarea through the browser's edit command, so Undo still works. */
function replaceRange(el, start, end, text, selectStart = null, selectEnd = null) {
  el.focus();
  el.setSelectionRange(start, end);
  const inserted = text !== '' && document.execCommand('insertText', false, text);
  if (!inserted) {
    el.value = el.value.slice(0, start) + text + el.value.slice(end);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const caret = start + text.length;
  el.setSelectionRange(selectStart ?? caret, selectEnd ?? caret);
}

function wrapSelection(el, mark) {
  const start = el.selectionStart;
  const end = el.selectionEnd;
  const selected = el.value.slice(start, end) || '文字';
  replaceRange(el, start, end, `${mark}${selected}${mark}`, start + mark.length, start + mark.length + selected.length);
}

/** Enter on a list line starts the next item. Enter on an empty item ends the list. */
function continueList(el) {
  const pos = el.selectionStart;
  if (pos !== el.selectionEnd) return false;
  const value = el.value;
  const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
  const line = value.slice(lineStart, pos);
  const match = line.match(/^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?(.*)$/);
  if (!match) return false;

  const [, indent, marker, space, task, content] = match;
  if (content.trim() === '') {
    replaceRange(el, lineStart, pos, '');
    return true;
  }
  const nextMarker = /^\d/.test(marker) ? `${parseInt(marker, 10) + 1}${marker.slice(-1)}` : marker;
  const nextTask = task ? '[ ] ' : '';
  replaceRange(el, pos, pos, `\n${indent}${nextMarker}${space}${nextTask}`);
  return true;
}

function onBodyKeys(event) {
  if (event.isComposing) return;
  const el = event.target;
  const mod = event.metaKey || event.ctrlKey;

  if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'b') {
    event.preventDefault();
    wrapSelection(el, '**');
    return;
  }
  if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'i') {
    event.preventDefault();
    wrapSelection(el, '*');
    return;
  }
  if (event.key === 'Enter' && !mod && !event.shiftKey && !event.altKey) {
    if (continueList(el)) event.preventDefault();
  }
}

function downloadText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
