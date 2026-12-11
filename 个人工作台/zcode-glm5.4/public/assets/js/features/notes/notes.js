// 笔记：左边笔记本与标签，中间笔记列表，右边 Markdown 编辑器。
//
// 路由：#/notes（可带 ?nb=<笔记本>&tag=<标签>&new=1）、#/note/<id>
// 编辑器有 编辑 / 分栏 / 阅读 三种显示方式；输入后 500ms 自动保存，切换笔记和离开页面前先把内容存掉。
import { h, autoGrow, copyText, download, isTyping, reconcile } from '../../core/dom.js';
import { fmtMonthDay, fmtWeekday, relTime, toKey } from '../../core/dates.js';
import { icon } from '../../core/icons.js';
import { href, navigate } from '../../core/router.js';
import { add, getState, remove, restore, sel, subscribe, update } from '../../core/store.js';
import { button, emptyState, iconButton, page, segmented } from '../../core/ui.js';
import { toast } from '../../core/toast.js';
import { cx, debounce } from '../../core/util.js';
import { menu } from '../../core/popover.js';
import { confirmDialog, promptDialog } from '../../core/dialog.js';
import { excerpt, renderMarkdown, stripMarkdown, toc } from './markdown.js';

const VIEW_KEY = 'anto.notes.view';
const SORT_KEY = 'anto.notes.sort';
const SPLIT_KEY = 'anto.notes.split';
const TASK_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/;
const ANY_MARKER = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;

const loadPref = (key, fallback) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};
const savePref = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 存不进去就只在这次会话里生效 */
  }
};

const TEMPLATES = {
  blank: () => ({ title: '', body: '', tags: [] }),
  daily: () => {
    const key = toKey();
    return {
      title: `${fmtMonthDay(key)} ${fmtWeekday(key)}`,
      tags: ['日记'],
      body: `# ${fmtMonthDay(key)} ${fmtWeekday(key)}\n\n## 今天做了什么\n\n- \n\n## 值得记下来的\n\n- \n\n## 明天想做的\n\n- [ ] \n`,
    };
  },
  meeting: () => ({
    title: '会议记录',
    tags: [],
    body: '# 会议记录\n\n- **时间**：\n- **参与人**：\n- **主题**：\n\n## 讨论要点\n\n- \n\n## 结论\n\n- \n\n## 待办\n\n- [ ] \n',
  }),
  reading: () => ({
    title: '读书笔记',
    tags: [],
    body: '# 读书笔记\n\n- **书名**：\n- **作者**：\n- **评分**：\n\n## 为什么读这本书\n\n\n## 摘录\n\n> \n\n## 我的想法\n\n- \n\n## 想行动的\n\n- [ ] \n',
  }),
};

/** 字数：中文字符和英文单词分开数 */
function countWords(text) {
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const words = (text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ').match(/[A-Za-z0-9_]+/g) ?? []).length;
  return { cjk, words };
}

export function mount(root, ctx) {
  const offs = [];
  let currentId = null;
  let notebookFilter = null;
  let tagFilter = null;
  let pinnedOnly = false;
  const pref = (key, allowed, fallback) => (allowed.includes(loadPref(key, fallback)) ? loadPref(key, fallback) : fallback);
  let view = pref(VIEW_KEY, ['edit', 'split', 'read'], 'split');
  let sort = pref(SORT_KEY, ['updated', 'created', 'title'], 'updated');

  // 当前这篇的草稿：输入框里的内容以它为准，保存时整份提交
  const draft = { title: '', body: '', tags: [], loadedAt: null };
  let dirty = false;
  const findNote = (id) => getState().notes.find((note) => note.id === id && !note.deletedAt) ?? null;

  /* ============================================================
     左栏：入口、笔记本、标签
     ============================================================ */
  const allButton = h('a', { class: 'nav-item', href: href('/notes') }, icon('notebook'), h('span', { class: 'nav-label' }, '全部笔记'), h('span', { class: 'badge' }));
  const pinnedButton = h('a', { class: 'nav-item', href: href('/notes', { pin: '1' }) }, icon('pin'), h('span', { class: 'nav-label' }, '已置顶'), h('span', { class: 'badge' }));
  const notebookList = h('div', { class: 'nav-list' });
  const tagList = h('div', { class: 'notes-nav-tags' });
  const navFoot = h('div', { class: 'notes-nav-foot tiny muted' });
  const nav = h(
    'nav',
    { class: 'notes-nav', 'aria-label': '笔记本' },
    h('div', { class: 'nav-list' }, allButton, pinnedButton),
    h(
      'div',
      { class: 'notes-nav-section' },
      h('div', { class: 'sidebar-label' }, h('span', {}, '笔记本'), iconButton('plus', { label: '新建笔记本', size: 'xs', onClick: () => createNotebook() })),
      notebookList,
    ),
    h('div', { class: 'notes-nav-section' }, h('div', { class: 'sidebar-label' }, h('span', {}, '标签')), tagList),
    navFoot,
  );

  function notebookName(id) {
    const book = getState().notebooks.find((item) => item.id === id);
    return book ? `${book.emoji ? `${book.emoji} ` : ''}${book.name}` : '';
  }

  function renderNav() {
    const state = getState();
    const notes = state.notes.filter((note) => !note.deletedAt);
    allButton.querySelector('.badge').textContent = String(notes.length);
    pinnedButton.querySelector('.badge').textContent = String(notes.filter((note) => note.pinned).length);
    allButton.classList.toggle('on', !notebookFilter && !tagFilter && !pinnedOnly);
    pinnedButton.classList.toggle('on', pinnedOnly);
    reconcile(
      notebookList,
      [...state.notebooks].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
      {
        create: (book) =>
          h(
            'a',
            { class: 'nav-item notes-nav-book', dataset: { id: book.id } },
            h('span', { class: 'notes-nav-book-icon' }),
            h('span', { class: 'nav-label' }),
            h('span', { class: 'badge' }),
            h('button', { class: 'btn btn-ghost btn-icon btn-xs notes-nav-more', type: 'button', 'aria-label': '笔记本操作' }, icon('more-horizontal', { size: 13 })),
          ),
        update: (node, book) => {
          node.href = href('/notes', { nb: book.id });
          node.classList.toggle('on', notebookFilter === book.id);
          node.querySelector('.notes-nav-book-icon').textContent = book.emoji || '';
          node.querySelector('.notes-nav-book-icon').classList.toggle('is-dot', !book.emoji);
          node.querySelector('.nav-label').textContent = book.name;
          node.querySelector('.badge').textContent = String(notes.filter((note) => note.notebookId === book.id).length);
          node.querySelector('.notes-nav-more').onclick = (event) => {
            event.preventDefault();
            event.stopPropagation();
            notebookMenu(book, event.currentTarget);
          };
        },
      },
    );
    const tags = new Map();
    for (const note of notes) for (const tag of note.tags ?? []) tags.set(tag, (tags.get(tag) ?? 0) + 1);
    reconcile(
      tagList,
      [...tags.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh')).slice(0, 12),
      {
        key: (tag) => tag.name,
        create: (tag) => h('a', { class: 'sidebar-tag' }, icon('hash'), h('span', { class: 'sb-text' }), h('span', { class: 'count' })),
        update: (node, tag) => {
          node.href = href('/notes', { tag: tag.name });
          node.classList.toggle('on', tagFilter === tag.name);
          node.querySelector('.sb-text').textContent = tag.name;
          node.querySelector('.count').textContent = String(tag.count);
        },
      },
    );
    const weekAgo = Date.now() - 7 * 86400000;
    navFoot.textContent = `共 ${notes.length} 篇 · 本周新增 ${notes.filter((note) => Date.parse(note.createdAt) >= weekAgo).length} 篇`;
  }

  function notebookMenu(book, anchor) {
    menu({
      anchor,
      placement: 'bottom-start',
      items: [
        { label: '重命名', icon: 'pencil', onClick: async () => {
          const name = await promptDialog({ title: '重命名笔记本', label: '名称', value: book.name, validate: (text) => (text ? '' : '请输入名称') });
          if (name) await update('notebooks', book.id, { name }).catch(() => {});
        } },
        { label: '在下面新建一篇', icon: 'plus', onClick: () => createNote('blank', { notebookId: book.id }) },
        { type: 'separator' },
        { label: '删除笔记本', icon: 'trash', danger: true, onClick: async () => {
          const ok = await confirmDialog({ title: `删除笔记本「${book.name}」？`, message: '里面的笔记不会被删除，会变成「未分类」。', confirmText: '删除', danger: true });
          if (ok) await remove('notebooks', book.id).catch(() => {});
        } },
      ],
    });
  }

  async function createNotebook({ assignCurrent = false } = {}) {
    const name = await promptDialog({ title: '新建笔记本', label: '名称', placeholder: '比如：工作、生活', validate: (text) => (text ? '' : '请输入名称') });
    if (!name) return null;
    const book = await add('notebooks', { name }).catch(() => null);
    if (!book) return null;
    // 在编辑器里建的：直接把当前这篇放进去，不打断写作；在左栏建的：跳到这个笔记本
    if (assignCurrent && currentId) await update('notes', currentId, { notebookId: book.id }).catch(() => {});
    else navigate(href('/notes', { nb: book.id }));
    return book;
  }

  /* ============================================================
     中栏：搜索、排序、笔记列表
     ============================================================ */
  const search = h('input', { class: 'input', type: 'search', placeholder: '搜索笔记…', 'aria-label': '搜索笔记' });
  const clearSearch = h('button', { class: 'search-clear hidden', type: 'button', 'aria-label': '清除搜索', onClick: () => { search.value = ''; onSearch(''); } }, icon('x', { size: 14 }));
  const sortButton = h('button', { class: 'chip filter-button', type: 'button', 'aria-label': '排序方式', onClick: (event) => sortMenu(event.currentTarget) });
  const navToggle = iconButton('panel-left', { label: '笔记本与标签', size: 'sm', cls: 'notes-nav-toggle', onClick: (event) => navMenu(event.currentTarget) });
  const backButton = iconButton('arrow-right', { label: '返回笔记列表', size: 'sm', cls: 'notes-back', onClick: () => navigate(href('/notes')) });
  // 返回按钮放在编辑器的标题栏里：窄窗口下列表栏是隐藏的，放在列表栏里就点不到了
  backButton.style.transform = 'rotate(180deg)';
  const noteList = h('div', { class: 'note-list', role: 'listbox', 'aria-label': '笔记列表' });
  const listEmpty = h('div', { class: 'hidden' });
  const newButton = iconButton('plus', { label: '新建笔记', size: 'sm', cls: 'btn-soft notes-new', onClick: (event) => newNoteMenu(event.currentTarget) });
  function newNoteMenu(anchor) {
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        { label: '空白笔记', icon: 'file-text', onClick: () => createNote('blank') },
        { label: '今日日记', icon: 'sun', onClick: () => createNote('daily') },
        { label: '会议记录', icon: 'layers', onClick: () => createNote('meeting') },
        { label: '读书笔记', icon: 'book-open', onClick: () => createNote('reading') },
      ],
    });
  }

  const SORTS = [
    { value: 'updated', label: '最近更新', icon: 'history' },
    { value: 'created', label: '创建时间', icon: 'calendar' },
    { value: 'title', label: '标题', icon: 'type' },
  ];
  function sortMenu(anchor) {
    menu({ anchor, placement: 'bottom-end', minWidth: 0, items: SORTS.map((item) => ({ label: item.label, icon: item.icon, checked: sort === item.value, onClick: () => { sort = item.value; savePref(SORT_KEY, sort); renderList(); } })) });
  }

  // 窄屏时左栏收进这个菜单
  function navMenu(anchor) {
    const state = getState();
    const notes = state.notes.filter((note) => !note.deletedAt);
    menu({
      anchor,
      placement: 'bottom-start',
      items: [
        { label: `全部笔记（${notes.length}）`, icon: 'notebook', checked: !notebookFilter && !tagFilter && !pinnedOnly, onClick: () => navigate(href('/notes')) },
        { label: `已置顶（${notes.filter((note) => note.pinned).length}）`, icon: 'pin', checked: pinnedOnly, onClick: () => navigate(href('/notes', { pin: '1' })) },
        ...(state.notebooks.length ? [{ type: 'separator' }, { type: 'label', label: '笔记本' }] : []),
        ...state.notebooks.map((book) => ({ label: book.name, checked: notebookFilter === book.id, onClick: () => navigate(href('/notes', { nb: book.id })) })),
      ],
    });
  }

  function onSearch(text) {
    clearSearch.classList.toggle('hidden', !text);
    renderList();
  }
  search.addEventListener('input', () => onSearch(search.value));
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      search.value = '';
      onSearch('');
      search.blur();
    }
  });

  function passesFilters(note) {
    if (note.deletedAt) return false;
    if (notebookFilter && note.notebookId !== notebookFilter) return false;
    if (tagFilter && !(note.tags ?? []).includes(tagFilter)) return false;
    if (pinnedOnly && !note.pinned) return false;
    return true;
  }

  function visibleNotes() {
    const text = search.value.trim().toLowerCase();
    const key = (note) => (sort === 'created' ? note.createdAt ?? '' : sort === 'title' ? (note.title || '~~~') : note.updatedAt ?? '');
    return getState().notes
      .filter((note) => passesFilters(note) && (!text || `${note.title}\n${note.body}\n${(note.tags ?? []).join(' ')}`.toLowerCase().includes(text)))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || key(b).localeCompare(key(a), 'zh'));
  }

  function renderList() {
    const notes = visibleNotes();
    const text = search.value.trim();
    sortButton.replaceChildren(icon(SORTS.find((item) => item.value === sort).icon, { size: 14 }), SORTS.find((item) => item.value === sort).label, icon('chevron-down', { size: 13 }));
    reconcile(noteList, notes, {
      create: (note) =>
        h(
          'a',
          { class: 'note-item', role: 'option', dataset: { id: note.id } },
          h('div', { class: 'note-item-title' }),
          h('div', { class: 'note-item-excerpt' }),
          h('div', { class: 'note-item-meta' }),
        ),
      update: (node, note) => {
        node.href = href(`/note/${encodeURIComponent(note.id)}`);
        node.classList.toggle('on', note.id === currentId);
        node.setAttribute('aria-selected', String(note.id === currentId));
        node.querySelector('.note-item-title').textContent = note.title || '无标题';
        node.querySelector('.note-item-title').classList.toggle('is-untitled', !note.title);
        // 搜索时优先显示命中位置附近的片段
        let snippet = excerpt(note.body, 64);
        if (text) {
          const at = note.body.toLowerCase().indexOf(text.toLowerCase());
          if (at >= 0) snippet = note.body.slice(Math.max(0, at - 24), at + 56).replace(/\s+/g, ' ').trim();
        }
        node.querySelector('.note-item-excerpt').textContent = snippet;
        node.querySelector('.note-item-excerpt').classList.toggle('hidden', !snippet);
        const meta = node.querySelector('.note-item-meta');
        const book = notebookName(note.notebookId);
        meta.replaceChildren(
          ...[
            note.pinned ? h('span', { class: 'note-item-pin', title: '已置顶' }, icon('pin', { size: 12 })) : null,
            h('span', {}, relTime(note.updatedAt)),
            book ? h('span', { class: 'note-item-book truncate' }, book) : null,
            ...(note.tags ?? []).slice(0, 3).map((tag) => h('span', { class: 'note-item-tag' }, `#${tag}`)),
          ].filter(Boolean),
        );
      },
    });

    listEmpty.classList.toggle('hidden', notes.length > 0);
    if (!notes.length) {
      const any = getState().notes.some((note) => !note.deletedAt);
      listEmpty.replaceChildren(
        any
          ? emptyState({ icon: 'search', title: '没有找到笔记', text: '换个关键词，或者清除筛选。', action: button('清除筛选', { onClick: () => { search.value = ''; onSearch(''); navigate(href('/notes')); } }) })
          : emptyState({ icon: 'notebook', title: '还没有笔记', text: '点右上角的＋，或者在右边挑一个模板。' }),
      );
    }
  }

  const listPane = h(
    'section',
    { class: 'notes-list-pane' },
    h('div', { class: 'notes-list-head' }, navToggle, h('div', { class: 'search grow' }, icon('search'), search, clearSearch), sortButton, newButton),
    noteList,
    listEmpty,
  );

  /* ============================================================
     右栏：编辑器
     ============================================================ */
  const noteTitle = h('input', { class: 'note-title', type: 'text', placeholder: '无标题', autocomplete: 'off', spellcheck: false, 'aria-label': '笔记标题' });
  const noteBody = h('textarea', { class: 'note-textarea', placeholder: '从一个字开始写，支持 Markdown', spellcheck: false, 'aria-label': '笔记正文' });
  const preview = h('div', { class: 'md note-preview' });
  const tagChips = h('span', { class: 'tag-chips' });
  const tagInput = h('input', { class: 'input-bare tag-input', type: 'text', placeholder: '添加标签', autocomplete: 'off', spellcheck: false, 'aria-label': '添加标签' });
  const saveState = h('span', { class: 'note-save', 'data-state': 'saved' }, h('i', { class: 'note-save-dot' }), h('span', {}, ''));
  const wordCount = h('span', { class: 'tnum' });
  const editedAt = h('span', {});
  const notebookButton = h('button', { class: 'note-meta-btn', type: 'button', onClick: (event) => notebookPicker(event.currentTarget) });
  const pinButton = iconButton('pin', { label: '置顶', size: 'sm', onClick: () => currentId && update('notes', currentId, { pinned: !findNote(currentId)?.pinned }).catch(() => {}) });

  const viewSwitch = segmented({
    ariaLabel: '编辑器显示方式',
    options: [
      { value: 'edit', label: '编辑', icon: 'pencil' },
      { value: 'split', label: '分栏', icon: 'panel-right' },
      { value: 'read', label: '阅读', icon: 'eye' },
    ],
    value: view,
    onChange: (value) => {
      view = value;
      savePref(VIEW_KEY, view);
      applyView();
      if (view !== 'read') noteBody.focus();
    },
  });

  const fmtButton = (label, title, run, text = false) =>
    h('button', { class: cx('notes-tool', text && 'notes-tool-text'), type: 'button', title, 'aria-label': title, onClick: run }, text ? label : icon(label, { size: 16 }));
  const toolbar = h(
    'div',
    { class: 'notes-tools', role: 'toolbar', 'aria-label': '格式' },
    fmtButton('bold', '粗体（⌘B）', () => wrap('**', '加粗')),
    fmtButton('italic', '斜体（⌘I）', () => wrap('_', '斜体')),
    fmtButton('strikethrough', '删除线', () => wrap('~~', '删除线')),
    fmtButton('code', '行内代码（⇧⌘K）', () => wrap('`', '代码')),
    h('span', { class: 'notes-tool-sep' }),
    fmtButton('heading-1', '一级标题', () => setHeading(1)),
    fmtButton('heading-2', '二级标题', () => setHeading(2)),
    fmtButton('heading-3', '三级标题', () => setHeading(3)),
    h('span', { class: 'notes-tool-sep' }),
    fmtButton('quote', '引用', () => toggleList('> ', (line) => /^\s*>/.test(line))),
    fmtButton('list', '无序列表', () => toggleList('- ', (line) => /^\s*[-*+]\s+(?!\[)/.test(line))),
    fmtButton('list-checks', '任务列表', () => toggleList('- [ ] ', (line) => TASK_LINE.test(line))),
    fmtButton('code', '代码块', () => wrapBlock('```\n', '\n```', '代码')),
    fmtButton('link', '链接', () => wrapLink()),
    fmtButton('table', '表格', () => insertBlock('| 列一 | 列二 | 列三 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |')),
    fmtButton('minus', '分割线', () => insertBlock('---')),
  );

  const outlineButton = iconButton('list', { label: '大纲', size: 'sm', tip: '大纲', onClick: (event) => outlineMenu(event.currentTarget) });
  const moreButton = iconButton('more-horizontal', { label: '更多操作', size: 'sm', onClick: (event) => moreMenu(event.currentTarget) });
  const editor = h(
    'section',
    { class: 'notes-editor', 'data-view': view },
    h(
      'div',
      { class: 'notes-editor-head' },
      h('div', { class: 'notes-editor-head-top' }, backButton, viewSwitch.el, h('div', { class: 'grow' }), notebookButton, pinButton, outlineButton, moreButton),
      toolbar,
    ),
    h(
      'div',
      { class: 'notes-editor-paper' },
      noteTitle,
      h('div', { class: 'note-tags' }, tagChips, tagInput),
      h(
        'div',
        { class: 'note-body', style: { '--split': loadPref(SPLIT_KEY, '50%') } },
        noteBody,
        h('div', { class: 'note-split-bar', title: '拖动调整比例' }),
        preview,
      ),
    ),
    h('div', { class: 'notes-editor-foot' }, saveState, h('span', { class: 'notes-foot-sep' }, '·'), wordCount, h('span', { class: 'notes-foot-sep' }, '·'), editedAt),
  );

  /* ---------- 没有选中笔记时的引导 ---------- */
  const templateCard = (key, iconName, title, text) =>
    h(
      'button',
      { class: 'note-template card card-hover', type: 'button', onClick: () => createNote(key) },
      h('div', { class: 'note-template-icon' }, icon(iconName, { size: 20 })),
      h('div', { class: 'note-template-title' }, title),
      h('div', { class: 'note-template-text' }, text),
    );
  const blank = h(
    'div',
    { class: 'notes-blank' },
    h('div', { class: 'notes-blank-mark' }, icon('notebook', { size: 28 })),
    h('div', { class: 'notes-blank-title' }, '记点什么'),
    h('div', { class: 'notes-blank-text' }, '选一个模板开始，或者直接写一篇空白的。'),
    h(
      'div',
      { class: 'notes-templates' },
      templateCard('blank', 'file-text', '空白笔记', '从零开始写'),
      templateCard('daily', 'sun', '今日日记', '今天做了什么、记下了什么'),
      templateCard('meeting', 'layers', '会议记录', '要点、结论和待办'),
      templateCard('reading', 'book-open', '读书笔记', '摘录和自己的想法'),
    ),
  );
  const editorPane = h('div', { class: 'notes-editor-pane' }, editor, blank);

  /* ---------- 编辑 / 分栏 / 阅读 ---------- */
  function applyView() {
    editor.dataset.view = view;
    viewSwitch.set(view);
    if (view !== 'edit') renderPreview();
  }

  /* ---------- 保存 ---------- */
  let saving = null;
  // 草稿每改一次加一：保存返回时用它判断"存下的还是不是现在这份"
  let draftVersion = 0;
  async function saveNow() {
    if (!currentId || !dirty) return;
    const id = currentId;
    const version = draftVersion;
    const payload = { title: draft.title, body: draft.body, tags: [...draft.tags] };
    paintSave('saving');
    try {
      const item = await update('notes', id, payload, { silent: true });
      if (version === draftVersion) {
        dirty = false;
        draft.loadedAt = item.updatedAt;
        renderMeta();
        paintSave('saved');
      }
    } catch {
      if (version === draftVersion) paintSave('error');
    }
  }
  const saveSoon = debounce(() => {
    saving = saveNow();
  }, 500);
  async function flushSave() {
    saveSoon.cancel();
    if (dirty) {
      saving = saveNow();
      await saving;
    } else if (saving) {
      await saving.catch(() => {});
    }
    saving = null;
  }
  function paintSave(state) {
    saveState.dataset.state = state;
    saveState.querySelector('span').textContent = {
      saved: draft.loadedAt ? `已保存 ${relTime(draft.loadedAt)}` : '已保存',
      saving: '保存中…',
      error: '保存失败',
      typing: '未保存',
    }[state];
  }

  /* ---------- 草稿 ---------- */
  function loadDraft(note) {
    draftVersion += 1;
    draft.title = note?.title ?? '';
    draft.body = note?.body ?? '';
    draft.tags = [...(note?.tags ?? [])];
    draft.loadedAt = note?.updatedAt ?? null;
    dirty = false;
    noteTitle.value = draft.title;
    noteBody.value = draft.body;
    noteBody.scrollTop = 0;
    preview.scrollTop = 0;
    renderTags();
    renderPreview();
    renderMeta();
    paintSave('saved');
  }

  function markDirty() {
    draftVersion += 1;
    dirty = true;
    paintSave('typing');
    saveSoon();
    renderMeta();
  }

  noteTitle.addEventListener('input', () => {
    draft.title = noteTitle.value;
    markDirty();
    // 标题变了列表里也要跟着变，不等保存
    const node = noteList.querySelector(`.note-item[data-id="${currentId}"] .note-item-title`);
    if (node) node.textContent = draft.title || '无标题';
  });
  noteTitle.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      noteBody.focus();
      noteBody.setSelectionRange(0, 0);
    }
  });

  const renderPreviewSoon = debounce(() => { if (view !== 'edit') renderPreview(); }, 120);
  noteBody.addEventListener('input', () => {
    draft.body = noteBody.value;
    markDirty();
    renderPreviewSoon();
  });
  noteBody.addEventListener('scroll', () => {
    if (view !== 'split') return;
    const ratio = noteBody.scrollTop / Math.max(1, noteBody.scrollHeight - noteBody.clientHeight);
    preview.scrollTop = ratio * (preview.scrollHeight - preview.clientHeight);
  });
  noteBody.addEventListener('keydown', (event) => {
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key.toLowerCase() === 'b') { event.preventDefault(); wrap('**', '加粗'); }
    else if (command && event.key.toLowerCase() === 'i') { event.preventDefault(); wrap('_', '斜体'); }
    else if (command && event.shiftKey && event.key.toLowerCase() === 'k') { event.preventDefault(); wrap('`', '代码'); }
    else if (event.key === 'Tab' && !event.isComposing) { event.preventDefault(); edit((value, start, end) => ({ value: `${value.slice(0, start)}  ${value.slice(end)}`, sel: [start + 2, start + 2] })); }
  });

  /* ---------- 格式工具：都是对 textarea 的选区做文本变换 ---------- */
  function edit(fn) {
    if (document.activeElement !== noteBody) noteBody.focus();
    const start = noteBody.selectionStart;
    const end = noteBody.selectionEnd;
    const result = fn(noteBody.value, start, end);
    if (!result) return;
    noteBody.value = result.value;
    noteBody.setSelectionRange(result.sel[0], result.sel[1]);
    draft.body = result.value;
    markDirty();
    renderPreviewSoon();
    noteBody.focus();
  }
  const wrap = (mark, placeholder) =>
    edit((value, start, end) => {
      const selected = value.slice(start, end) || placeholder;
      return { value: `${value.slice(0, start)}${mark}${selected}${mark}${value.slice(end)}`, sel: [start + mark.length, start + mark.length + selected.length] };
    });
  const wrapBlock = (before, after, placeholder) =>
    edit((value, start, end) => {
      const selected = value.slice(start, end) || placeholder;
      const lead = start > 0 && value[start - 1] !== '\n' ? '\n\n' : '';
      const tail = value[end] && value[end] !== '\n' ? '\n\n' : '\n';
      const at = start + lead.length;
      return { value: `${value.slice(0, start)}${lead}${before}${selected}${after}${tail}${value.slice(end)}`, sel: [at + before.length, at + before.length + selected.length] };
    });
  const wrapLink = () =>
    edit((value, start, end) => {
      const selected = value.slice(start, end) || '链接文字';
      const at = start + 1 + selected.length + 1;
      return { value: `${value.slice(0, start)}[${selected}](https://)${value.slice(end)}`, sel: [at, at + 'https://'.length] };
    });
  // 给选区覆盖到的每一行加 / 去掉前缀（列表符号、引用符）：全都带上了就去掉，否则都加上
  const toggleList = (prefix, marked) =>
    edit((value, start, end) => {
      const from = value.lastIndexOf('\n', start - 1) + 1;
      let to = value.indexOf('\n', end);
      if (to < 0) to = value.length;
      const lines = value.slice(from, to).split('\n');
      const allMarked = lines.every((line) => !line.trim() || marked(line));
      const out = lines
        .map((line) => {
          if (!line.trim()) return line;
          const bare = line.replace(ANY_MARKER, '$1').replace(/^\s*>\s?/, '').replace(/^\s+/, '');
          return allMarked ? bare : `${prefix}${bare}`;
        })
        .join('\n');
      return { value: `${value.slice(0, from)}${out}${value.slice(to)}`, sel: [from, from + out.length] };
    });
  // 给光标所在的行设标题；已经是这一级标题就去掉
  function setHeading(level) {
    edit((value, start) => {
      const from = value.lastIndexOf('\n', start - 1) + 1;
      let to = value.indexOf('\n', from);
      if (to < 0) to = value.length;
      const raw = value.slice(from, to);
      const text = raw.replace(/^#{1,6}\s+/, '');
      const current = /^(#{1,6})\s+/.exec(raw);
      const next = current && current[1].length === level ? text : `${'#'.repeat(level)} ${text}`;
      return { value: `${value.slice(0, from)}${next}${value.slice(to)}`, sel: [from + next.length, from + next.length] };
    });
  }
  const insertBlock = (text) =>
    edit((value, start, end) => {
      const lead = start > 0 && value[start - 1] !== '\n' ? '\n\n' : '';
      const tail = value[end] && value[end] !== '\n' ? '\n\n' : '\n';
      const at = start + lead.length + text.length;
      return { value: `${value.slice(0, start)}${lead}${text}${tail}${value.slice(end)}`, sel: [at, at] };
    });

  /* ---------- 预览 ---------- */
  function renderPreview() {
    preview.innerHTML = renderMarkdown(draft.body);
    preview.classList.toggle('is-empty', !draft.body.trim());
    for (const block of preview.querySelectorAll('.md-code')) block.prepend(h('button', { class: 'md-copy', type: 'button' }, '复制'));
  }
  preview.addEventListener('click', async (event) => {
    const copy = event.target.closest('.md-copy');
    if (copy) {
      const code = copy.closest('.md-code')?.querySelector('code')?.textContent ?? '';
      if (await copyText(code)) {
        copy.textContent = '已复制';
        setTimeout(() => { copy.textContent = '复制'; }, 1500);
      }
      return;
    }
    // 点任务列表项：在源文本里切换 [ ] / [x]
    const item = event.target.closest('li.md-task');
    if (!item) return;
    const index = [...preview.querySelectorAll('li.md-task')].indexOf(item);
    let seen = -1;
    const lines = draft.body.split('\n').map((line) => {
      if (!TASK_LINE.test(line)) return line;
      seen += 1;
      return seen === index ? line.replace(TASK_LINE, (_, lead, mark) => `${lead}[${mark === ' ' ? 'x' : ' '}]`) : line;
    });
    if (seen < index) return;
    const top = noteBody.scrollTop;
    draft.body = lines.join('\n');
    noteBody.value = draft.body;
    noteBody.scrollTop = top;
    markDirty();
    renderPreview();
  });

  /* ---------- 大纲 ---------- */
  function outlineMenu(anchor) {
    const list = toc(draft.body);
    menu({
      anchor,
      placement: 'bottom-end',
      items: list.length
        ? list.map((item) => ({
            label: item.text,
            className: 'menu-item-outline',
            style: { paddingLeft: `${9 + (item.level - 1) * 14}px` },
            onClick: () => jumpToHeading(item.text),
          }))
        : [{ label: '这篇笔记还没有标题', disabled: true }],
    });
  }
  function jumpToHeading(text) {
    const at = draft.body.split('\n').findIndex((line) => line.replace(/^#{1,6}\s+/, '').trim() === text);
    if (at < 0) return;
    if (view === 'edit') {
      const lineHeight = parseFloat(getComputedStyle(noteBody).lineHeight) || 27;
      noteBody.scrollTop = Math.max(0, (at - 1) * lineHeight);
      noteBody.focus();
    } else {
      const target = [...preview.querySelectorAll('h1, h2, h3, h4, h5, h6')].find((node) => node.textContent.trim() === text);
      target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  /* ---------- 标签 ---------- */
  function renderTags() {
    tagChips.replaceChildren(
      ...draft.tags.map((name) =>
        h(
          'span',
          { class: 'tag-chip' },
          `#${name}`,
          h('button', { class: 'tag-chip-remove', type: 'button', 'aria-label': `移除标签 ${name}`, onClick: () => { draft.tags = draft.tags.filter((item) => item !== name); renderTags(); markDirty(); } }, icon('x', { size: 11 })),
        ),
      ),
    );
  }
  function addTag(raw) {
    const name = String(raw ?? '').trim().replace(/^#+/, '').replace(/[,，]$/, '');
    if (name && !draft.tags.includes(name)) {
      draft.tags = [...draft.tags, name];
      renderTags();
      markDirty();
    }
    tagInput.value = '';
  }
  tagInput.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === ',' || event.key === '，' || event.key === ' ') { event.preventDefault(); addTag(tagInput.value); }
    else if (event.key === 'Backspace' && !tagInput.value && draft.tags.length) { draft.tags = draft.tags.slice(0, -1); renderTags(); markDirty(); }
  });
  tagInput.addEventListener('blur', () => addTag(tagInput.value));

  /* ---------- 元信息：笔记本、置顶、更多 ---------- */
  function renderMeta() {
    const note = findNote(currentId);
    const name = notebookName(note?.notebookId);
    notebookButton.replaceChildren(icon('folder', { size: 14 }), h('span', { class: 'truncate' }, name || '未分类'), icon('chevrons-up-down', { size: 13 }));
    pinButton.classList.toggle('is-on', Boolean(note?.pinned));
    pinButton.setAttribute('aria-label', note?.pinned ? '取消置顶' : '置顶');
    pinButton.setAttribute('aria-pressed', String(Boolean(note?.pinned)));
    const { cjk, words } = countWords(draft.body);
    wordCount.textContent = [cjk ? `${cjk} 字` : '', words ? `${words} 词` : ''].filter(Boolean).join(' · ') || '0 字';
    editedAt.textContent = draft.loadedAt ? `最后编辑 ${relTime(draft.loadedAt)}` : '';
  }

  function notebookPicker(anchor) {
    const state = getState();
    const note = findNote(currentId);
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        { label: '未分类', checked: !note?.notebookId, onClick: () => update('notes', currentId, { notebookId: null }).catch(() => {}) },
        ...[...state.notebooks].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((book) => ({ label: book.name, checked: book.id === note?.notebookId, onClick: () => update('notes', currentId, { notebookId: book.id }).catch(() => {}) })),
        { type: 'separator' },
        { label: '新建笔记本…', icon: 'plus', onClick: () => createNotebook({ assignCurrent: true }) },
      ],
    });
  }

  function moreMenu(anchor) {
    const note = findNote(currentId);
    if (!note) return;
    menu({
      anchor,
      placement: 'bottom-end',
      items: [
        { label: '复制 Markdown', icon: 'copy', onClick: async () => { flushSave(); if (await copyText(`${draft.title ? `${draft.title}\n\n` : ''}${draft.body}`)) toast.success('已复制'); } },
        { label: '复制纯文本', icon: 'file-text', onClick: async () => { await flushSave(); if (await copyText(stripMarkdown(draft.body))) toast.success('已复制'); } },
        { label: '导出为 .md 文件', icon: 'download', onClick: () => { flushSave(); download(`${note.title || '无标题'}.md`, `${draft.body.trimEnd()}\n`, 'text/markdown'); } },
        { type: 'separator' },
        { label: '移入回收站', icon: 'trash', danger: true, onClick: deleteNote },
      ],
    });
  }

  async function deleteNote() {
    const note = findNote(currentId);
    if (!note) return;
    const ok = await confirmDialog({ title: '删除这篇笔记？', message: '会移入回收站，可以随时恢复。', confirmText: '删除', danger: true });
    if (!ok) return;
    const { id, title } = note;
    const rest = visibleNotes().filter((item) => item.id !== id);
    dirty = false;
    saveSoon.cancel();
    select(rest[0]?.id ?? null);
    remove('notes', id)
      .then(() => toast.undo(`已删除「${title || '无标题'}」`, async () => { await restore('notes', id).catch(() => {}); navigate(href(`/note/${encodeURIComponent(id)}`)); }))
      .catch(() => {});
  }

  /* ---------- 分栏比例 ---------- */
  const splitBar = editor.querySelector('.note-split-bar');
  splitBar.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    splitBar.setPointerCapture(event.pointerId);
    const body = editor.querySelector('.note-body');
    const move = (e) => {
      const rect = body.getBoundingClientRect();
      const ratio = Math.min(0.8, Math.max(0.2, (e.clientX - rect.left) / rect.width));
      body.style.setProperty('--split', `${ratio * 100}%`);
    };
    const up = () => {
      savePref(SPLIT_KEY, body.style.getPropertyValue('--split') || '50%');
      splitBar.removeEventListener('pointermove', move);
      splitBar.removeEventListener('pointerup', up);
    };
    splitBar.addEventListener('pointermove', move);
    splitBar.addEventListener('pointerup', up);
  });

  /* ============================================================
     选择、新建、同步
     ============================================================ */
  function select(id) {
    flushSave();
    const changing = id !== currentId;
    currentId = id;
    const note = findNote(id);
    editorPane.classList.toggle('has-note', Boolean(note));
    layout.classList.toggle('has-note', Boolean(note));
    if (note) {
      if (changing || note.updatedAt !== draft.loadedAt) loadDraft(note);
      applyView();
      if (changing) noteBody.focus({ preventScroll: true });
    }
    renderList();
    renderMeta();
  }

  async function createNote(kind = 'blank', extra = {}) {
    await flushSave();
    const template = (TEMPLATES[kind] ?? TEMPLATES.blank)();
    // 正在按笔记本筛选时，新笔记默认放进这个笔记本
    const notebookId = extra.notebookId ?? (notebookFilter && !tagFilter && !pinnedOnly ? notebookFilter : null);
    try {
      const note = await add('notes', { ...template, ...extra, notebookId });
      navigate(href(`/note/${encodeURIComponent(note.id)}`), { replace: true });
      return note;
    } catch {
      return null;
    }
  }

  // 别处（其它窗口、今日页）改了笔记：本地没有未保存的修改时才跟着刷新
  function onNotesChange() {
    renderNav();
    if (!currentId) { renderList(); return; }
    const note = findNote(currentId);
    if (!note) {
      if (!dirty) select(visibleNotes()[0]?.id ?? null);
      else navigate(href('/notes'), { replace: true });
      return;
    }
    renderList();
    if (dirty) return;
    if (note.updatedAt !== draft.loadedAt) loadDraft(note);
    else renderMeta();
  }

  /* ---------- 地址 → 界面 ---------- */
  let pendingCreate = null;
  async function apply(next) {
    if (next.name === 'note') {
      select(next.params.id);
      return;
    }
    const query = next.query;
    if (query.get('new') === '1') {
      // 全局快捷键 M：建一篇空白笔记并跳过去（连按时不重复创建）
      pendingCreate ??= createNote('blank').finally(() => { pendingCreate = null; });
      return;
    }
    const nb = query.get('nb') || null;
    const tag = query.get('tag') || null;
    const pin = query.get('pin') === '1';
    notebookFilter = nb && getState().notebooks.some((book) => book.id === nb) ? nb : null;
    tagFilter = tag;
    pinnedOnly = pin;
    renderNav();
    // 窄屏一次只显示一栏：先看列表，点哪篇再进编辑器
    if (window.innerWidth <= 860) {
      select(null);
      return;
    }
    // 正在看的这篇还在筛选范围内就继续看；否则打开列表里的第一篇（列表为空时显示模板引导）
    const current = currentId ? findNote(currentId) : null;
    if (current && passesFilters(current)) select(current.id);
    else select(visibleNotes()[0]?.id ?? null);
  }

  /* ---------- 列表键盘：上下切换选中的笔记 ---------- */
  listPane.addEventListener('keydown', (event) => {
    if (event.isComposing || isTyping(event.target)) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const notes = visibleNotes();
    if (!notes.length) return;
    event.preventDefault();
    const index = notes.findIndex((note) => note.id === currentId);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = index < 0 ? notes[0] : notes[(index + step + notes.length) % notes.length];
    navigate(href(`/note/${encodeURIComponent(next.id)}`));
  });

  /* ---------- 组装 ---------- */
  const layout = h('div', { class: 'notes-layout' }, nav, listPane, editorPane);
  const main = page({ flush: true, cls: 'notes-page' }, layout);
  root.append(main);
  applyView();

  offs.push(subscribe([() => getState().notes, () => getState().notebooks], onNotesChange));
  apply(ctx);

  return {
    update: apply,
    unmount() {
      for (const off of offs) off();
      flushSave();
    },
  };
}
