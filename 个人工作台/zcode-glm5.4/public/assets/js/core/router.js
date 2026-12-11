// hash 路由：#/today、#/tasks?view=board、#/project/xxx、#/note/yyy

const handlers = new Set();

/** 把 location.hash 拆成 { path, segments, query } */
export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/today';
  const mark = raw.indexOf('?');
  const path = mark >= 0 ? raw.slice(0, mark) : raw;
  const query = new URLSearchParams(mark >= 0 ? raw.slice(mark + 1) : '');
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  return { path: `/${segments.join('/')}`, segments, query };
}

/** 生成链接：href('/tasks', { tag: '工作', project: null }) → '#/tasks?tag=工作'（空值不带） */
export function href(path, query) {
  if (!query) return `#${path}`;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== '') params.set(key, value);
  }
  const text = params.toString();
  return `#${path}${text ? `?${text}` : ''}`;
}

// 上一次渲染过的地址（路径 + 查询串），用来跳过重复的 hashchange
let lastSignature = null;
const signatureOf = (location_) => `${location_.path}?${location_.query.toString()}`;

/** 按当前地址渲染；同一个地址不会连续渲染两次（force 除外） */
function flush(force = false) {
  const location_ = parseHash();
  const signature = signatureOf(location_);
  if (!force && signature === lastSignature) return;
  lastSignature = signature;
  for (const handler of handlers) handler(location_);
}

/**
 * 跳转；replace 为 true 时不留历史记录。
 * 跳转后立刻同步渲染，调用方接着做的事看到的就是新页面；
 * 浏览器随后派发的 hashchange 事件会因为地址没变而被跳过。
 */
export function navigate(path, { replace = false } = {}) {
  const target = path.startsWith('#') ? path : `#${path}`;
  if (replace) {
    history.replaceState(null, '', target);
  } else if (location.hash !== target) {
    location.hash = target;
  }
  flush(true);
}

/** 监听路由变化，返回取消函数。注册后会立刻回调一次当前地址 */
export function startRouter(handler) {
  handlers.add(handler);
  lastSignature = signatureOf(parseHash());
  handler(parseHash());
  return () => handlers.delete(handler);
}

window.addEventListener('hashchange', () => flush(false));

/**
 * 路由表：[{ path: '/project/:id', name: 'project' }]
 * match() 返回 { name, path, params, query }，没有匹配返回 null
 */
export function createRouter(routes) {
  const compiled = routes.map((route) => {
    const keys = [];
    const source = route.path
      .replace(/\/:([A-Za-z]+)/g, (_, key) => {
        keys.push(key);
        return '/([^/]+)';
      });
    return { ...route, keys, re: new RegExp(`^${source}$`) };
  });
  return {
    routes,
    match(location_) {
      for (const route of compiled) {
        const matched = route.re.exec(location_.path);
        if (!matched) continue;
        const params = {};
        route.keys.forEach((key, index) => {
          params[key] = decodeURIComponent(matched[index + 1]);
        });
        return { name: route.name, path: location_.path, params, query: location_.query };
      }
      return null;
    },
  };
}
