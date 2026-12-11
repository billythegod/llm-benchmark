// Hash router. Routes look like #/tasks, #/tasks/<id>, #/tasks?project=<name>, #/todos/<date>, #/notes/<id>.
// A view that is already mounted gets update(route) instead of being rebuilt.

const views = {};
let container = null;
let current = null;

export function registerViews(map) {
  Object.assign(views, map);
}

export function parseRoute(hash = location.hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [pathPart = '', query = ''] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const name = Object.prototype.hasOwnProperty.call(views, segments[0]) ? segments[0] : 'today';
  let param = segments.slice(1).join('/') || null;
  if (param) {
    try {
      param = decodeURIComponent(param);
    } catch {
      param = null;
    }
  }
  return { name, param, query: new URLSearchParams(query) };
}

export function navigate(hash) {
  if (location.hash === hash) render(true);
  else location.hash = hash;
}

/** Rebuilds the current view from scratch, for example after a backup restore. */
export function remountView() {
  render(true);
}

export function startRouter(root) {
  container = root;
  window.addEventListener('hashchange', () => render(false));
  render(false);
}

const TITLES = { today: '今天', tasks: '任务', todos: '待办', notes: '笔记' };

function render(force) {
  const route = parseRoute();
  if (!force && current && current.name === route.name && typeof current.instance.update === 'function') {
    current.instance.update(route);
    return;
  }

  current?.instance.destroy?.();
  current = null;
  container.replaceChildren();

  const instance = views[route.name].mount(container, route) ?? {};
  current = { name: route.name, instance };
  document.title = `${TITLES[route.name]} · 工作台`;
}
