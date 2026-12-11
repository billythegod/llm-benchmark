import { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { ToastProvider, ConfirmProvider, Spinner } from './lib/ui';
import { RouterProvider, useRouter } from './lib/router';
import { AppProvider } from './lib/app';
import { StoreProvider, useStore } from './lib/store';
import { FocusProvider } from './lib/focus';
import { useThemeSync } from './lib/theme';
import { useGlobalHotkeys } from './lib/hotkeys';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { TaskDetail } from './components/TaskDetail';
import { NewTaskModal } from './components/NewTaskModal';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsModal } from './components/ShortcutsModal';
import { ProjectModal, TagModal } from './components/EntityModals';
import { TodayView } from './views/TodayView';
import { TasksView } from './views/TasksView';
import { NotesView } from './views/NotesView';
import { CalendarView } from './views/CalendarView';
import { ReviewView } from './views/ReviewView';
import { TrashView } from './views/TrashView';
import { SettingsView } from './views/SettingsView';

function Shell() {
  const { data, ready, error, reload, settings } = useStore();
  const { route, navigate } = useRouter();
  useThemeSync(settings.theme);
  useGlobalHotkeys();

  // 首次打开时跳到设置里的启动视图
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || hash === '#' || hash === '#/') navigate(settings.startView, { replace: true });
    // 只在挂载时执行一次
  }, []);

  if (!ready) {
    return (
      <div className="boot">
        <Spinner size={26} />
        <p>正在加载工作台…</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="boot boot-error">
        <h1>无法加载数据</h1>
        <p>{error ?? '本地服务没有响应。'}</p>
        <button type="button" className="btn btn-primary" onClick={() => void reload()}>
          <RefreshCw size={15} />
          重试
        </button>
      </div>
    );
  }

  return (
    <div className="app">
      <Sidebar />
      <div className="main">
        <TopBar />
        {error && (
          <div className="banner banner-error" role="alert">
            <span>与本地服务的连接出现问题：{error}</span>
            <button type="button" className="btn btn-sm" onClick={() => void reload()}>
              重试
            </button>
          </div>
        )}
        <main className={`content content-${route.view}`} key={route.view}>
          {route.view === 'today' && <TodayView />}
          {route.view === 'tasks' && <TasksView />}
          {route.view === 'calendar' && <CalendarView />}
          {route.view === 'notes' && <NotesView />}
          {route.view === 'review' && <ReviewView />}
          {route.view === 'trash' && <TrashView />}
          {route.view === 'settings' && <SettingsView />}
        </main>
      </div>
      <TaskDetail />
      <NewTaskModal />
      <CommandPalette />
      <ShortcutsModal />
      <ProjectModal />
      <TagModal />
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <RouterProvider>
          <AppProvider>
            <StoreProvider>
              <FocusProvider>
                <Shell />
              </FocusProvider>
            </StoreProvider>
          </AppProvider>
        </RouterProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
