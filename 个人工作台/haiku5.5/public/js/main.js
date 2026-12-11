// Application entry point: builds the shell, loads data, then starts the router.

import { h } from './core/dom.js';
import { icon } from './core/icons.js';
import { loadAll, notifyAll } from './core/store.js';
import { registerViews, remountView, startRouter } from './core/router.js';
import { applyTheme } from './core/prefs.js';
import { installShortcuts } from './core/shortcuts.js';
import { installUnloadFlush } from './core/flush.js';
import { mountSidebar } from './components/sidebar.js';
import { todayView } from './views/today.js';
import { tasksView } from './views/tasks.js';
import { todosView } from './views/todos.js';
import { notesView } from './views/notes.js';
import { todayISO } from './lib/dates.js';

applyTheme();

const sidebar = h('aside', { class: 'sidebar', 'aria-label': '侧边栏' });
const main = h('main', { class: 'main', id: 'main' });
document.getElementById('app').replaceChildren(h('div', { class: 'app-shell' }, sidebar, main));

mountSidebar(sidebar);
registerViews({ today: todayView, tasks: tasksView, todos: todosView, notes: notesView });
installShortcuts();
installUnloadFlush();

// When the calendar day changes, views that show "today" must refresh.
let lastDay = todayISO();
setInterval(() => {
  const day = todayISO();
  if (day !== lastDay) {
    lastDay = day;
    notifyAll();
  }
}, 60_000);

let routerStarted = false;

function loadingScreen() {
  return h(
    'div',
    { class: 'page-loading', role: 'status' },
    h('div', { class: 'spinner', 'aria-hidden': 'true' }),
    h('p', null, '正在载入…'),
  );
}

function errorScreen(err) {
  return h(
    'div',
    { class: 'empty empty-error', role: 'alert' },
    h('div', { class: 'empty-icon' }, icon('alert')),
    h('h3', { class: 'empty-title' }, '无法载入数据'),
    h('p', { class: 'empty-text' }, err?.message ?? '请稍后重试。'),
    h('p', { class: 'empty-text' }, '请确认在终端里运行着 npm start，然后点击重试。'),
    h('button', { type: 'button', class: 'btn btn-primary', onclick: boot }, '重试'),
  );
}

async function boot() {
  main.replaceChildren(loadingScreen());
  try {
    await loadAll();
  } catch (err) {
    main.replaceChildren(errorScreen(err));
    return;
  }
  if (routerStarted) {
    remountView();
  } else {
    routerStarted = true;
    startRouter(main);
  }
}

boot();
