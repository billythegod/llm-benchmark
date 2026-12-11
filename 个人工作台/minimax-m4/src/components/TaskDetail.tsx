import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CornerDownRight, Ellipsis, Plus, Timer, X } from 'lucide-react';
import type { Priority, Recurrence, Task, TaskStatus } from '../types';
import { RECURRENCE_LABEL } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { useFocus } from '../lib/focus';
import { useRouter } from '../lib/router';
import { cn } from '../lib/utils';
import { formatDateTime, formatDuration, formatRelativeTime } from '../lib/date';
import { Drawer, Popover, Segmented } from '../lib/ui';
import { DateField, PriorityPicker, ProjectSelect, TagPicker, useDateQuick } from './Pickers';
import { TaskCheckbox, TaskMenu } from './TaskRow';

function useAutoGrow(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    measure();
    const frame = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
    };
  }, [value]);
  return ref;
}

const ESTIMATE_PRESETS = [15, 30, 45, 60, 90];

function TaskDetailContent({ task }: { task: Task }) {
  const { updateTask, toggleTaskDone, childrenOf, subtaskStats, createTask, deleteTask, data, taskById } = useStore();
  const { openTask, closeTask } = useApp();
  const { start: startFocus } = useFocus();
  const quick = useDateQuick();

  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [subTitle, setSubTitle] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const titleRef = useAutoGrow(title);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const timerRef = useRef<number | null>(null);
  const discarding = useRef(false);
  const menuAnchor = useRef<HTMLButtonElement>(null);
  const subInputRef = useRef<HTMLInputElement>(null);

  const commitNotes = useCallback(
    (value: string) => {
      setSaveState('saving');
      void updateTask(task.id, { notes: value }).then(() => setSaveState('saved'));
    },
    [task.id, updateTask],
  );

  const flushNotes = useCallback(() => {
    if (timerRef.current === null || discarding.current) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
    commitNotes(notesRef.current);
  }, [commitNotes]);

  // 切换任务或关闭面板时，把尚未保存的备注写回
  useEffect(() => () => flushNotes(), [flushNotes]);

  const onNotesChange = (value: string) => {
    setNotes(value);
    setSaveState('saving');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      commitNotes(value);
    }, 600);
  };

  const commitTitle = () => {
    const next = title.trim();
    if (!next) {
      setTitle(task.title);
      return;
    }
    if (next !== task.title) void updateTask(task.id, { title: next });
  };

  const children = childrenOf(task.id);
  const stats = subtaskStats(task.id);
  const parent = task.parentId ? taskById.get(task.parentId) : undefined;
  const focusMinutes = useMemo(
    () =>
      (data?.focusSessions ?? [])
        .filter((s) => s.taskId === task.id && s.kind === 'work')
        .reduce((sum, s) => sum + s.minutes, 0),
    [data?.focusSessions, task.id],
  );

  const addSubtask = async () => {
    const value = subTitle.trim();
    if (!value) return;
    setSubTitle('');
    await createTask({ title: value, parentId: task.id, projectId: task.projectId, status: 'todo' });
    subInputRef.current?.focus();
  };

  const set = <K extends keyof Task>(key: K, value: Task[K]) => {
    void updateTask(task.id, { [key]: value } as Partial<Task>);
  };

  return (
    <div
      className="detail"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          void toggleTaskDone(task.id);
        }
      }}
    >
      <header className="detail-head">
        <TaskCheckbox task={task} size="lg" />
        <textarea
          ref={titleRef}
          className="detail-title"
          value={title}
          rows={1}
          aria-label="任务标题"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <button type="button" className="icon-btn" aria-label="关闭详情" onClick={closeTask}>
          <X size={17} />
        </button>
      </header>

      <div className="detail-body">
        {parent && (
          <button type="button" className="parent-link" onClick={() => openTask(parent.id)}>
            <CornerDownRight size={13} />
            <span>{parent.title}</span>
          </button>
        )}

        <div className="detail-grid">
          <div className="detail-label">状态</div>
          <div className="detail-value">
            <Segmented<TaskStatus>
              size="sm"
              value={task.status}
              onChange={(status) => set('status', status)}
              options={[
                { value: 'todo', label: '待办' },
                { value: 'doing', label: '进行中' },
                { value: 'done', label: '已完成' },
              ]}
            />
          </div>

          <div className="detail-label">优先级</div>
          <div className="detail-value">
            <PriorityPicker value={task.priority} onChange={(priority: Priority) => set('priority', priority)} />
          </div>

          <div className="detail-label">项目</div>
          <div className="detail-value">
            <ProjectSelect value={task.projectId} onChange={(id) => set('projectId', id)} />
          </div>

          <div className="detail-label">标签</div>
          <div className="detail-value">
            <TagPicker value={task.tagIds} onChange={(ids) => set('tagIds', ids)} />
          </div>

          <div className="detail-label">计划</div>
          <div className="detail-value">
            <DateField
              ariaLabel="计划日期"
              value={task.scheduledDate}
              onChange={(value) => set('scheduledDate', value)}
              quick={[quick.today, quick.tomorrow, quick.nextWeek]}
            />
          </div>

          <div className="detail-label">截止</div>
          <div className="detail-value">
            <DateField ariaLabel="截止日期" value={task.dueDate} onChange={(value) => set('dueDate', value)} />
          </div>

          <div className="detail-label">时间</div>
          <div className="detail-value detail-inline">
            <input
              type="time"
              className="input input-time"
              value={task.startTime ?? ''}
              aria-label="开始时间"
              onChange={(event) => set('startTime', event.target.value || null)}
            />
            <div className="estimate-field">
              <input
                type="number"
                className="input input-number"
                min={0}
                max={1440}
                step={5}
                placeholder="时长"
                value={task.estimateMinutes ?? ''}
                aria-label="预计时长（分钟）"
                onChange={(event) => {
                  const raw = event.target.value;
                  set('estimateMinutes', raw === '' ? null : Math.max(0, Math.min(1440, Number(raw) || 0)));
                }}
              />
              <span className="unit">分钟</span>
            </div>
            <div className="estimate-presets">
              {ESTIMATE_PRESETS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  className={cn('chip-btn', task.estimateMinutes === minutes && 'active')}
                  onClick={() => set('estimateMinutes', task.estimateMinutes === minutes ? null : minutes)}
                >
                  {minutes}
                </button>
              ))}
            </div>
          </div>

          <div className="detail-label">重复</div>
          <div className="detail-value">
            <select
              className="input input-select"
              value={task.recurrence ?? ''}
              aria-label="重复规则"
              onChange={(event) => set('recurrence', (event.target.value || null) as Recurrence | null)}
            >
              <option value="">不重复</option>
              {(Object.keys(RECURRENCE_LABEL) as Recurrence[]).map((key) => (
                <option key={key} value={key}>
                  {RECURRENCE_LABEL[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <section className="detail-section">
          <div className="detail-section-head">
            <h3>备注</h3>
            {saveState !== 'idle' && <span className="save-state">{saveState === 'saving' ? '保存中…' : '已保存'}</span>}
          </div>
          <textarea
            className="detail-notes"
            value={notes}
            placeholder="写下背景、步骤或参考链接…"
            aria-label="任务备注"
            onChange={(event) => onNotesChange(event.target.value)}
            onBlur={flushNotes}
          />
        </section>

        <section className="detail-section">
          <div className="detail-section-head">
            <h3>
              子任务
              {stats.total > 0 && (
                <span className={cn('subtask-count', stats.done === stats.total && 'all-done')}>
                  {stats.done}/{stats.total}
                </span>
              )}
            </h3>
          </div>
          <div className="detail-subtasks">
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
                ref={subInputRef}
                value={subTitle}
                onChange={(event) => setSubTitle(event.target.value)}
                placeholder="添加子任务，回车保存"
                aria-label="添加子任务"
              />
            </form>
          </div>
        </section>
      </div>

      <footer className="detail-foot">
        <div className="detail-info">
          <span title={formatDateTime(task.createdAt)}>创建于 {formatRelativeTime(task.createdAt)}</span>
          {task.completedAt && <span>完成于 {formatRelativeTime(task.completedAt)}</span>}
          {focusMinutes > 0 && <span>已专注 {formatDuration(focusMinutes)}</span>}
        </div>
        <div className="detail-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              startFocus(task.id);
              closeTask();
            }}
          >
            <Timer size={14} />
            专注
          </button>
          <button
            ref={menuAnchor}
            type="button"
            className="icon-btn"
            aria-label="更多操作"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Ellipsis size={16} />
          </button>
        </div>
      </footer>
      <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuAnchor} align="end" autoFocus>
        <TaskMenu
          task={task}
          onClose={() => setMenuOpen(false)}
          onBeforeDelete={() => {
            discarding.current = true; // 任务即将删除，不再回写未保存的备注
          }}
        />
      </Popover>
    </div>
  );
}

export function TaskDetail() {
  const { route } = useRouter();
  const { closeTask } = useApp();
  const { taskById } = useStore();
  const taskId = route.params.get('task');
  const task = taskId ? taskById.get(taskId) : undefined;
  const visible = !!task && !task.deletedAt;
  return (
    <Drawer open={visible} onClose={closeTask} className="task-detail">
      {task && <TaskDetailContent key={task.id} task={task} />}
    </Drawer>
  );
}
