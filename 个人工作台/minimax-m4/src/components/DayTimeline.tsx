// 一天的时间轴：按开始时间摆放任务块，支持拖动改时间、点击空白处新建、把未安排的任务拖进来。
import { useEffect, useMemo, useState } from 'react';
import type { DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { Task } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { clamp, cn } from '../lib/utils';
import { formatDurationShort, minutesToTime, pad, timeToMinutes, toDateStr } from '../lib/date';

const HOUR_HEIGHT = 56;
const PX_PER_MIN = HOUR_HEIGHT / 60;
const SNAP = 15;

interface Block {
  task: Task;
  start: number;
  end: number;
  col: number;
  cols: number;
}

function layoutBlocks(tasks: Task[]): Block[] {
  const items: Block[] = tasks
    .filter((t) => t.startTime)
    .map((task) => {
      const start = timeToMinutes(task.startTime as string);
      return { task, start, end: start + Math.max(20, task.estimateMinutes ?? 30), col: 0, cols: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const out: Block[] = [];
  let cluster: Block[] = [];
  let clusterEnd = -1;
  const flush = () => {
    if (cluster.length === 0) return;
    const cols = Math.max(1, ...cluster.map((i) => i.col + 1));
    for (const item of cluster) item.cols = cols;
    out.push(...cluster);
    cluster = [];
    clusterEnd = -1;
  };
  for (const item of items) {
    if (cluster.length > 0 && item.start >= clusterEnd) flush();
    const taken = new Set(cluster.filter((c) => c.end > item.start).map((c) => c.col));
    let col = 0;
    while (taken.has(col)) col += 1;
    item.col = col;
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return out;
}

function TimelineBlock({ block, startHour, isToday }: { block: Block; startHour: number; isToday: boolean }) {
  const { updateTask, projectById } = useStore();
  const { openTask } = useApp();
  const [drag, setDrag] = useState<{ startY: number; orig: number; current: number; moved: boolean } | null>(null);
  const task = block.task;
  const start = drag ? drag.current : block.start;
  const top = (start - startHour * 60) * PX_PER_MIN;
  const height = Math.max(24, (block.end - block.start) * PX_PER_MIN - 3);
  const project = task.projectId ? projectById.get(task.projectId) : undefined;

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ startY: event.clientY, orig: block.start, current: block.start, moved: false });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const deltaY = event.clientY - drag.startY;
    const delta = Math.round(deltaY / PX_PER_MIN / SNAP) * SNAP;
    const current = clamp(drag.orig + delta, 0, 23 * 60 + 45);
    setDrag({ ...drag, current, moved: drag.moved || Math.abs(deltaY) > 4 });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDrag(null);
    if (!drag.moved) openTask(task.id);
    else if (drag.current !== drag.orig) void updateTask(task.id, { startTime: minutesToTime(drag.current) });
  };

  return (
    <div
      className={cn(
        'timeline-block',
        `prio-${task.priority}`,
        task.status === 'done' && 'done',
        drag && 'dragging',
        isToday && task.status === 'doing' && 'active',
      )}
      style={{
        top,
        height,
        left: `calc(${(block.col * 100) / block.cols}% + 2px)`,
        width: `calc(${100 / block.cols}% - 6px)`,
        ['--block-color' as string]: project?.color ?? 'var(--accent)',
      }}
      role="button"
      tabIndex={0}
      aria-label={`${task.title}，${minutesToTime(start)}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openTask(task.id);
        }
      }}
    >
      <span className="timeline-block-time">
        {minutesToTime(start)}
        {task.estimateMinutes ? ` · ${formatDurationShort(task.estimateMinutes)}` : ''}
      </span>
      <span className="timeline-block-title">{task.title}</span>
    </div>
  );
}

export function DayTimeline({
  date,
  tasks,
  onCreateAt,
}: {
  date: string;
  tasks: Task[];
  onCreateAt?: (time: string) => void;
}) {
  const { updateTask, today } = useStore();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const blocks = useMemo(() => layoutBlocks(tasks), [tasks]);
  const { startHour, endHour } = useMemo(() => {
    let min = 8 * 60;
    let max = 21 * 60;
    for (const block of blocks) {
      min = Math.min(min, block.start);
      max = Math.max(max, block.end);
    }
    const start = clamp(Math.floor(min / 60) - 1, 0, 22);
    const end = clamp(Math.ceil(max / 60) + 1, start + 1, 24);
    return { startHour: start, endHour: end };
  }, [blocks]);

  const hours = useMemo(() => Array.from({ length: endHour - startHour }, (_, i) => startHour + i), [startHour, endHour]);
  const isToday = date === today;
  const nowMinutes = isToday ? now.getHours() * 60 + now.getMinutes() : null;
  const showNow = nowMinutes !== null && nowMinutes >= startHour * 60 && nowMinutes <= endHour * 60;

  const timeAt = (clientY: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const minutes = startHour * 60 + (clientY - rect.top) / PX_PER_MIN;
    return clamp(Math.round(minutes / SNAP) * SNAP, 0, 23 * 60 + 45);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    if (!id) return;
    void updateTask(id, { startTime: minutesToTime(timeAt(event.clientY, event.currentTarget)) });
  };

  return (
    <div className="timeline" style={{ height: (endHour - startHour) * HOUR_HEIGHT }}>
      {hours.map((hour) => (
        <div key={hour} className="timeline-hour" style={{ top: (hour - startHour) * HOUR_HEIGHT }}>
          <span className="timeline-hour-label">{pad(hour)}:00</span>
        </div>
      ))}
      <div
        className="timeline-grid"
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          onCreateAt?.(minutesToTime(timeAt(event.clientY, event.currentTarget)));
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }}
        onDrop={onDrop}
      >
        {blocks.map((block) => (
          <TimelineBlock key={block.task.id} block={block} startHour={startHour} isToday={isToday} />
        ))}
        {showNow && (
          <div className="timeline-now" style={{ top: (nowMinutes as number) - startHour * 60 }} title={`现在 ${toDateStr(now)}`}>
            <span />
          </div>
        )}
      </div>
    </div>
  );
}
