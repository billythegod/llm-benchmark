// 任务列表（分组 + 拖拽排序）与拖拽逻辑。
import { useCallback, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Task, TaskStatus } from '../types';
import { clamp, cn } from '../lib/utils';
import { TaskRow } from './TaskRow';

export interface DropTarget {
  groupKey: string;
  index: number;
}

interface DndGroup {
  key: string;
  taskIds: string[];
}

/**
 * 原生 HTML5 拖拽。onDrop(taskId, groupKey, index) 中：
 * index 表示把任务插入到目标分组（去掉被拖动任务之后）的第几个位置。
 */
export function useTaskDnd(groups: DndGroup[], onDrop: (taskId: string, groupKey: string, index: number) => void) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [over, setOverState] = useState<DropTarget | null>(null);
  const overRef = useRef<DropTarget | null>(null);
  const draggingRef = useRef<string | null>(null);
  const frameRef = useRef<number | null>(null);
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  const setOver = useCallback((next: DropTarget | null) => {
    overRef.current = next;
    setOverState((prev) =>
      prev?.groupKey === next?.groupKey && prev?.index === next?.index ? prev : next,
    );
  }, []);

  const clear = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    draggingRef.current = null;
    overRef.current = null;
    setDraggingId(null);
    setOverState(null);
  }, []);

  const rowProps = useCallback(
    (taskId: string, groupKey: string) => ({
      draggable: true,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        draggingRef.current = taskId;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', taskId);
        // 延后一帧再标记拖动中的样式，避免浏览器取消拖拽
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = null;
          setDraggingId(taskId);
        });
      },
      onDragEnd: () => clear(),
      onDragOver: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const group = groupsRef.current.find((g) => g.key === groupKey);
        if (!group) return;
        const list = group.taskIds.filter((id) => id !== draggingRef.current);
        const idx = list.indexOf(taskId);
        if (idx < 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const before = event.clientY < rect.top + rect.height / 2;
        setOver({ groupKey, index: before ? idx : idx + 1 });
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const id = draggingRef.current;
        const target = overRef.current;
        if (id && target) onDropRef.current(id, target.groupKey, target.index);
        clear();
      },
    }),
    [clear, setOver],
  );

  const groupProps = useCallback(
    (groupKey: string) => ({
      onDragOver: (event: DragEvent<HTMLElement>) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-task-id]')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const group = groupsRef.current.find((g) => g.key === groupKey);
        if (!group) return;
        const list = group.taskIds.filter((id) => id !== draggingRef.current);
        setOver({ groupKey, index: list.length });
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        const id = draggingRef.current;
        const target = overRef.current;
        if (id && target) onDropRef.current(id, target.groupKey, target.index);
        clear();
      },
    }),
    [clear, setOver],
  );

  const dropPosition = useCallback(
    (taskId: string, groupKey: string): 'before' | 'after' | null => {
      if (!over || over.groupKey !== groupKey) return null;
      const group = groupsRef.current.find((g) => g.key === groupKey);
      if (!group) return null;
      const list = group.taskIds.filter((id) => id !== draggingId);
      const idx = list.indexOf(taskId);
      if (idx < 0) return null;
      if (over.index === idx) return 'before';
      if (over.index === idx + 1) return 'after';
      return null;
    },
    [over, draggingId],
  );

  return {
    draggingId,
    over,
    rowProps,
    groupProps,
    dropPosition,
    isDragging: (taskId: string) => draggingId === taskId,
  };
}

/**
 * 计算一次拖放后的排序数据：目标分组整体重新编号（间隔 10），
 * 这样不会出现小数排序值精度耗尽的问题。
 */
export function buildReorderItems(
  targetList: Task[],
  movedId: string,
  index: number,
  status?: TaskStatus,
): { id: string; sortOrder: number; status?: TaskStatus }[] {
  const moved = targetList.find((t) => t.id === movedId);
  const without = targetList.filter((t) => t.id !== movedId);
  const at = clamp(index, 0, without.length);
  const ordered: Pick<Task, 'id'>[] = [...without.slice(0, at), moved ?? { id: movedId }, ...without.slice(at)];
  return ordered.map((task, i) => ({
    id: task.id,
    sortOrder: (i + 1) * 10,
    ...(status && task.id === movedId ? { status } : {}),
  }));
}

export interface TaskGroup {
  key: string;
  label: ReactNode;
  tasks: Task[];
  tone?: string;
  action?: ReactNode;
  emptyText?: string;
}

interface TaskListProps {
  groups: TaskGroup[];
  onDrop?: (taskId: string, groupKey: string, index: number) => void;
  sortable?: boolean;
  selectedId?: string | null;
  showProject?: boolean;
  showDate?: boolean;
  collapsed?: Set<string>;
  onToggleCollapse?: (key: string) => void;
  emptyState?: ReactNode;
  compact?: boolean;
}

export function TaskList({
  groups,
  onDrop,
  sortable = false,
  selectedId,
  showProject = true,
  showDate = true,
  collapsed,
  onToggleCollapse,
  emptyState,
  compact = false,
}: TaskListProps) {
  const dnd = useTaskDnd(
    groups.map((g) => ({ key: g.key, taskIds: g.tasks.map((t) => t.id) })),
    (taskId, groupKey, index) => onDrop?.(taskId, groupKey, index),
  );
  const total = groups.reduce((sum, g) => sum + g.tasks.length, 0);
  if (total === 0 && emptyState) return <>{emptyState}</>;

  return (
    <div className="task-list">
      {groups.map((group) => {
        const isCollapsed = collapsed?.has(group.key) ?? false;
        const collapsible = !!onToggleCollapse;
        return (
          <section
            key={group.key}
            className={cn('task-group', group.tone && `tone-${group.tone}`, dnd.over?.groupKey === group.key && 'drag-over')}
            {...(sortable ? dnd.groupProps(group.key) : {})}
          >
            <header
              className={cn('task-group-head', collapsible && 'clickable')}
              onClick={collapsible ? () => onToggleCollapse(group.key) : undefined}
            >
              {collapsible && <ChevronRight size={14} className={cn('collapse-icon', !isCollapsed && 'open')} />}
              <span className="group-label">{group.label}</span>
              <span className="group-count">{group.tasks.length}</span>
              {group.action && (
                <span className="group-action" onClick={(event) => event.stopPropagation()}>
                  {group.action}
                </span>
              )}
            </header>
            {!isCollapsed && (
              <div className="task-group-body">
                {group.tasks.length === 0 ? (
                  <div className="group-empty">{group.emptyText ?? '这里还没有任务'}</div>
                ) : (
                  group.tasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      selected={selectedId === task.id}
                      showProject={showProject}
                      showDate={showDate}
                      compact={compact}
                      draggable={sortable}
                      isDragging={sortable && dnd.isDragging(task.id)}
                      dropPosition={sortable ? dnd.dropPosition(task.id, group.key) : null}
                      {...(sortable ? dnd.rowProps(task.id, group.key) : {})}
                    />
                  ))
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
