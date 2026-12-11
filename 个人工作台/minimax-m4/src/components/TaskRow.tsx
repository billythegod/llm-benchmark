import { useRef, useState } from 'react';
import type { DragEvent, MouseEvent } from 'react';
import {
  Calendar,
  ChevronRight,
  Circle,
  CircleDot,
  Clock,
  Copy,
  Ellipsis,
  Flag,
  GripVertical,
  Plus,
  Repeat,
  Trash,
  X,
  Check,
} from 'lucide-react';
import type { Task } from '../types';
import { PRIORITY_LABEL } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { cn } from '../lib/utils';
import { addDays, dueInfo, formatDurationShort, formatTime, startOfWeek } from '../lib/date';
import { Menu, MenuDivider, MenuItem, MenuLabel, Popover } from '../lib/ui';

export function TaskCheckbox({ task, size = 'md' }: { task: Task; size?: 'sm' | 'md' | 'lg' }) {
  const { toggleTaskDone } = useStore();
  const done = task.status === 'done';
  const label = done ? '标记为未完成' : '标记为已完成';
  return (
    <button
      type="button"
      className={cn('check', `check-${size}`, task.status)}
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        void toggleTaskDone(task.id);
      }}
    >
      {done ? <Check size={size === 'sm' ? 11 : size === 'lg' ? 16 : 13} strokeWidth={3} /> : task.status === 'doing' ? <span className="check-dot" /> : null}
    </button>
  );
}

export function TaskMenu({ task, onClose, onBeforeDelete }: { task: Task; onClose: () => void; onBeforeDelete?: () => void }) {
  const { updateTask, toggleTaskDone, deleteTask, duplicateTask, data, today } = useStore();
  const projects = (data?.projects ?? []).filter((p) => !p.archived);
  const set = (patch: Partial<Task>) => {
    void updateTask(task.id, patch);
    onClose();
  };
  return (
    <Menu>
      <MenuItem
        icon={task.status === 'done' ? <Circle /> : <Check />}
        onSelect={() => {
          void toggleTaskDone(task.id);
          onClose();
        }}
      >
        {task.status === 'done' ? '标记为未完成' : '标记为已完成'}
      </MenuItem>
      {task.status === 'todo' && (
        <MenuItem icon={<CircleDot />} onSelect={() => set({ status: 'doing' })}>
          标记为进行中
        </MenuItem>
      )}
      <MenuDivider />
      <MenuLabel>改期</MenuLabel>
      <MenuItem icon={<Calendar />} onSelect={() => set({ scheduledDate: today })}>
        改到今天
      </MenuItem>
      <MenuItem onSelect={() => set({ scheduledDate: addDays(today, 1) })}>改到明天</MenuItem>
      <MenuItem onSelect={() => set({ scheduledDate: startOfWeek(addDays(today, 7), 1) })}>改到下周</MenuItem>
      {(task.scheduledDate || task.dueDate) && (
        <MenuItem onSelect={() => set({ scheduledDate: null, dueDate: null })}>清除日期</MenuItem>
      )}
      {projects.length > 0 && (
        <>
          <MenuDivider />
          <MenuLabel>移动到项目</MenuLabel>
          {projects.map((project) => (
            <MenuItem
              key={project.id}
              selected={task.projectId === project.id}
              icon={<i className="dot" style={{ background: project.color }} />}
              onSelect={() => set({ projectId: project.id })}
            >
              {project.name}
            </MenuItem>
          ))}
        </>
      )}
      <MenuDivider />
      <MenuItem
        icon={<Copy />}
        onSelect={() => {
          void duplicateTask(task.id);
          onClose();
        }}
      >
        创建副本
      </MenuItem>
      <MenuItem
        icon={<Trash />}
        danger
        onSelect={() => {
          onBeforeDelete?.();
          void deleteTask(task.id);
          onClose();
        }}
      >
        移到回收站
      </MenuItem>
    </Menu>
  );
}

export function DateChips({ task }: { task: Task }) {
  const { today } = useStore();
  const done = task.status === 'done';
  const due = task.dueDate ? dueInfo(task.dueDate, today) : null;
  const scheduled =
    task.scheduledDate && task.scheduledDate !== task.dueDate ? dueInfo(task.scheduledDate, today, true) : null;
  return (
    <>
      {scheduled && (
        <span
          className={cn('chip', 'date', `tone-${done ? 'none' : scheduled.tone}`)}
          title={`计划日期：${task.scheduledDate}`}
        >
          <Calendar size={12} />
          {scheduled.label}
        </span>
      )}
      {due && (
        <span className={cn('chip', 'date', `tone-${done ? 'none' : due.tone}`)} title={`截止日期：${task.dueDate}`}>
          <Flag size={12} />
          {due.label}
        </span>
      )}
    </>
  );
}

export interface TaskRowProps {
  task: Task;
  selected?: boolean;
  showProject?: boolean;
  showDate?: boolean;
  draggable?: boolean;
  isDragging?: boolean;
  dropPosition?: 'before' | 'after' | null;
  onDragStart?: (event: DragEvent<HTMLDivElement>) => void;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  onDrop?: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: (event: DragEvent<HTMLDivElement>) => void;
  compact?: boolean;
  /** 是否允许展开子任务（默认允许） */
  expandable?: boolean;
}

export function TaskRow({
  task,
  selected = false,
  showProject = true,
  showDate = true,
  draggable = false,
  isDragging = false,
  dropPosition = null,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  compact = false,
  expandable = true,
}: TaskRowProps) {
  const { openTask } = useApp();
  const { childrenOf, subtaskStats, projectById, tagById, createTask, deleteTask } = useStore();
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [subTitle, setSubTitle] = useState('');
  const menuAnchor = useRef<HTMLButtonElement>(null);

  const done = task.status === 'done';
  const stats = subtaskStats(task.id);
  const children = expanded ? childrenOf(task.id) : [];
  const project = task.projectId ? projectById.get(task.projectId) : undefined;

  const addSubtask = async () => {
    const title = subTitle.trim();
    if (!title) return;
    setSubTitle('');
    await createTask({ title, parentId: task.id, projectId: task.projectId, status: 'todo' });
  };

  const stop = (event: MouseEvent) => event.stopPropagation();

  return (
    <div className={cn('task-item', isDragging && 'dragging', dropPosition && `drop-${dropPosition}`)}>
      <div
        className={cn('task-row', done && 'done', selected && 'selected', compact && 'compact')}
        data-task-id={task.id}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
        onClick={() => openTask(task.id)}
      >
        {draggable && (
          <span className="grip" aria-hidden="true">
            <GripVertical size={14} />
          </span>
        )}
        <TaskCheckbox task={task} size={compact ? 'sm' : 'md'} />
        <div className="task-main">
          {expandable && stats.total > 0 && (
            <button
              type="button"
              className={cn('subtask-toggle', expanded && 'open')}
              aria-label={expanded ? '收起子任务' : '展开子任务'}
              onClick={(event) => {
                event.stopPropagation();
                setExpanded((v) => !v);
              }}
            >
              <ChevronRight size={13} />
            </button>
          )}
          <span className="task-title">{task.title}</span>
          {stats.total > 0 && (
            <span className={cn('subtask-count', stats.done === stats.total && 'all-done')} title="子任务进度">
              {stats.done}/{stats.total}
            </span>
          )}
        </div>
        <div className="task-meta">
          {task.tagIds.map((id) => {
            const tag = tagById.get(id);
            return tag ? (
              <span key={id} className="chip tag" style={{ ['--tag-color' as string]: tag.color }}>
                #{tag.name}
              </span>
            ) : null;
          })}
          {showProject && project && (
            <span className="chip project" title={`项目：${project.name}`}>
              <i className="dot" style={{ background: project.color }} />
              {project.name}
            </span>
          )}
          {task.startTime && (
            <span className="chip time" title="开始时间">
              <Clock size={12} />
              {formatTime(task.startTime)}
            </span>
          )}
          {task.estimateMinutes ? (
            <span className="chip estimate" title="预计时长">
              {formatDurationShort(task.estimateMinutes)}
            </span>
          ) : null}
          {task.priority > 0 && (
            <span className={cn('chip', 'prio', `prio-${task.priority}`)} title={`优先级：${PRIORITY_LABEL[task.priority]}`}>
              <Flag size={12} />
              {PRIORITY_LABEL[task.priority]}
            </span>
          )}
          {task.recurrence && (
            <span className="chip repeat" title="重复任务">
              <Repeat size={12} />
            </span>
          )}
          {showDate && <DateChips task={task} />}
        </div>
        <div className="task-actions" onClick={stop}>
          <button
            ref={menuAnchor}
            type="button"
            className="icon-btn icon-btn-sm row-menu"
            aria-label="更多操作"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Ellipsis size={15} />
          </button>
        </div>
      </div>
      <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuAnchor} align="end" autoFocus>
        <TaskMenu task={task} onClose={() => setMenuOpen(false)} />
      </Popover>

      {expanded && (
        <div className="subtasks">
          {children.map((child) => (
            <div key={child.id} className={cn('subtask-row', child.status === 'done' && 'done')}>
              <TaskCheckbox task={child} size="sm" />
              <span className="subtask-title" onClick={() => openTask(child.id)}>
                {child.title}
              </span>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="删除子任务"
                onClick={() => void deleteTask(child.id)}
              >
                <X size={13} />
              </button>
            </div>
          ))}
          <form
            className="subtask-add"
            onSubmit={(event) => {
              event.preventDefault();
              void addSubtask();
            }}
          >
            <Plus size={13} />
            <input
              value={subTitle}
              onChange={(event) => setSubTitle(event.target.value)}
              placeholder="添加子任务，回车保存"
              aria-label="添加子任务"
            />
          </form>
        </div>
      )}
    </div>
  );
}
