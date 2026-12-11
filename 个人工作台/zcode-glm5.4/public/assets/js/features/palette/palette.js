// 命令面板（⌘K / Ctrl+K）：一处搜索任务、笔记、待办，也能直接跳转、执行常用操作。
//
//   openPalette(initialQuery = '')   打开面板；面板已经开着时，不带参数再调用一次就是关闭
//
// 面板挂在 #palette-root，并登记到浮层栈：Esc 和点击面板外面由 core/overlay.js 统一关闭。
import { h, normalizeKey, scrollIntoViewIfNeeded } from '../../core/dom.js';
import { dueInfo, relDate } from '../../core/dates.js';
import { hotkeyLabel, listHotkeys } from '../../core/hotkeys.js';
import { icon } from '../../core/icons.js';
import { pushOverlay, removeOverlay } from '../../core/overlay.js';
import { navigate } from '../../core/router.js';
import { getState, saveSettings, subscribe } from '../../core/store.js';
import { kbd } from '../../core/ui.js';
import { cx, esc } from '../../core/util.js';
import { focus } from '../focus/timer.js';
import { excerpt } from '../notes/markdown.js';
import { openTaskDrawer } from '../tasks/drawer.js';

const RECENT_LIMIT = 5; // 没有输入时，每类内容最多显示几条
const MATCH_LIMIT = 8; // 有输入时，每类内容最多显示几条
const TOTAL_LIMIT = 30; // 任务 + 笔记 + 待办合计的上限
const EXCERPT_SOURCE = 2000; // 笔记正文可能很长，取摘要只看开头这一段

/** 「跳转」一组的去处，图标和侧边栏保持一致 */
const JUMPS = [
  { label: '今日', iconName: 'sun', path: '/today' },
  { label: '任务', iconName: 'check-square', path: '/tasks' },
  { label: '看板', iconName: 'kanban', path: '/tasks/board' },
  { label: '笔记', iconName: 'notebook', path: '/notes' },
  { label: '项目', iconName: 'layers', path: '/projects' },
  { label: '回收站', iconName: 'trash', path: '/trash' },
  { label: '设置', iconName: 'settings', path: '/settings' },
];

/** 能搜到的三类内容。body 参与匹配，meta 是标题下面的一行小字 */
const TYPES = [
  {
    key: 'tasks',
    title: '任务',
    iconName: 'check-square',
    body: (task) => String(task.desc ?? ''),
    meta: (task, state) => {
      const project = task.projectId ? state.projects.find((item) => item.id === task.projectId) : null;
      return [
        project?.name,
        task.due ? dueInfo(task.due, state.today).text : null,
        task.status === 'done' ? '已完成' : null,
        ...(task.tags ?? []).map((tag) => `#${tag}`),
      ]
        .filter(Boolean)
        .join(' · ');
    },
    open: (task) => openTaskDrawer({ taskId: task.id }),
  },
  {
    key: 'notes',
    title: '笔记',
    iconName: 'file-text',
    body: (note) => String(note.body ?? ''),
    meta: (note, state) => {
      const book = note.notebookId ? state.notebooks.find((item) => item.id === note.notebookId) : null;
      return [
        book ? [book.emoji, book.name].filter(Boolean).join(' ') : null,
        ...(note.tags ?? []).map((tag) => `#${tag}`),
        excerpt(String(note.body ?? '').slice(0, EXCERPT_SOURCE)),
      ]
        .filter(Boolean)
        .join(' · ');
    },
    open: (note) => navigate(`/note/${encodeURIComponent(note.id)}`),
  },
  {
    key: 'todos',
    title: '待办',
    iconName: 'circle',
    meta: (todo, state) => [todo.date ? relDate(todo.date, state.today) : null, todo.done ? '已完成' : null].filter(Boolean).join(' · '),
    open: () => navigate('/today'),
  },
];

const bySortKey = (a, b) => a.sortKey[0] - b.sortKey[0] || a.sortKey[1] - b.sortKey[1] || a.sortKey[2] - b.sortKey[2];
const timeOf = (item) => Date.parse(item.updatedAt ?? item.createdAt ?? '') || 0;

/** 某个全局快捷键的键位文字，没注册时返回 null */
function hotkeyOf(description) {
  const binding = listHotkeys().find((item) => item.description === description);
  return binding ? hotkeyLabel(binding) : null;
}

/* ---------- 匹配 ---------- */

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 在 text 里不分大小写地找 query（re 是由它拼出来的正则），返回命中区间 [起点, 终点)，找不到返回 null */
function findRange(text, re) {
  const hit = re.exec(text);
  return hit ? [hit.index, hit.index + hit[0].length] : null;
}

/**
 * 子序列匹配：query 的每个字符按顺序出现在 text 里（不分大小写）。
 * 返回最紧凑的一处里各字符的位置，凑不齐返回 null。
 */
function fuzzyPositions(text, query) {
  const last = query.length - 1;
  // starts[k]：到目前为止，前 k + 1 个字符的一次匹配里最靠后的起点
  const starts = new Array(query.length).fill(-1);
  let best = null;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i].toLowerCase();
    // 从后往前更新，保证用到的前缀起点还是上一轮的
    for (let k = last; k >= 0; k -= 1) {
      if (char !== query[k]) continue;
      if (k === 0) starts[0] = i;
      else if (starts[k - 1] >= 0) starts[k] = starts[k - 1];
      if (k === last && starts[k] >= 0 && (!best || i - starts[k] < best[1] - best[0])) best = [starts[k], i];
    }
  }
  if (!best) return null;
  // 从起点正向再走一遍，取出每个字符的位置
  const positions = [];
  let at = best[0];
  for (let k = 0; k <= last; k += 1) {
    while (text[at].toLowerCase() !== query[k]) at += 1;
    positions.push(at);
    at += 1;
  }
  return positions;
}

/** 挨在一起的字符合成一段，高亮时不会碎成单字 */
function spansOf(positions) {
  const ranges = [];
  for (const at of positions) {
    const tail = ranges[ranges.length - 1];
    if (tail && tail[1] === at) tail[1] = at + 1;
    else ranges.push([at, at + 1]);
  }
  return ranges;
}

/**
 * 匹配度：0 标题里有、1 正文里有、2 标题里按顺序凑得齐；同一名次内越靠前（越紧凑）越靠前。
 * 返回 { rank, score, ranges }，ranges 是标题里要高亮的区间；不匹配返回 null。
 */
function match(title, body, re, query) {
  if (!query) return { rank: 0, score: 0, ranges: [] };
  const inTitle = findRange(title, re);
  if (inTitle) return { rank: 0, score: inTitle[0], ranges: [inTitle] };
  const inBody = findRange(body, re);
  if (inBody) return { rank: 1, score: inBody[0], ranges: [] };
  const positions = fuzzyPositions(title, query);
  if (!positions) return null;
  return { rank: 2, score: positions[positions.length - 1] - positions[0], ranges: spansOf(positions) };
}

/** 把 ranges 标成 <mark>。每一段分别转义再拼接，命中位置不会因为转义而错位 */
function highlight(text, ranges = []) {
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) out += esc(text.slice(at, start));
    out += `<mark>${esc(text.slice(start, end))}</mark>`;
    at = end;
  }
  return out + esc(text.slice(at));
}

/* ---------- 结果 ---------- */

/** 「跳转」和「操作」。search 是不显示出来、但可以搜到的词（路径、英文说法） */
function commands() {
  const settings = getState().settings;
  const status = focus.state.status;
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const timer =
    status === 'running'
      ? { label: '暂停专注', run: () => focus.pause() }
      : status === 'paused'
        ? { label: '继续专注', run: () => focus.resume() }
        : { label: '开始专注', run: () => focus.start() };
  return [
    ...JUMPS.map((jump) => ({ group: '跳转', iconName: jump.iconName, label: jump.label, search: jump.path, open: () => navigate(jump.path) })),
    { group: '操作', iconName: 'plus', label: '新建任务', search: 'task', kbdText: hotkeyOf('新建任务'), open: () => openTaskDrawer({ defaults: {} }) },
    { group: '操作', iconName: 'plus', label: '新建笔记', search: 'note', kbdText: hotkeyOf('新建笔记'), open: () => navigate('/notes?new=1') },
    { group: '操作', iconName: 'timer', label: timer.label, search: 'focus timer pomodoro', open: timer.run },
    // 全屏专注只是换个显示方式，计时进行中不单独给入口
    ...(status === 'running' ? [] : [{ group: '操作', iconName: 'maximize', label: '打开专注全屏', search: 'focus overlay fullscreen', open: () => focus.openOverlay() }]),
    {
      group: '操作',
      iconName: dark ? 'sun' : 'moon',
      label: dark ? '切换到浅色主题' : '切换到深色主题',
      search: 'theme dark light',
      open: () => saveSettings({ theme: dark ? 'light' : 'dark' }).catch(() => {}),
    },
  ].map((entry) => ({ ...entry, key: `${entry.group}:${entry.label}` }));
}

function contentEntries(type, re, query) {
  const state = getState();
  const entries = [];
  for (const item of state[type.key]) {
    if (item.deletedAt) continue;
    const title = String(item.title ?? '');
    const hit = match(title, type.body ? type.body(item) : '', re, query);
    if (!hit) continue;
    const meta = type.meta(item, state);
    // 命中在正文里、而且摘要里也看得到时，摘要里的那一段一并高亮
    const inMeta = hit.rank === 1 ? findRange(meta, re) : null;
    entries.push({
      key: `${type.key}:${item.id}`,
      iconName: type.iconName,
      label: title || '无标题',
      placeholder: !title,
      ranges: hit.ranges,
      meta,
      metaHtml: inMeta ? highlight(meta, [inMeta]) : null,
      sortKey: [hit.rank, hit.score, -timeOf(item)],
      open: () => type.open(item),
    });
  }
  return entries.sort(bySortKey);
}

/** 按输入算出要显示的分组：跳转 → 操作 → 任务 → 笔记 → 待办，空的分组不返回 */
function collect(raw) {
  const query = raw.trim().toLowerCase();
  const re = query ? new RegExp(escapeRegExp(query), 'iu') : null;
  const limit = query ? MATCH_LIMIT : RECENT_LIMIT;
  const found = commands().map((entry) => {
    const hit = match(entry.label, entry.search, re, query);
    return hit ? { ...entry, ranges: hit.ranges, sortKey: [hit.rank, hit.score, 0] } : null;
  });
  const content = TYPES.map((type) => ({ title: type.title, entries: contentEntries(type, re, query).slice(0, limit) }));
  // 三类内容合计不超过 TOTAL_LIMIT：多出来的从匹配度最低的开始去掉
  const dropped = new Set(content.flatMap((group) => group.entries).sort(bySortKey).slice(TOTAL_LIMIT));
  const groups = [
    { title: '跳转', entries: found.filter((entry) => entry && entry.group === '跳转') },
    { title: '操作', entries: found.filter((entry) => entry && entry.group === '操作') },
    ...content.map((group) => ({ title: group.title, entries: group.entries.filter((entry) => !dropped.has(entry)) })),
  ];
  for (const group of groups) group.entries.sort(bySortKey);
  return { query, groups: groups.filter((group) => group.entries.length > 0) };
}

/* ---------- 面板 ---------- */

let live = null;

export function openPalette(initialQuery = '') {
  if (live?.isOpen) {
    // 已经开着：再按一次 ⌘K 是关闭；带着关键词来的，就改成搜这个词
    if (!initialQuery) live.close();
    else live.setQuery(initialQuery);
    return live;
  }
  live = createPalette(initialQuery);
  return live;
}

function createPalette(initialQuery) {
  const mount = document.getElementById('palette-root') ?? document.body;
  const previousFocus = document.activeElement;
  let closed = false;
  let entries = []; // 当前显示的全部结果，按显示顺序
  let active = 0; // 高亮的那一项在 entries 里的位置
  let moved = false; // 高亮有没有被键盘 / 鼠标挪动过；没挪过就一直停在第一项
  let pointer = null; // 上一次 mousemove 的坐标
  let focusStatus = focus.state.status;
  let leaveTimer = null;

  /* ---------- 结构：输入框只建一次，结果随输入重画 ---------- */
  const input = h('input', {
    class: 'palette-field',
    type: 'text',
    placeholder: '搜索任务、笔记，或输入命令…',
    autocomplete: 'off',
    spellcheck: 'false',
    role: 'combobox',
    'aria-label': '搜索任务、笔记，或输入命令',
    'aria-expanded': 'true',
    'aria-autocomplete': 'list',
    'aria-controls': 'palette-results',
  });
  const resultsBox = h('div', { class: 'palette-results', id: 'palette-results', role: 'listbox', 'aria-label': '搜索结果' });
  const panel = h(
    'div',
    { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': '命令面板' },
    h('div', { class: 'palette-search' }, icon('search', { size: 18 }), input),
    resultsBox,
    h(
      'div',
      { class: 'palette-foot' },
      h('span', { class: 'palette-foot-item' }, kbd('↑'), kbd('↓'), '选择'),
      h('span', { class: 'palette-foot-item' }, kbd('↵'), '打开'),
      h('span', { class: 'palette-foot-item' }, kbd('Esc'), '关闭'),
    ),
  );
  const backdrop = h('div', { class: 'palette-backdrop' }, panel);

  function itemEl(entry, index) {
    return h(
      'div',
      { class: 'palette-item', role: 'option', id: `palette-option-${index}`, dataset: { index }, 'aria-selected': 'false' },
      h('span', { class: 'palette-item-icon' }, icon(entry.iconName, { size: 16 })),
      h(
        'div',
        { class: 'palette-item-body' },
        h('div', { class: cx('palette-item-title', entry.placeholder && 'muted'), html: highlight(entry.label, entry.ranges) }),
        entry.meta ? h('div', { class: 'palette-item-meta', html: entry.metaHtml ?? esc(entry.meta) }) : null,
      ),
      entry.kbdText ? h('kbd', { class: 'kbd palette-item-kbd' }, entry.kbdText) : null,
    );
  }

  function paintActive(reveal) {
    const nodes = [...resultsBox.querySelectorAll('.palette-item')];
    nodes.forEach((node, index) => {
      node.classList.toggle('on', index === active);
      node.setAttribute('aria-selected', String(index === active));
    });
    if (nodes[active]) input.setAttribute('aria-activedescendant', nodes[active].id);
    else input.removeAttribute('aria-activedescendant');
    if (reveal) scrollIntoViewIfNeeded(nodes[active], resultsBox);
  }

  function render() {
    focusStatus = focus.state.status;
    // 数据在别处变了、列表跟着变：高亮挪过的，尽量还落在原来那一项上
    const wanted = moved ? entries[active]?.key : null;
    const { query, groups } = collect(input.value);
    entries = groups.flatMap((group) => group.entries);
    const again = wanted ? entries.findIndex((entry) => entry.key === wanted) : -1;
    active = entries.length ? (again >= 0 ? again : moved ? Math.min(active, entries.length - 1) : 0) : -1;
    let offset = 0;
    const parts = entries.length
      ? groups.map((group) => {
          const start = offset;
          offset += group.entries.length;
          return h(
            'section',
            { class: 'palette-group', role: 'group', 'aria-label': group.title },
            h('div', { class: 'palette-group-title' }, group.title),
            h('div', { class: 'palette-items' }, ...group.entries.map((entry, index) => itemEl(entry, start + index))),
          );
        })
      : [h('div', { class: 'palette-empty' }, `没有找到「${query}」`)];
    resultsBox.replaceChildren(...parts);
    paintActive(true);
  }

  function open(entry) {
    if (!entry) return;
    // 先关面板再做动作：后面打开的抽屉、页面接管焦点，不会又被面板抢回去
    close();
    entry.open();
  }

  /* ---------- 事件 ---------- */
  input.addEventListener('input', () => {
    // 输入变了就是一次新的搜索：高亮回到第一项
    active = 0;
    moved = false;
    render();
  });

  panel.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    // 带修饰键的 K 是打开面板的快捷键：面板开着时它表示关闭。不再冒泡到全局快捷键，免得刚关又被打开
    if (normalizeKey(event) === 'k' && (event.metaKey || event.ctrlKey)) {
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = entries.length ? (Math.max(active, 0) + step + entries.length) % entries.length : -1;
      moved = true;
      paintActive(true);
    } else if (event.key === 'Enter') {
      if (!entries[active]) return;
      event.preventDefault();
      open(entries[active]);
    } else if (event.key === 'Tab') {
      // 面板里只有输入框需要焦点，Tab 不放它跑到面板后面
      event.preventDefault();
    }
  });

  // 点面板里输入框以外的地方不让焦点跑掉，键盘始终留在输入框里
  panel.addEventListener('mousedown', (event) => {
    if (event.target !== input) event.preventDefault();
  });

  resultsBox.addEventListener('mousemove', (event) => {
    // 列表被滚轮带着从指针下面滑过时，浏览器也会补发一次 mousemove，但坐标没变：这不算悬停
    const at = `${event.clientX},${event.clientY}`;
    if (at === pointer) return;
    pointer = at;
    const item = event.target instanceof Element ? event.target.closest('.palette-item') : null;
    if (!item) return;
    const index = Number(item.dataset.index);
    if (index !== active) {
      active = index;
      moved = true;
      paintActive(false);
    }
  });

  resultsBox.addEventListener('click', (event) => {
    const item = event.target instanceof Element ? event.target.closest('.palette-item') : null;
    if (item) open(entries[Number(item.dataset.index)]);
  });

  /* ---------- 关闭 ---------- */
  function finish() {
    if (closed) return;
    closed = true;
    for (const off of offs) off();
    backdrop.classList.add('is-leaving');
    backdrop.addEventListener('animationend', leave);
    // 动画被打断时也要保证移除
    leaveTimer = setTimeout(() => leave(), 320);
    if (live === handle) live = null;
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
      previousFocus.focus({ preventScroll: true });
    }
  }

  function leave(event) {
    // 子元素的动画结束事件会冒泡上来，只认遮罩自己的
    if (event && event.target !== backdrop) return;
    clearTimeout(leaveTimer);
    backdrop.removeEventListener('animationend', leave);
    backdrop.remove();
  }

  function close() {
    if (closed) return;
    removeOverlay(entry);
  }

  // 数据在别处变了（另一个窗口、计时走完），结果跟着刷新
  const offs = [
    subscribe([() => getState().tasks, () => getState().notes, () => getState().todos, () => getState().projects, () => getState().notebooks], render),
    focus.subscribe((current) => {
      if (current.status !== focusStatus) render();
    }),
  ];
  const entry = pushOverlay({ el: panel, onEscape: () => close(), outside: true, onClose: finish });
  const handle = {
    el: panel,
    close,
    get isOpen() {
      return !closed;
    },
    setQuery(text) {
      input.value = text;
      active = 0;
      moved = false;
      render();
      input.focus({ preventScroll: true });
      input.select();
    },
  };

  input.value = initialQuery;
  mount.append(backdrop);
  render();
  input.focus({ preventScroll: true });
  input.select();
  return handle;
}
