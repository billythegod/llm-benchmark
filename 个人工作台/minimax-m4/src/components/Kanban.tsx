import type { Task, TaskStatus } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { cn } from '../lib/utils';
import { formatDurationShort, formatTime } from '../lib/date';
import { buildReorderItems, useTaskDnd } from './TaskList';
import { DateChips, TaskCheckbox } from './TaskRow';

export interface KanbanColumn {
  status: TaskStatus;
  label: string;
  tasks: Task[];
}

function KanbanCard({
  task,
  selected,
  dragProps,
  isDragging,
  dropPosition,
}: {
  task: Task;
  selected: boolean;
  dragProps: ReturnType<ReturnType<typeof useTaskDnd>['rowProps']>;
  isDragging: boolean;
  dropPosition: 'before' | 'after' | null;
}) {
  const { openTask } = useApp();
  const { projectById, tagById, subtaskStats } = useStore();
  const project = task.projectId ? projectById.get(task.projectId) : undefined;
  const stats = subtaskStats(task.id);
  return (
    <div
      className={cn(
        'kanban-card',
        task.status === 'done' && 'done',
        selected && 'selected',
        isDragging && 'dragging',
        dropPosition && `drop-${dropPosition}`,
      )}
      data-task-id={task.id}
      onClick={() => openTask(task.id)}
      {...dragProps}
    >
      <div className="kanban-card-top">
        <TaskCheckbox task={task} size="sm" />
        <span className="kanban-title">{task.title}</span>
      </div>
      <div className="kanban-card-meta">
        {project && (
          <span className="chip project">
            <i className="dot" style={{ background: project.color }} />
            {project.name}
          </span>
        )}
        {task.tagIds.map((id) => {
          const tag = tagById.get(id);
          return tag ? (
            <span key={id} className="chip tag" style={{ ['--tag-color' as string]: tag.color }}>
              #{tag.name}
            </span>
          ) : null;
        })}
        {task.startTime && <span className="chip time">{formatTime(task.startTime)}</span>}
        {task.estimateMinutes ? <span className="chip estimate">{formatDurationShort(task.estimateMinutes)}</span> : null}
        {stats.total > 0 && (
          <span className={cn('subtask-count', stats.done === stats.total && 'all-done')}>
            {stats.done}/{stats.total}
          </span>
        )}
        {task.priority > 0 && <span className={cn('prio-dot', `prio-${task.priority}`)} title="优先级" />}
        <DateChips task={task} />
      </div>
    </div>
  );
}

export function Kanban({ columns, selectedId }: { columns: KanbanColumn[]; selectedId?: string | null }) {
  const { reorderTasks } = useStore();
  const dnd = useTaskDnd(
    columns.map((c) => ({ key: c.status, taskIds: c.tasks.map((t) => t.id) })),
    (taskId, groupKey, index) => {
      const column = columns.find((c) => c.status === groupKey);
      if (!column) return;
      void reorderTasks(buildReorderItems(column.tasks, taskId, index, column.status));
    },
  );
  return (
    <div className="kanban">
      {columns.map((column) => (
        <section
          key={column.status}
          className={cn('kanban-col', `status-${column.status}`, dnd.over?.groupKey === column.status && 'drag-over')}
          {...dnd.groupProps(column.status)}
        >
          <header className="kanban-col-head">
            <span className="status-dot" />
            <h3>{column.label}</h3>
            <span className="group-count">{column.tasks.length}</span>
          </header>
          <div className="kanban-cards">
            {column.tasks.map((task) => (
              <KanbanCard
                key={task.id}
                task={task}
                selected={selectedId === task.id}
                dragProps={dnd.rowProps(task.id, column.status)}
                isDragging={dnd.isDragging(task.id)}
                dropPosition={dnd.dropPosition(task.id, column.status)}
              />
            ))}
            {column.tasks.length === 0 && <div className="kanban-empty">把任务拖到这里</div>}
          </div>
        </section>
      ))}
    </div>
  );
}
