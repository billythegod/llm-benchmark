// 极简哈希路由：#/视图?参数。视图切换、任务详情、筛选条件都反映在地址栏，刷新后保持不变。
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ViewName } from '../types';

export const VIEWS: ViewName[] = ['today', 'tasks', 'calendar', 'notes', 'review', 'trash', 'settings'];

export interface Route {
  view: ViewName;
  /** 视图之后的路径部分，例如笔记 ID */
  path: string;
  params: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const view = VIEWS.includes(segments[0] as ViewName) ? (segments[0] as ViewName) : 'today';
  return { view, path: segments.slice(1).join('/'), params: new URLSearchParams(queryPart) };
}

interface RouterValue {
  route: Route;
  navigate: (to: string, options?: { replace?: boolean }) => void;
  setParam: (key: string, value: string | null, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterValue | null>(null);

function toHash(to: string): string {
  return `#/${to.replace(/^#?\/?/, '')}`;
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((to: string, options: { replace?: boolean } = {}) => {
    const target = toHash(to);
    if (window.location.hash === target) return;
    if (options.replace) {
      window.history.replaceState(null, '', target);
      setRoute(parseHash(target));
    } else {
      window.location.hash = target;
    }
  }, []);

  const setParam = useCallback(
    (key: string, value: string | null, options: { replace?: boolean } = {}) => {
      const current = parseHash(window.location.hash);
      const params = new URLSearchParams(current.params);
      if (value === null || value === '') params.delete(key);
      else params.set(key, value);
      const base = current.path ? `${current.view}/${current.path}` : current.view;
      const query = params.toString();
      navigate(query ? `${base}?${query}` : base, { replace: options.replace ?? true });
    },
    [navigate],
  );

  const value = useMemo(() => ({ route, navigate, setParam }), [route, navigate, setParam]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter 必须在 RouterProvider 内使用');
  return ctx;
}

/** 生成指向某个视图的链接地址 */
export function href(to: string): string {
  return toHash(to);
}
