import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import {
  CalendarDays,
  Download,
  Folder,
  Hash,
  Keyboard,
  ListTodo,
  Monitor,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Settings,
  SquarePen,
  Sun,
  Timer,
  Trash,
  ChartColumn,
  CircleCheck,
} from 'lucide-react';
import { useApp } from '../lib/app';
import { useRouter } from '../lib/router';
import { useStore } from '../lib/store';
import { useFocus } from '../lib/focus';
import { Modal, useToast } from '../lib/ui';
import { applyTheme } from '../lib/theme';
import { cn, noteDisplayTitle, noteSnippet } from '../lib/utils';
import { dueInfo } from '../lib/date';

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  icon: ReactNode;
  onSelect: () => void;
  shortcut?: string;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const index = text.toLowerCase().indexOf(q.toLowerCase());
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + q.length)}</mark>
      {text.slice(index + q.length)}
    </>
  );
}

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, openNewTask, openTask, openNote, setShortcutsOpen } = useApp();
  const { navigate } = useRouter();
  const { data, createTask, today, settings, updateSettings, exportBackup, projectById } = useStore();
  const { start: startFocus } = useFocus();
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const close = () => setPaletteOpen(false);

  useEffect(() => {
    if (paletteOpen) {
      setQuery('');
      setActive(0);
    }
  }, [paletteOpen]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [active, paletteOpen]);

  const createFromQuery = useCallback(async () => {
    const title = query.trim();
    if (!title) return;
    close();
    const created = await createTask({ title, scheduledDate: today, dueDate: today });
    if (created) toast(`已创建「${created.title}」`, { type: 'success' });
  }, [query, createTask, today, toast]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (...fields: (string | undefined)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q));
    const go = (to: string) => () => {
      navigate(to);
      close();
    };
    const out: PaletteItem[] = [];

    const commands: PaletteItem[] = [
      {
        id: 'new-task',
        group: '命令',
        title: '新建任务',
        icon: <Plus size={15} />,
        shortcut: 'N',
        onSelect: () => {
          close();
          openNewTask();
        },
      },
      {
        id: 'new-note',
        group: '命令',
        title: '新建笔记',
        icon: <SquarePen size={15} />,
        shortcut: '⇧N',
        onSelect: () => {
          close();
          navigate('notes?new=1');
        },
      },
      { id: 'go-today', group: '命令', title: '前往今日', icon: <Sun size={15} />, shortcut: 'G T', onSelect: go('today') },
      { id: 'go-tasks', group: '命令', title: '前往任务', icon: <ListTodo size={15} />, shortcut: 'G K', onSelect: go('tasks') },
      { id: 'go-calendar', group: '命令', title: '前往日历', icon: <CalendarDays size={15} />, shortcut: 'G C', onSelect: go('calendar') },
      { id: 'go-notes', group: '命令', title: '前往笔记', icon: <NotebookPen size={15} />, shortcut: 'G N', onSelect: go('notes') },
      { id: 'go-review', group: '命令', title: '前往复盘', icon: <ChartColumn size={15} />, shortcut: 'G R', onSelect: go('review') },
      { id: 'go-trash', group: '命令', title: '前往回收站', icon: <Trash size={15} />, shortcut: 'G X', onSelect: go('trash') },
      { id: 'go-settings', group: '命令', title: '前往设置', icon: <Settings size={15} />, shortcut: 'G S', onSelect: go('settings') },
      {
        id: 'focus',
        group: '命令',
        title: '开始专注',
        icon: <Timer size={15} />,
        onSelect: () => {
          close();
          startFocus();
          toast('专注计时已开始');
        },
      },
      ...(['light', 'dark', 'system'] as const)
        .filter((theme) => theme !== settings.theme)
        .map((theme) => ({
          id: `theme-${theme}`,
          group: '命令',
          title: theme === 'light' ? '切换到浅色外观' : theme === 'dark' ? '切换到深色外观' : '外观跟随系统',
          icon: theme === 'light' ? <Sun size={15} /> : theme === 'dark' ? <Moon size={15} /> : <Monitor size={15} />,
          onSelect: () => {
            close();
            applyTheme(theme);
            void updateSettings({ theme });
          },
        })),
      {
        id: 'export',
        group: '命令',
        title: '导出备份',
        icon: <Download size={15} />,
        onSelect: () => {
          close();
          void exportBackup();
        },
      },
      {
        id: 'shortcuts',
        group: '命令',
        title: '查看快捷键',
        icon: <Keyboard size={15} />,
        shortcut: '?',
        onSelect: () => {
          close();
          setShortcutsOpen(true);
        },
      },
    ];

    const allTasks = (data?.tasks ?? []).filter((t) => !t.deletedAt);
    const tasks = allTasks
      .filter((t) => match(t.title, t.notes))
      .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || b.updatedAt.localeCompare(a.updatedAt));
    const notes = (data?.notes ?? []).filter((n) => !n.deletedAt && match(n.title, n.content));
    const projects = (data?.projects ?? []).filter((p) => match(p.name));
    const tags = (data?.tags ?? []).filter((t) => match(t.name));

    const createItem: PaletteItem | null = q
      ? {
          id: 'create-task',
          group: '操作',
          title: `新建任务「${query.trim()}」`,
          subtitle: '计划到今天',
          icon: <Plus size={15} />,
          shortcut: '⌘↵',
          onSelect: () => void createFromQuery(),
        }
      : null;

    if (createItem && tasks.length === 0 && notes.length === 0) out.push(createItem);

    if (q) {
      for (const task of tasks.slice(0, 8)) {
        const project = task.projectId ? projectById.get(task.projectId) : undefined;
        const due = dueInfo(task.dueDate ?? task.scheduledDate, today);
        out.push({
          id: `task-${task.id}`,
          group: '任务',
          title: task.title,
          subtitle: [project?.name, due.label, task.status === 'done' ? '已完成' : ''].filter(Boolean).join(' · '),
          icon: task.status === 'done' ? <CircleCheck size={15} /> : <ListTodo size={15} />,
          onSelect: () => {
            close();
            openTask(task.id);
          },
        });
      }
      for (const note of notes.slice(0, 6)) {
        out.push({
          id: `note-${note.id}`,
          group: '笔记',
          title: noteDisplayTitle(note),
          subtitle: noteSnippet(note, 60),
          icon: <NotebookPen size={15} />,
          onSelect: () => {
            close();
            openNote(note.id);
          },
        });
      }
      for (const project of projects.slice(0, 5)) {
        out.push({
          id: `project-${project.id}`,
          group: '项目',
          title: project.name,
          icon: <Folder size={15} style={{ color: project.color }} />,
          onSelect: go(`tasks?project=${project.id}`),
        });
      }
      for (const tag of tags.slice(0, 5)) {
        out.push({
          id: `tag-${tag.id}`,
          group: '标签',
          title: `#${tag.name}`,
          icon: <Hash size={15} style={{ color: tag.color }} />,
          onSelect: go(`tasks?tag=${tag.id}`),
        });
      }
      if (createItem && out.length === 0) out.push(createItem);
      out.push(...commands.filter((c) => match(c.title)));
    } else {
      out.push(...commands.slice(0, 9));
      for (const task of tasks.slice(0, 5)) {
        out.push({
          id: `task-${task.id}`,
          group: '最近的任务',
          title: task.title,
          icon: <ListTodo size={15} />,
          onSelect: () => {
            close();
            openTask(task.id);
          },
        });
      }
    }
    return out;
  }, [query, data, today, settings.theme, projectById, navigate, openNewTask, openTask, openNote, setShortcutsOpen, startFocus, toast, updateSettings, exportBackup, createFromQuery]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (items.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => (i + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (i - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (event.metaKey || event.ctrlKey) void createFromQuery();
      else items[Math.min(active, items.length - 1)]?.onSelect();
    }
  };

  let lastGroup = '';
  const safeActive = Math.min(active, Math.max(0, items.length - 1));

  return (
    <Modal open={paletteOpen} onClose={close} size="md" className="palette">
      <div className="palette-input-row">
        <Search size={17} />
        <input
          data-autofocus
          className="palette-input"
          value={query}
          placeholder="搜索任务、笔记、项目，或输入命令…"
          aria-label="搜索与命令"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <kbd className="kbd">Esc</kbd>
      </div>
      <div className="palette-list" ref={listRef} role="listbox">
        {items.length === 0 && <div className="palette-empty">没有找到匹配的内容</div>}
        {items.map((item, index) => {
          const showGroup = item.group !== lastGroup;
          lastGroup = item.group;
          return (
            <div key={item.id}>
              {showGroup && <div className="palette-group">{item.group}</div>}
              <button
                type="button"
                role="option"
                aria-selected={index === safeActive}
                className={cn('palette-item', index === safeActive && 'active')}
                onMouseEnter={() => setActive(index)}
                onClick={item.onSelect}
              >
                <span className="palette-icon">{item.icon}</span>
                <span className="palette-text">
                  <span className="palette-title">
                    <Highlight text={item.title} query={query} />
                  </span>
                  {item.subtitle && <span className="palette-subtitle">{item.subtitle}</span>}
                </span>
                {item.shortcut && <kbd className="kbd">{item.shortcut}</kbd>}
              </button>
            </div>
          );
        })}
      </div>
      <div className="palette-foot">
        <span>
          <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> 选择
        </span>
        <span>
          <kbd className="kbd">↵</kbd> 打开
        </span>
        <span>
          <kbd className="kbd">⌘↵</kbd> 直接创建任务
        </span>
      </div>
    </Modal>
  );
}
