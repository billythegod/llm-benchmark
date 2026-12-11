// 应用入口：启动、路由、主题、全局快捷键、跨天刷新、首次引导。
//
// 视图模块约定：导出 mount(root, ctx) → { update?(ctx), unmount?() }（返回值可省略）
//   root  内容区容器，视图往里放一个 <main class="page">（用 ui.page() 生成）
//   ctx   { name, params, query, path }
import { ApiError } from './core/api.js';
import { closeAllDialogs, openDialog } from './core/dialog.js';
import { h } from './core/dom.js';
import { toKey } from './core/dates.js';
import { addHotkey, hotkeyLabel, listHotkeys } from './core/hotkeys.js';
import { brandMark, icon } from './core/icons.js';
import { initOverlay } from './core/overlay.js';
import { closeAllPopovers } from './core/popover.js';
import { createRouter, navigate, startRouter } from './core/router.js';
import {
  getState, init, loadSeed, refresh, refreshIfStale, saveSettings, setReporter, subscribe,
} from './core/store.js';
import { errorText, toast } from './core/toast.js';
import { page } from './core/ui.js';
import { buildShell } from './features/shell/shell.js';
import { closeTaskDrawer, openTaskDrawer } from './features/tasks/drawer.js';
import * as boardView from './features/tasks/board.js';
import * as tasksView from './features/tasks/tasks.js';
import * as todayView from './features/today/today.js';
import * as notesView from './features/notes/notes.js';
import * as projectsView from './features/projects/projects.js';
import * as projectView from './features/projects/detail.js';
import { openPalette } from './features/palette/palette.js';
import * as settingsView from './features/settings/settings.js';
import * as trashView from './features/trash/trash.js';

const router = createRouter([
  { path: '/today', name: 'today' },
  { path: '/tasks', name: 'tasks' },
  { path: '/tasks/board', name: 'board' },
  { path: '/projects', name: 'projects' },
  { path: '/project/:id', name: 'project' },
  { path: '/notes', name: 'notes' },
  { path: '/note/:id', name: 'note' },
  { path: '/trash', name: 'trash' },
  { path: '/settings', name: 'settings' },
]);

const VIEWS = {
  today: todayView,
  tasks: tasksView,
  board: boardView,
  projects: projectsView,
  project: projectView,
  notes: notesView,
  note: notesView,
  trash: trashView,
  settings: settingsView,
};

/* ---------- 启动画面 ---------- */
function splash() {
  return h(
    'div',
    { class: 'splash' },
    h('div', { class: 'splash-inner' }, h('div', { class: 'splash-mark' }, brandMark(60)), h('div', {}, '正在打开案头…')),
  );
}

function errorScreen(error) {
  return h(
    'div',
    { class: 'splash' },
    h(
      'div',
      { class: 'splash-inner' },
      h('div', { class: 'splash-mark' }, brandMark(60)),
      h(
        'div',
        { class: 'splash-error' },
        h('h1', {}, '连不上本地服务'),
        h('div', {}, '工作台的数据由本机的一个小服务负责保存，它现在没有响应。请在项目目录重新启动后再试：'),
        h('pre', {}, 'npm start'),
        h('pre', {}, errorText(error)),
        h(
          'button',
          { class: 'btn btn-primary', onClick: () => window.location.reload() },
          icon('rotate-ccw', { size: 16 }),
          '重试',
        ),
      ),
    ),
  );
}

/* ---------- 主题 ---------- */
const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme() {
  const { theme, accent } = getState().settings;
  const dark = theme === 'dark' || (theme === 'system' && darkMedia.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.accent = accent || 'indigo';
  try {
    localStorage.setItem('anto.theme', dark ? 'dark' : 'light');
    localStorage.setItem('anto.accent', accent || 'indigo');
  } catch {
    /* 写不进去也没关系，只是首帧可能闪一下 */
  }
}

/* ---------- 路由渲染 ---------- */
function renderView(shell, location) {
  const route = router.match(location) ?? { name: 'today', path: '/today', params: {}, query: new URLSearchParams() };
  const view = VIEWS[route.name];
  const ctx = { name: route.name, params: route.params, query: route.query, path: route.path };
  shell.setActive(route);
  const root = shell.content;

  // 换页面时把上一页留下的浮层收掉：对话框、气泡菜单、任务抽屉（它们都挂在页面之外，不会自己消失）
  closeAllDialogs();
  closeAllPopovers();
  closeTaskDrawer();

  // 同一个视图内切换（比如从一篇笔记跳到另一篇）：交给视图自己处理，不重建页面
  if (root._view === view && root._instance.update) {
    root._instance.update(ctx);
    root._ctx = ctx;
    return;
  }
  root._instance?.unmount?.();
  root.replaceChildren();
  root._view = view;
  let instance = {};
  try {
    instance = view.mount(root, ctx) || {};
  } catch (error) {
    console.error(error);
    root.replaceChildren(
      page({ title: '这个页面出错了' }, h('div', { class: 'card card-pad' }, h('pre', { style: { whiteSpace: 'pre-wrap' } }, errorText(error)))),
    );
  }
  root._instance = instance;
  root._ctx = ctx;
}

/* ---------- 快捷键 ---------- */
function showHelp() {
  const rows = listHotkeys();
  openDialog({
    title: '键盘快捷键',
    width: 480,
    content: h(
      'div',
      { class: 'hotkey-list' },
      ...rows.map((row) => h('div', { class: 'hotkey-row' }, h('span', {}, row.description), h('kbd', { class: 'kbd' }, hotkeyLabel(row)))),
    ),
    actions: [{ label: '知道了', kind: 'primary' }],
  });
}

function registerHotkeys() {
  addHotkey({ key: 'k', mod: true, when: 'always', description: '搜索与命令', handler: () => openPalette() });
  addHotkey({ key: '1', description: '去「今日」', handler: () => navigate('/today') });
  addHotkey({ key: '2', description: '去「任务」', handler: () => navigate('/tasks') });
  addHotkey({ key: '3', description: '去「笔记」', handler: () => navigate('/notes') });
  addHotkey({ key: 'n', description: '新建任务', handler: () => openTaskDrawer({ defaults: {} }) });
  addHotkey({ key: 'm', description: '新建笔记', handler: () => navigate('/notes?new=1') });
  addHotkey({ key: '/', shift: true, description: '查看全部快捷键', handler: showHelp });
}

/* ---------- 跨天与多窗口 ---------- */
function watchClock() {
  window.setInterval(async () => {
    const today = toKey();
    const known = getState().today;
    if (!known || today === known) return;
    try {
      await refresh();
      toast.info('新的一天开始了，已刷新今日待办');
    } catch {
      /* 下次再试 */
    }
  }, 30000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refreshIfStale().catch(() => {});
  });
}

/* ---------- 首次使用 ---------- */
function maybeWelcome() {
  if (getState().settings.onboarded) return;
  let done = false;
  const finish = async () => {
    if (done) return;
    done = true;
    try {
      await saveSettings({ onboarded: true });
    } catch {
      done = false;
    }
  };

  const seedButton = h('button', { class: 'btn btn-primary', type: 'button' }, '载入示例数据，先看看');
  seedButton.addEventListener('click', async () => {
    seedButton.disabled = true;
    try {
      await loadSeed();
      await finish();
      dialog.close();
      toast.success('示例数据已载入，随便改、随便删，不心疼');
    } catch (error) {
      toast.error(errorText(error));
      seedButton.disabled = false;
    }
  });
  const blankButton = h(
    'button',
    {
      class: 'btn',
      type: 'button',
      onClick: async () => {
        blankButton.disabled = true;
        await finish();
        blankButton.disabled = false;
        dialog.close();
      },
    },
    '空白开始',
  );

  const dialog = openDialog({
    width: 540,
    className: 'dialog-welcome',
    onClose: () => finish(),
    content: h(
      'div',
      { class: 'welcome' },
      h('div', { class: 'welcome-mark' }, brandMark(64)),
      h('h2', {}, '欢迎使用案头'),
      h('div', { class: 'welcome-sub' }, '一个只在本机运行的个人工作台。任务、每天的待办、随手记的笔记，都存在你自己的电脑上。'),
      h(
        'div',
        { class: 'welcome-features' },
        h('div', { class: 'welcome-feature' }, icon('check-square'), h('b', {}, '任务'), h('span', {}, '按项目归类，设优先级和到期日，列表或看板随便切换')),
        h('div', { class: 'welcome-feature' }, icon('sun'), h('b', {}, '日常待办'), h('span', {}, '每天打开就是今天的清单，重复事项自动出现')),
        h('div', { class: 'welcome-feature' }, icon('notebook'), h('b', {}, '笔记'), h('span', {}, 'Markdown 随手记，分笔记本、打标签、全文搜索')),
      ),
      h('div', { class: 'welcome-actions' }, seedButton, blankButton),
      h('div', { class: 'welcome-note' }, '随时可以在设置里导出或导入全部数据。'),
    ),
  });
}

/* ---------- 启动 ---------- */
async function boot() {
  initOverlay();
  const app = document.getElementById('app');
  app.replaceChildren(splash());
  setReporter((error) => toast.error(errorText(error)));

  window.addEventListener('unhandledrejection', (event) => {
    // 接口错误在 store 里已经提示过，这里只接住意料之外的异常
    if (event.reason instanceof ApiError) return;
    console.error(event.reason);
    toast.error(`出错了：${errorText(event.reason)}`);
  });

  try {
    await init();
  } catch (error) {
    app.replaceChildren(errorScreen(error));
    return;
  }

  applyTheme();
  subscribe((state) => state.settings, applyTheme);
  darkMedia.addEventListener('change', () => {
    if (getState().settings.theme === 'system') applyTheme();
  });

  const shell = buildShell({ onSearch: () => openPalette() });
  app.replaceChildren(shell.el);
  startRouter((location) => renderView(shell, location));
  registerHotkeys();
  watchClock();
  maybeWelcome();
}

boot();
