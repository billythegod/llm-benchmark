import { Menu, PanelLeftOpen, Plus, Search } from 'lucide-react';
import { useApp } from '../lib/app';
import { useRouter } from '../lib/router';
import { useStore } from '../lib/store';
import { FocusChip } from './FocusTimer';

const VIEW_TITLES: Record<string, string> = {
  today: '今日',
  tasks: '全部任务',
  calendar: '日历',
  notes: '笔记',
  review: '复盘',
  trash: '回收站',
  settings: '设置',
};

export function TopBar() {
  const { route } = useRouter();
  const { projectById, tagById } = useStore();  const { setPaletteOpen, openNewTask, setMobileNavOpen, sidebarCollapsed, setSidebarCollapsed } = useApp();

  let title = VIEW_TITLES[route.view] ?? '工作台';
  if (route.view === 'tasks') {
    const projectId = route.params.get('project');
    const tagId = route.params.get('tag');
    if (projectId) title = projectById.get(projectId)?.name ?? '项目';
    else if (tagId) title = `#${tagById.get(tagId)?.name ?? '标签'}`;
  }
  return (    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="icon-btn mobile-only" aria-label="打开菜单" onClick={() => setMobileNavOpen(true)}>
          <Menu size={18} />
        </button>
        {sidebarCollapsed && (
          <button
            type="button"
            className="icon-btn desktop-only"
            aria-label="展开侧边栏"
            title="展开侧边栏"
            onClick={() => setSidebarCollapsed(false)}
          >
            <PanelLeftOpen size={17} />
          </button>
        )}
        <h1 className="topbar-title">{title}</h1>
      </div>
      <div className="topbar-right">
        <FocusChip />
        <button type="button" className="btn btn-ghost btn-sm topbar-search" onClick={() => setPaletteOpen(true)}>
          <Search size={15} />
          <span>搜索</span>
          <kbd className="kbd">⌘K</kbd>
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => openNewTask()}>
          <Plus size={15} />
          <span>新建</span>
        </button>
      </div>
    </header>
  );
}
