// 应用外壳：左侧栏 + 内容区。侧边栏里的数量、项目、标签都随状态自动更新。
import { h, patch, reconcile } from '../../core/dom.js';
import { brandMark, icon } from '../../core/icons.js';
import { href } from '../../core/router.js';
import { getState, sel, subscribe } from '../../core/store.js';
import { toKey } from '../../core/dates.js';
import { IS_MAC } from '../../core/hotkeys.js';

const PREFS_KEY = 'anto.prefs';
const NARROW = 1000;

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
  } catch {
    return {};
  }
}

function savePrefs(patch) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
  } catch {
    /* 隐私模式下写不进去，不影响使用 */
  }
}

function navItem({ iconName, label, link, badge = false }) {
  const item = h(
    'a',
    { class: 'nav-item', href: link, dataset: { label } },
    icon(iconName),
    h('span', { class: 'nav-label sb-text' }, label),
    badge ? h('span', { class: 'badge sb-text' }) : null,
  );
  return item;
}

function setBadge(node, count, accent = false) {
  const text = count > 0 ? String(count) : '';
  if (node.textContent !== text) node.textContent = text;
  node.classList.toggle('badge-accent', accent && count > 0);
}

export function buildShell({ onSearch }) {
  const prefs = loadPrefs();
  function setPref(patch) {
    Object.assign(prefs, patch);
    savePrefs(patch);
  }

  const navToday = navItem({ iconName: 'sun', label: '今日', link: href('/today'), badge: true });
  const navTasks = navItem({ iconName: 'check-square', label: '任务', link: href('/tasks'), badge: true });
  const navNotes = navItem({ iconName: 'notebook', label: '笔记', link: href('/notes') });
  const navTrash = navItem({ iconName: 'trash', label: '回收站', link: href('/trash') });
  const navSettings = navItem({ iconName: 'settings', label: '设置', link: href('/settings') });
  const todayBadge = navToday.querySelector('.badge');
  const tasksBadge = navTasks.querySelector('.badge');

  const searchButton = h(
    'button',
    { type: 'button', class: 'sidebar-search', dataset: { label: '搜索' }, onClick: () => onSearch() },
    icon('search'),
    h('span', { class: 'sb-text' }, '搜索'),
    h('kbd', { class: 'kbd sb-text' }, `${IS_MAC ? '⌘' : 'Ctrl'} K`),
  );

  const toggle = h('button', {
    type: 'button',
    class: 'btn btn-ghost btn-icon btn-sm sidebar-toggle',
    'data-tip-pos': 'right',
    onClick: () => {
      setPref({ sidebar: isCollapsed() ? 'expanded' : 'collapsed' });
      applyCollapsed();
    },
  }, icon('panel-left', { size: 16 }));

  const brand = h(
    'a',
    { class: 'brand', href: href('/today'), 'aria-label': '案头 · 回到今日' },
    h('span', { class: 'brand-mark' }, brandMark(30)),
    h('span', { class: 'sb-text' }, '案头'),
  );

  const projectList = h('div', { class: 'nav-list' });
  const projectsLink = h(
    'a',
    { class: 'nav-item nav-item-all', href: href('/projects') },
    icon('layers'),
    h('span', { class: 'nav-label sb-text' }, '全部项目'),
  );
  const tagList = h('div', { class: 'sidebar-tags' });
  const tagsSection = h('div', { class: 'sidebar-section' }, h('div', { class: 'sidebar-label' }, h('span', {}, '标签')), tagList);

  const el = h(
    'aside',
    { class: 'sidebar', 'aria-label': '侧边栏' },
    h('div', { class: 'sidebar-head' }, brand, toggle),
    searchButton,
    h(
      'div',
      { class: 'sidebar-scroll' },
      h('nav', { class: 'nav-list' }, navToday, navTasks, navNotes),
      h(
        'div',
        { class: 'sidebar-section' },
        h(
          'div',
          { class: 'sidebar-label' },
          h('span', {}, '项目'),
          h(
            'a',
            { class: 'btn btn-ghost btn-icon btn-xs', href: href('/projects'), 'aria-label': '管理项目', 'data-tip': '新建 / 管理项目', 'data-tip-pos': 'right' },
            icon('plus', { size: 14 }),
          ),
        ),
        projectList,
        projectsLink,
      ),
      tagsSection,
    ),
    h('div', { class: 'sidebar-foot' }, h('div', { class: 'nav-list' }, navTrash, navSettings)),
  );

  /* ---------- 收起 / 展开 ---------- */
  function isCollapsed() {
    const pref = prefs.sidebar;
    return pref === 'collapsed' || (pref !== 'expanded' && window.innerWidth < NARROW);
  }

  function applyCollapsed() {
    const collapsed = isCollapsed();
    if (collapsed) el.dataset.collapsed = '';
    else delete el.dataset.collapsed;
    // 宽度记在 html 的类上（令牌里按它切换侧栏宽度）
    document.documentElement.classList.toggle('sidebar-collapsed', collapsed);
    const tip = collapsed ? '展开侧栏' : '收起侧栏';
    toggle.dataset.tip = tip;
    toggle.setAttribute('aria-label', tip);
    // 收起后只剩图标，靠右侧气泡提示说明含义
    for (const item of [navToday, navTasks, navNotes, navTrash, navSettings, searchButton]) {
      if (collapsed) {
        item.dataset.tip = item.dataset.label;
        item.dataset.tipPos = 'right';
      } else {
        delete item.dataset.tip;
      }
    }
  }
  applyCollapsed();
  window.addEventListener('resize', applyCollapsed);

  /* ---------- 当前位置高亮 ---------- */
  let route = { name: 'today', params: {} };
  const mainNav = { today: navToday, tasks: navTasks, board: navTasks, notes: navNotes, note: navNotes, trash: navTrash, settings: navSettings };
  function setActive(next) {
    route = next;
    for (const [name, node] of Object.entries(mainNav)) node.classList.toggle('on', name === next.name);
    projectsLink.classList.toggle('on', next.name === 'projects');
    for (const row of projectList.children) {
      row.classList.toggle('on', next.name === 'project' && row.dataset.id === next.params.id);
    }
  }

  /* ---------- 角标数量 ---------- */
  function renderBadges() {
    const state = getState();
    const today = state.today || toKey();
    const open = state.tasks.filter((task) => !task.deletedAt && task.status !== 'done');
    const todosLeft = state.todos.filter((todo) => !todo.deletedAt && !todo.done && todo.date <= today).length;
    const dueTasks = open.filter((task) => task.due && task.due <= today).length;
    const overdue = open.some((task) => task.due && task.due < today) || state.todos.some((todo) => !todo.deletedAt && !todo.done && todo.date < today);
    setBadge(todayBadge, todosLeft + dueTasks, overdue);
    setBadge(tasksBadge, open.length);
  }

  /* ---------- 项目列表 ---------- */
  function renderProjects() {
    const state = getState();
    const projects = sel.activeProjects(state).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const counts = new Map();
    for (const task of state.tasks) {
      if (!task.deletedAt && task.status !== 'done' && task.projectId) {
        counts.set(task.projectId, (counts.get(task.projectId) ?? 0) + 1);
      }
    }
    reconcile(projectList, projects, {
      create: (project) =>
        h(
          'a',
          { class: 'nav-item nav-project', dataset: { id: project.id } },
          h('i', { class: 'dot' }),
          h('span', { class: 'nav-label sb-text' }),
          h('span', { class: 'badge sb-text' }),
        ),
      update: (node, item) => {
        node.href = href(`/project/${encodeURIComponent(item.id)}`);
        node.title = item.name;
        node.classList.toggle('on', route.name === 'project' && route.params.id === item.id);
        node.querySelector('.dot').style.setProperty('--dot', `var(--pc-${item.color || 'slate'})`);
        node.querySelector('.nav-label').textContent = item.name;
        setBadge(node.querySelector('.badge'), counts.get(item.id) ?? 0);
      },
    });
  }

  /* ---------- 标签 ---------- */
  function renderTags() {
    const tags = sel.tagCounts(getState()).slice(0, 8);
    tagsSection.hidden = tags.length === 0;
    reconcile(tagList, tags, {
      key: (tag) => tag.name,
      create: (tag) => h('a', { class: 'sidebar-tag' }, icon('hash'), h('span', { class: 'sb-text' })),
      update: (node, tag) => {
        patch(node, { href: href('/tasks', { tag: tag.name }), title: `${tag.count} 条` });
        patch(node.querySelector('span'), { text: tag.name });
      },
    });
  }

  renderBadges();
  renderProjects();
  renderTags();
  subscribe([() => getState().tasks, () => getState().todos, () => getState().today], renderBadges);
  subscribe([() => getState().projects, () => getState().tasks], renderProjects);
  subscribe([() => getState().tasks, () => getState().notes, () => getState().routines], renderTags);

  // 内容区：各个视图挂到这里
  const content = h('div', { class: 'content', id: 'view-root' });
  return {
    el: h('div', { class: 'app' }, el, content),
    content,
    setActive,
  };
}
