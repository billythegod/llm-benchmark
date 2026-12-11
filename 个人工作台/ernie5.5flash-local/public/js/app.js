/* 应用入口：路由、侧边栏、顶栏、快捷键 */

import { store, activeTasks, habitDoneOn } from './store.js';
import { icon, esc, todayKey } from './util.js';
import { applyTheme, storedTheme } from './theme.js';
import { toast } from './ui.js';
import {
  openTaskModal,
  openProjectModal,
  openQuickMenu,
  openDataModal,
  handleThemeButton,
  exportData,
} from './actions.js';
import { openPalette } from './palette.js';
import * as todayView from './views/today.js';
import * as tasksView from './views/tasks.js';
import * as habitsView from './views/habits.js';
import * as notesView from './views/notes.js';

const VIEWS = {
  today: { ...todayView, title: '今日', icon: 'today' },
  tasks: { ...tasksView, title: '任务', icon: 'tasks' },
  habits: { ...habitsView, title: '习惯', icon: 'habits' },
  notes: { ...notesView, title: '笔记', icon: 'notes' },
};

const app = {
  route: 'today',
  params: {},
  viewEl: null,
  scrollEl: null,
};

/* ------------------------------- 路由 ------------------------------- */

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, queryString] = raw.split('?');
  const route = VIEWS[path] ? path : 'today';
  const params = {};
  if (queryString) {
    for (const part of queryString.split('&')) {
      const [k, v] = part.split('=');
      if (k) params[decodeURIComponent(k)] = decodeURIComponent(v || '');
    }
  }
  return { route, params };
}

function navigate() {
  const { route, params } = parseHash();
  app.route = route;
  app.params = params;

  if (route === 'tasks' && params.project) {
    tasksView.setProjectFilter?.(params.project);
  } else if (route === 'tasks' && !params.project) {
    tasksView.clearProjectFilter?.();
  }

  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.route === route);
  });
  document.querySelectorAll('.proj-link').forEach((el) => {
    el.classList.toggle('active', route === 'tasks' && el.dataset.project === params.project);
  });

  const meta = VIEWS[route];
  const name = store.settings.name;
  document.getElementById('crumb').innerHTML = `<strong>${meta.title}</strong><span class="dot">·</span><span>${name ? `你好，${esc(name)}` : '个人工作台'}</span>`;

  const sync = document.getElementById('brandSync');
  if (sync) sync.title = `数据已保存 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;

  app.scrollEl.scrollTop = 0;
  renderView();
  closeNav();
}

function renderView() {
  const meta = VIEWS[app.route];
  const el = app.viewEl;
  el.classList.remove('enter');
  void el.offsetWidth;
  try {
    meta.mount(el);
  } catch (err) {
    console.error(err);
    el.innerHTML = `<div class="empty"><strong>页面渲染出错</strong><span>${esc(err.message)}</span></div>`;
  }
  el.classList.add('enter');
}

function refresh() {
  renderSidebar();
  const active = document.activeElement;
  const focusKey = active?.dataset?.focus;
  const selStart = active?.selectionStart;
  const selEnd = active?.selectionEnd;
  const scrollTop = app.scrollEl.scrollTop;

  renderView();
  app.scrollEl.scrollTop = scrollTop;

  const sync = document.getElementById('brandSync');
  if (sync) {
    sync.classList.add('saving');
    setTimeout(() => sync.classList.remove('saving'), 500);
  }

  if (focusKey) {
    const next = app.viewEl.querySelector(`[data-focus="${focusKey}"]`);
    if (next) {
      next.focus();
      if (typeof selStart === 'number' && next.setSelectionRange) {
        try {
          next.setSelectionRange(selStart, selEnd);
        } catch (_) {
          /* 某些输入类型不支持选区 */
        }
      }
    }
  }
}

/* ------------------------------- 侧边栏 ------------------------------- */

function renderSidebar() {
  const today = todayKey();
  const todoLeft = store.data.todos.filter((t) => t.date === today && !t.done).length;
  const dueLeft = store.tasks.filter(
    (t) => t.status !== 'done' && t.due && t.due <= today
  ).length;
  const habitLeft = store.habits.filter((h) => !habitDoneOn(h, today)).length;

  const counts = {
    today: todoLeft + dueLeft,
    tasks: activeTasks().length,
    habits: habitLeft || store.habits.length,
    notes: store.notes.length,
  };

  const nav = document.getElementById('nav');
  const route = app.route;
  nav.innerHTML = Object.entries(VIEWS)
    .map(
      ([key, meta]) => `
      <button class="nav-item ${route === key ? 'active' : ''}" data-route="${key}">
        ${icon(meta.icon)}
        <span>${meta.title}</span>
        ${counts[key] ? `<span class="nav-count">${counts[key] > 99 ? '99+' : counts[key]}</span>` : ''}
      </button>`
    )
    .join('');

  nav.querySelectorAll('[data-route]').forEach((b) =>
    b.addEventListener('click', () => {
      const next = b.dataset.route;
      if (next === 'notes') notesView.resetNotes?.();
      if (next === 'tasks') tasksView.clearProjectFilter?.();
      if (location.hash === `#/${next}`) navigate();
      else location.hash = `#/${next}`;
    })
  );

  const projects = store.projects;
  const sideProjects = document.getElementById('sideProjects');
  sideProjects.innerHTML = projects.length
    ? projects
        .map((p) => {
          const count = store.tasks.filter((t) => t.projectId === p.id && t.status !== 'done').length;
          const active = app.route === 'tasks' && app.params.project === p.id;
          return `
          <button class="proj-link ${active ? 'active' : ''}" data-project="${esc(p.id)}">
            <span class="proj-dot" style="background:${esc(p.color)}"></span>
            <span class="proj-name">${esc(p.name)}</span>
            ${count ? `<span class="nav-count">${count}</span>` : ''}
          </button>`;
        })
        .join('')
    : `<div style="padding:6px 10px;font-size:12px;color:var(--faint)">还没有项目</div>`;

  sideProjects.querySelectorAll('[data-project]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.project;
      if (app.route === 'tasks' && app.params.project === id) {
        location.hash = '#/tasks';
      } else {
        location.hash = `#/tasks?project=${encodeURIComponent(id)}`;
      }
      if (parseHash().route === app.route && !parseHash().params.project) navigate();
    })
  );

  const brandSub = document.getElementById('brandSub');
  if (brandSub) brandSub.textContent = store.settings.name ? `${store.settings.name}的空间` : '个人空间';
}

/* ------------------------------- 导航（移动端） ------------------------------- */

function closeNav() {
  document.body.classList.remove('nav-open');
}

/* ------------------------------- 启动 ------------------------------- */

async function boot() {
  if (boot.started) return;
  boot.started = true;
  applyTheme(storedTheme());
  app.viewEl = document.getElementById('view');
  app.scrollEl = document.getElementById('scroll');

  try {
    await store.init();
  } catch (err) {
    app.viewEl.innerHTML = `<div class="empty"><strong>无法连接本地服务</strong><span>${esc(err.message)}</span></div>`;
    return;
  }

  if (store.settings.theme && store.settings.theme !== storedTheme() && !localStorage.getItem('workbench.theme')) {
    applyTheme(store.settings.theme);
  }

  // 顶栏
  document.getElementById('quickAdd').addEventListener('click', (e) => {
    e.stopPropagation();
    openQuickMenu(e.currentTarget);
  });
  document.getElementById('themeBtn').addEventListener('click', handleThemeButton);
  document.getElementById('dataBtn').addEventListener('click', openDataModal);
  document.getElementById('searchTrigger').addEventListener('click', openPalette);
  document.getElementById('paletteBtn').addEventListener('click', openPalette);
  document.getElementById('addProjectBtn').addEventListener('click', () => openProjectModal());
  document.getElementById('menuBtn').addEventListener('click', () => document.body.classList.toggle('nav-open'));

  const dataBtn = document.getElementById('dataBtn');
  dataBtn.title = '数据管理（⌘/Ctrl + E）';


  document.addEventListener('click', (e) => {
    if (document.body.classList.contains('nav-open') && !e.target.closest('.sidebar') && !e.target.closest('#menuBtn')) {
      closeNav();
    }
  });

  // 快捷键
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    const mod = e.metaKey || e.ctrlKey;

    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
      return;
    }
    if (mod && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openTaskModal();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (e.shiftKey) {
        exportData();
      } else if (app.route !== 'notes') {
        exportData();
      } else {
        toast('已自动保存', 'info');
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      openDataModal();
      return;
    }
    if (e.altKey && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      const route = ['today', 'tasks', 'habits', 'notes'][Number(e.key) - 1];
      location.hash = `#/${route}`;
      return;
    }
    if (!typing && !mod && e.key === '/') {
      e.preventDefault();
      openPalette();
    }
  });

  store.subscribe(() => refresh());
  window.addEventListener('hashchange', navigate);

  renderSidebar();
  navigate();

  if (!store.data.tasks.length && !store.data.notes.length) {
    setTimeout(() => toast('数据是空的，点击「新建」开始记录吧', 'info'), 600);
  }
}

boot();