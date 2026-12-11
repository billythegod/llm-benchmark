// Left navigation: sections, live counts, projects, and footer controls.

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { getState, subscribe } from '../core/store.js';
import { parseRoute } from '../core/router.js';
import { applyTheme, getPrefs, resolvedTheme, setPref } from '../core/prefs.js';
import { projectSummary } from '../lib/domain.js';
import { todayISO } from '../lib/dates.js';
import { openSearch } from './search.js';
import { openSettings } from './settings.js';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
const SHORTCUT = isMac ? '⌘K' : 'Ctrl K';

const NAV = [
  { name: 'today', label: '今天', icon: 'calendar', hash: '#/today' },
  { name: 'tasks', label: '任务', icon: 'check-square', hash: '#/tasks' },
  { name: 'todos', label: '待办', icon: 'list-checks', hash: '#/todos' },
  { name: 'notes', label: '笔记', icon: 'file-text', hash: '#/notes' },
];

export function mountSidebar(root) {
  const render = () => root.replaceChildren(...sidebarContent(render));
  subscribe(render);
  window.addEventListener('hashchange', render);
  render();
}

function sidebarContent(rerender) {
  const state = getState();
  const route = parseRoute();
  const today = todayISO();
  const counts = {
    today: state.todos.filter((todo) => todo.date === today && !todo.done).length,
    tasks: state.tasks.filter((task) => task.status !== 'done').length,
    notes: state.notes.length,
  };
  const activeProject = route.name === 'tasks' ? route.query.get('project') : null;
  const projects = projectSummary(state.tasks, state.notes);
  const theme = resolvedTheme();

  const navItem = (item) => {
    const active = route.name === item.name;
    const count = counts[item.name];
    return h(
      'a',
      {
        class: `nav-item${active ? ' is-active' : ''}`,
        href: item.hash,
        'aria-current': active ? 'page' : null,
      },
      icon(item.icon),
      h('span', { class: 'nav-label' }, item.label),
      count ? h('span', { class: 'nav-count' }, String(count)) : null,
    );
  };

  const projectItem = (project) => {
    const active = activeProject === project.name;
    return h(
      'a',
      {
        class: `nav-item nav-sub${active ? ' is-active' : ''}`,
        href: `#/tasks?project=${encodeURIComponent(project.name)}`,
        title: project.name,
        'aria-current': active ? 'true' : null,
      },
      icon('folder', 'icon icon-sm'),
      h('span', { class: 'nav-label' }, project.name),
      project.openTasks ? h('span', { class: 'nav-count' }, String(project.openTasks)) : null,
    );
  };

  return [
    h(
      'div',
      { class: 'brand' },
      h('div', { class: 'brand-mark', 'aria-hidden': 'true' }, icon('check', 'icon brand-icon')),
      h('div', { class: 'brand-name' }, '工作台'),
    ),
    h(
      'button',
      { type: 'button', class: 'search-trigger', onclick: () => openSearch() },
      icon('search', 'icon icon-sm'),
      h('span', { class: 'search-label' }, '搜索'),
      h('kbd', null, SHORTCUT),
    ),
    h('nav', { class: 'nav', 'aria-label': '主导航' }, NAV.map(navItem)),
    h(
      'div',
      { class: 'nav-section' },
      h('div', { class: 'nav-heading' }, '项目'),
      projects.length
        ? projects.slice(0, 12).map(projectItem)
        : h('p', { class: 'nav-hint' }, '在任务里填写“项目”，会显示在这里。'),
    ),
    h(
      'div',
      { class: 'sidebar-footer' },
      h(
        'button',
        {
          type: 'button',
          class: 'icon-btn',
          title: theme === 'dark' ? '切换到浅色' : '切换到深色',
          'aria-label': theme === 'dark' ? '切换到浅色主题' : '切换到深色主题',
          onclick: () => {
            setPref('theme', theme === 'dark' ? 'light' : 'dark');
            applyTheme();
            rerender();
          },
        },
        icon(theme === 'dark' ? 'sun' : 'moon'),
      ),
      h(
        'button',
        { type: 'button', class: 'icon-btn', title: '设置与数据', 'aria-label': '设置与数据', onclick: () => openSettings() },
        icon('settings'),
      ),
    ),
  ];
}
