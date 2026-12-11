// 应用级界面状态：全局弹窗、侧边栏、任务详情的打开与关闭。
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Project, Tag } from '../types';
import type { TaskInput } from './api';
import { useRouter } from './router';

interface AppUIValue {
  newTaskOpen: boolean;
  newTaskDefaults: Partial<TaskInput> | null;
  openNewTask: (defaults?: Partial<TaskInput>) => void;
  closeNewTask: () => void;

  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;

  projectModal: { open: boolean; project: Project | null };
  openProjectModal: (project?: Project | null) => void;
  closeProjectModal: () => void;
  tagModal: { open: boolean; tag: Tag | null };
  openTagModal: (tag?: Tag | null) => void;
  closeTagModal: () => void;

  openTask: (id: string) => void;
  closeTask: () => void;
  openNote: (id: string) => void;

  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
}

const AppContext = createContext<AppUIValue | null>(null);

function readBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === '1';
  } catch {
    return fallback;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { route, navigate, setParam } = useRouter();
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTaskDefaults, setNewTaskDefaults] = useState<Partial<TaskInput> | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [projectModal, setProjectModal] = useState<{ open: boolean; project: Project | null }>({
    open: false,
    project: null,
  });
  const [tagModal, setTagModal] = useState<{ open: boolean; tag: Tag | null }>({ open: false, tag: null });
  const [sidebarCollapsed, setCollapsedState] = useState(() => readBool('workbench.sidebar', false));
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setCollapsedState(collapsed);
    try {
      localStorage.setItem('workbench.sidebar', collapsed ? '1' : '0');
    } catch {
      /* 忽略 */
    }
  }, []);

  const openNewTask = useCallback((defaults?: Partial<TaskInput>) => {
    setNewTaskDefaults(defaults ?? null);
    setNewTaskOpen(true);
  }, []);
  const closeNewTask = useCallback(() => setNewTaskOpen(false), []);

  const openProjectModal = useCallback((project?: Project | null) => {
    setProjectModal({ open: true, project: project ?? null });
  }, []);
  const closeProjectModal = useCallback(() => setProjectModal({ open: false, project: null }), []);

  const openTagModal = useCallback((tag?: Tag | null) => {
    setTagModal({ open: true, tag: tag ?? null });
  }, []);
  const closeTagModal = useCallback(() => setTagModal({ open: false, tag: null }), []);

  const openTask = useCallback(
    (id: string) => {
      if (route.params.get('task') === id) return;
      setParam('task', id, { replace: false });
    },
    [route.params, setParam],
  );
  const closeTask = useCallback(() => setParam('task', null, { replace: true }), [setParam]);
  const openNote = useCallback((id: string) => navigate(`notes/${id}`), [navigate]);

  const value = useMemo<AppUIValue>(
    () => ({
      newTaskOpen,
      newTaskDefaults,
      openNewTask,
      closeNewTask,
      paletteOpen,
      setPaletteOpen,
      shortcutsOpen,
      setShortcutsOpen,
      projectModal,
      openProjectModal,
      closeProjectModal,
      tagModal,
      openTagModal,
      closeTagModal,
      openTask,
      closeTask,
      openNote,
      sidebarCollapsed,
      setSidebarCollapsed,
      mobileNavOpen,
      setMobileNavOpen,
    }),
    [
      newTaskOpen,
      newTaskDefaults,
      openNewTask,
      closeNewTask,
      paletteOpen,
      shortcutsOpen,
      projectModal,
      openProjectModal,
      closeProjectModal,
      tagModal,
      openTagModal,
      closeTagModal,
      openTask,
      closeTask,
      openNote,
      sidebarCollapsed,
      setSidebarCollapsed,
      mobileNavOpen,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppUIValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用');
  return ctx;
}
