import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Archive,
  CalendarDays,
  ChartColumn,
  Ellipsis,
  ListTodo,
  Monitor,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash,
} from 'lucide-react';
import type { Project, Settings as AppSettings, Tag, ViewName } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { href, useRouter } from '../lib/router';
import { cn, isDueToday } from '../lib/utils';
import { Menu, MenuDivider, MenuItem, Popover, useConfirm } from '../lib/ui';
import { applyTheme } from '../lib/theme';

interface NavItemProps {
  to: string;
  view: ViewName;
  icon: ReactNode;
  label: string;
  badge?: number;
  collapsed: boolean;
  onNavigate: () => void;
}

function NavItem({ to, view, icon, label, badge, collapsed, onNavigate }: NavItemProps) {
  const { route } = useRouter();
  const active = route.view === view && (view !== 'tasks' || !route.params.get('project'));
  return (
    <a
      href={href(to)}
      className={cn('nav-item', active && 'active')}
      title={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
    >
      <span className="nav-icon">{icon}</span>
      {!collapsed && (
        <>
          <span className="nav-label">{label}</span>
          {badge ? <span className="nav-badge">{badge}</span> : null}
        </>
      )}
    </a>
  );
}

function ProjectRow({ project, collapsed }: { project: Project; collapsed: boolean }) {
  const { route } = useRouter();
  const { data, updateProject, deleteProject } = useStore();
  const { openProjectModal } = useApp();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const active = route.view === 'tasks' && route.params.get('project') === project.id;
  const count = useMemo(
    () =>
      (data?.tasks ?? []).filter((t) => !t.deletedAt && !t.parentId && t.status !== 'done' && t.projectId === project.id)
        .length,
    [data?.tasks, project.id],
  );
  const remove = async () => {
    setOpen(false);
    const ok = await confirm({
      title: `删除项目「${project.name}」？`,
      message: '项目下的任务和笔记会保留，但不再属于任何项目。',
      confirmLabel: '删除项目',
      danger: true,
    });
    if (ok) await deleteProject(project.id);
  };
  return (
    <div className={cn('side-row', active && 'active', project.archived && 'archived')}>
      <a
        href={href(`tasks?project=${project.id}`)}
        className="side-row-main"
        title={collapsed ? project.name : undefined}
        aria-current={active ? 'page' : undefined}
      >
        <i className="dot" style={{ background: project.color }} />
        {!collapsed && (
          <>
            <span className="nav-label">{project.name}</span>
            {count > 0 && <span className="nav-badge">{count}</span>}
          </>
        )}
      </a>
      {!collapsed && (
        <button
          ref={anchor}
          type="button"
          className="icon-btn icon-btn-sm row-menu"
          aria-label={`${project.name} 的操作`}
          onClick={() => setOpen((v) => !v)}
        >
          <Ellipsis size={14} />
        </button>
      )}
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} align="end" autoFocus>
        <Menu>
          <MenuItem
            icon={<Pencil size={14} />}
            onSelect={() => {
              setOpen(false);
              openProjectModal(project);
            }}
          >
            编辑
          </MenuItem>
          <MenuItem
            icon={<Archive size={14} />}
            onSelect={() => {
              setOpen(false);
              void updateProject(project.id, { archived: !project.archived });
            }}
          >
            {project.archived ? '取消归档' : '归档'}
          </MenuItem>
          <MenuDivider />
          <MenuItem icon={<Trash size={14} />} danger onSelect={() => void remove()}>
            删除
          </MenuItem>
        </Menu>
      </Popover>
    </div>
  );
}

function TagRow({ tag, collapsed }: { tag: Tag; collapsed: boolean }) {
  const { route } = useRouter();
  const { data, deleteTag } = useStore();
  const { openTagModal } = useApp();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const active = route.view === 'tasks' && route.params.get('tag') === tag.id;
  const count = useMemo(
    () => (data?.tasks ?? []).filter((t) => !t.deletedAt && t.status !== 'done' && t.tagIds.includes(tag.id)).length,
    [data?.tasks, tag.id],
  );
  const remove = async () => {
    setOpen(false);
    const ok = await confirm({
      title: `删除标签「#${tag.name}」？`,
      message: '标签会从所有任务和笔记上移除，其他内容不受影响。',
      confirmLabel: '删除标签',
      danger: true,
    });
    if (ok) await deleteTag(tag.id);
  };
  return (
    <div className={cn('side-row', active && 'active')}>
      <a
        href={href(`tasks?tag=${tag.id}`)}
        className="side-row-main"
        title={collapsed ? `#${tag.name}` : undefined}
        aria-current={active ? 'page' : undefined}
      >
        <span className="tag-hash" style={{ color: tag.color }}>
          #
        </span>
        {!collapsed && (
          <>
            <span className="nav-label">{tag.name}</span>
            {count > 0 && <span className="nav-badge">{count}</span>}
          </>
        )}
      </a>
      {!collapsed && (
        <button
          ref={anchor}
          type="button"
          className="icon-btn icon-btn-sm row-menu"
          aria-label={`标签 ${tag.name} 的操作`}
          onClick={() => setOpen((v) => !v)}
        >
          <Ellipsis size={14} />
        </button>
      )}
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} align="end" autoFocus>
        <Menu>
          <MenuItem
            icon={<Pencil size={14} />}
            onSelect={() => {
              setOpen(false);
              openTagModal(tag);
            }}
          >
            编辑
          </MenuItem>
          <MenuDivider />
          <MenuItem icon={<Trash size={14} />} danger onSelect={() => void remove()}>
            删除
          </MenuItem>
        </Menu>
      </Popover>
    </div>
  );
}

const THEME_CYCLE: AppSettings['theme'][] = ['light', 'dark', 'system'];
const THEME_LABEL: Record<AppSettings['theme'], string> = { light: '浅色', dark: '深色', system: '跟随系统' };

export function Sidebar() {
  const { data, today, settings, updateSettings } = useStore();
  const {
    openNewTask,
    setPaletteOpen,
    openProjectModal,
    openTagModal,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileNavOpen,
    setMobileNavOpen,
  } = useApp();
  const collapsed = sidebarCollapsed;

  const counts = useMemo(() => {
    const tasks = (data?.tasks ?? []).filter((t) => !t.deletedAt);
    const open = tasks.filter((t) => !t.parentId && t.status !== 'done');
    const todayCount = open.filter((t) => isDueToday(t, today)).length;
    return {
      today: todayCount,
      open: open.length,
      notes: (data?.notes ?? []).filter((n) => !n.deletedAt).length,
      trash: (data?.tasks ?? []).filter((t) => t.deletedAt).length + (data?.notes ?? []).filter((n) => n.deletedAt).length,
    };
  }, [data?.tasks, data?.notes, today]);

  const projects = useMemo(() => {
    const list = [...(data?.projects ?? [])];
    return list.sort((a, b) => Number(a.archived) - Number(b.archived) || a.sortOrder - b.sortOrder);
  }, [data?.projects]);
  const tags = data?.tags ?? [];

  const nextTheme = () => {
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(settings.theme) + 1) % THEME_CYCLE.length];
    applyTheme(next);
    void updateSettings({ theme: next });
  };
  const ThemeIcon = settings.theme === 'light' ? Sun : settings.theme === 'dark' ? Moon : Monitor;

  const closeMobile = () => setMobileNavOpen(false);

  return (
    <>
      {mobileNavOpen && <div className="sidebar-backdrop" onClick={closeMobile} />}
      <aside className={cn('sidebar', collapsed && 'collapsed', mobileNavOpen && 'mobile-open')}>
        <div className="sidebar-head">
          <a href={href('today')} className="brand" onClick={closeMobile} aria-label="个人工作台">
            <span className="brand-logo" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="22" height="22">
                <rect width="32" height="32" rx="8" fill="currentColor" />
                <path d="M9 10.5h14M9 16h14M9 21.5h9" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </span>
            {!collapsed && <span className="brand-name">工作台</span>}
          </a>
          <button
            type="button"
            className="icon-btn sidebar-toggle"
            aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
            title={collapsed ? '展开侧边栏' : '收起侧边栏'}
            onClick={() => setSidebarCollapsed(!collapsed)}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <div className="sidebar-actions">
          <button
            type="button"
            className="btn btn-primary sidebar-new"
            title="新建任务（N）"
            onClick={() => {
              closeMobile();
              openNewTask();
            }}
          >
            <Plus size={16} />
            {!collapsed && <span>新建任务</span>}
          </button>
          <button
            type="button"
            className="sidebar-search"
            title="搜索与命令（⌘K）"
            aria-label="搜索与命令"
            onClick={() => {
              closeMobile();
              setPaletteOpen(true);
            }}
          >
            <Search size={15} />
            {!collapsed && (
              <>
                <span>搜索…</span>
                <kbd className="kbd">⌘K</kbd>
              </>
            )}
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="主导航">
          <NavItem to="today" view="today" icon={<Sun size={17} />} label="今日" badge={counts.today} collapsed={collapsed} onNavigate={closeMobile} />
          <NavItem to="tasks" view="tasks" icon={<ListTodo size={17} />} label="任务" badge={counts.open} collapsed={collapsed} onNavigate={closeMobile} />
          <NavItem to="calendar" view="calendar" icon={<CalendarDays size={17} />} label="日历" collapsed={collapsed} onNavigate={closeMobile} />
          <NavItem to="notes" view="notes" icon={<NotebookPen size={17} />} label="笔记" badge={counts.notes} collapsed={collapsed} onNavigate={closeMobile} />
          <NavItem to="review" view="review" icon={<ChartColumn size={17} />} label="复盘" collapsed={collapsed} onNavigate={closeMobile} />
        </nav>

        <div className="sidebar-scroll">
          <section className="sidebar-section">
            <div className="section-title">
              {!collapsed && <span>项目</span>}
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="新建项目"
                title="新建项目"
                onClick={() => openProjectModal(null)}
              >
                <Plus size={14} />
              </button>
            </div>
            {projects.length === 0 && !collapsed && <div className="sidebar-empty">还没有项目</div>}
            {projects.map((project) => (
              <ProjectRow key={project.id} project={project} collapsed={collapsed} />
            ))}
          </section>

          <section className="sidebar-section">
            <div className="section-title">
              {!collapsed && <span>标签</span>}
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="新建标签"
                title="新建标签"
                onClick={() => openTagModal(null)}
              >
                <Plus size={14} />
              </button>
            </div>
            {tags.length === 0 && !collapsed && <div className="sidebar-empty">还没有标签</div>}
            {tags.map((tag) => (
              <TagRow key={tag.id} tag={tag} collapsed={collapsed} />
            ))}
          </section>
        </div>

        <div className="sidebar-foot">
          <NavItem to="trash" view="trash" icon={<Trash size={17} />} label="回收站" badge={counts.trash} collapsed={collapsed} onNavigate={closeMobile} />
          <NavItem to="settings" view="settings" icon={<Settings size={17} />} label="设置" collapsed={collapsed} onNavigate={closeMobile} />
          <button
            type="button"
            className="nav-item theme-toggle"
            title={`外观：${THEME_LABEL[settings.theme]}（点击切换）`}
            aria-label={`外观：${THEME_LABEL[settings.theme]}，点击切换`}
            onClick={nextTheme}
          >
            <span className="nav-icon">
              <ThemeIcon size={17} />
            </span>
            {!collapsed && <span className="nav-label">外观 · {THEME_LABEL[settings.theme]}</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
