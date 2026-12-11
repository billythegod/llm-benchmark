// 全局数据仓库：启动时一次性拉取全部数据，之后的修改都即时反映到界面并同步到本地服务。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';
import type { TaskInput } from './api';
import { DEFAULT_SETTINGS } from '../types';
import type {
  Bootstrap,
  DailyLog,
  FocusSession,
  Habit,
  Note,
  Project,
  Recurrence,
  Settings,
  Tag,
  Task,
} from '../types';
import { bySortOrder, downloadJson, upsert } from './utils';
import { formatMonthDay, nextOccurrence, todayStr } from './date';
import { useToast } from './ui';

interface StoreValue {
  data: Bootstrap | null;
  ready: boolean;
  error: string | null;
  today: string;
  settings: Settings;
  taskById: Map<string, Task>;
  projectById: Map<string, Project>;
  tagById: Map<string, Tag>;
  childrenOf: (taskId: string) => Task[];
  subtaskStats: (taskId: string) => { done: number; total: number };
  reload: () => Promise<void>;

  createTask: (input: TaskInput) => Promise<Task | undefined>;
  updateTask: (id: string, patch: Partial<Task>) => Promise<Task | undefined>;
  toggleTaskDone: (id: string) => Promise<void>;
  deleteTask: (id: string, permanent?: boolean) => Promise<void>;
  restoreTask: (id: string) => Promise<void>;
  duplicateTask: (id: string) => Promise<Task | undefined>;
  reorderTasks: (items: { id: string; sortOrder: number; status?: Task['status'] }[]) => Promise<void>;
  bulkUpdateTasks: (ids: string[], patch: Partial<Task>) => Promise<void>;
  deleteTasks: (ids: string[]) => Promise<void>;
  restoreTasks: (ids: string[]) => Promise<void>;

  createProject: (input: Partial<Project> & { name: string }) => Promise<Project | undefined>;
  updateProject: (id: string, patch: Partial<Project>) => Promise<Project | undefined>;
  deleteProject: (id: string) => Promise<void>;

  createTag: (name: string, color?: string) => Promise<Tag | undefined>;
  updateTag: (id: string, patch: Partial<Tag>) => Promise<Tag | undefined>;
  deleteTag: (id: string) => Promise<void>;

  createNote: (input?: Partial<Note>) => Promise<Note | undefined>;
  updateNote: (id: string, patch: Partial<Note>) => Promise<Note | undefined>;
  deleteNote: (id: string, permanent?: boolean) => Promise<void>;
  restoreNote: (id: string) => Promise<void>;

  createHabit: (input: Partial<Habit> & { name: string }) => Promise<Habit | undefined>;
  updateHabit: (id: string, patch: Partial<Habit>) => Promise<Habit | undefined>;
  deleteHabit: (id: string) => Promise<void>;
  toggleHabit: (habitId: string, date: string) => Promise<void>;

  saveDailyLog: (date: string, patch: Partial<DailyLog>) => Promise<void>;
  setFocusSlots: (date: string, slots: (string | null)[]) => Promise<void>;
  logFocusSession: (input: Omit<FocusSession, 'id'>) => Promise<void>;
  deleteFocusSession: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;

  emptyTrash: () => Promise<void>;
  exportBackup: () => Promise<void>;
  importBackup: (payload: unknown) => Promise<boolean>;
}

const StoreContext = createContext<StoreValue | null>(null);

const EMPTY_BOOTSTRAP: Bootstrap = {
  projects: [],
  tags: [],
  tasks: [],
  notes: [],
  habits: [],
  habitLogs: [],
  dailyLogs: [],
  focusItems: [],
  focusSessions: [],
  settings: {},
  serverTime: '',
};

function descendantIds(tasks: Task[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const task of tasks) {
      if (task.parentId && ids.has(task.parentId) && !ids.has(task.id)) {
        ids.add(task.id);
        added = true;
      }
    }
  }
  return ids;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [data, setData] = useState<Bootstrap | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState(todayStr);
  const dataRef = useRef<Bootstrap | null>(null);
  dataRef.current = data;

  // 跨零点时自动更新「今天」
  useEffect(() => {
    const timer = setInterval(() => {
      const current = todayStr();
      setToday((prev) => (prev === current ? prev : current));
    }, 20_000);
    return () => clearInterval(timer);
  }, []);

  const reload = useCallback(async () => {
    try {
      const next = await api.bootstrap();
      setData(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 标签页重新可见时静默刷新，多个标签页之间不会长期显示过期数据
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && dataRef.current) void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [reload]);

  const fail = useCallback(
    (err: unknown, fallback = '操作失败') => {
      toast(err instanceof Error && err.message ? err.message : fallback, { type: 'error' });
    },
    [toast],
  );

  const patchData = useCallback((updater: (prev: Bootstrap) => Bootstrap) => {
    setData((prev) => (prev ? updater(prev) : prev));
  }, []);

  // ---------- 任务 ----------

  const createTask = useCallback(
    async (input: TaskInput): Promise<Task | undefined> => {
      try {
        const created = await api.createTask(input);
        patchData((d) => ({ ...d, tasks: upsert(d.tasks, created) }));
        return created;
      } catch (err) {
        fail(err, '创建任务失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const updateTask = useCallback(
    async (id: string, patch: Partial<Task>): Promise<Task | undefined> => {
      const snapshot = dataRef.current;
      const current = snapshot?.tasks.find((t) => t.id === id);
      if (!snapshot || !current) return undefined;
      const ts = new Date().toISOString();
      const optimistic: Task = { ...current, ...patch, updatedAt: ts };
      if (patch.status) {
        optimistic.completedAt =
          patch.status === 'done' ? (current.status === 'done' ? current.completedAt : ts) : null;
      }
      patchData((d) => ({ ...d, tasks: upsert(d.tasks, optimistic) }));
      try {
        const saved = await api.updateTask(id, patch);
        patchData((d) => ({ ...d, tasks: upsert(d.tasks, saved) }));
        return saved;
      } catch (err) {
        setData(snapshot);
        fail(err, '更新任务失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const toggleTaskDone = useCallback(
    async (id: string) => {
      const task = dataRef.current?.tasks.find((t) => t.id === id);
      if (!task) return;
      const nextStatus = task.status === 'done' ? 'todo' : 'done';
      const saved = await updateTask(id, { status: nextStatus });
      if (saved && nextStatus === 'done' && task.recurrence && !task.parentId) {
        const base = task.dueDate ?? task.scheduledDate ?? todayStr();
        const next = nextOccurrence(base, task.recurrence);
        const created = await createTask({
          title: task.title,
          notes: task.notes,
          priority: task.priority,
          projectId: task.projectId,
          tagIds: task.tagIds,
          recurrence: task.recurrence,
          startTime: task.startTime,
          estimateMinutes: task.estimateMinutes,
          // 重复任务必须有日期才能再次到期，所以下一次总是带上日期
          dueDate: next,
          scheduledDate: next,
        });
        if (created) {
          toast(`已完成，下一次安排在 ${formatMonthDay(next)}`, { type: 'success' });
        }
      }
    },
    [createTask, toast, updateTask],
  );

  const restoreTask = useCallback(
    async (id: string) => {
      // 恢复子任务时，如果父任务还在回收站，连同父任务一起恢复
      const current = dataRef.current?.tasks.find((t) => t.id === id);
      const targetId = current?.parentId && dataRef.current?.tasks.find((t) => t.id === current.parentId)?.deletedAt ? current.parentId : id;
      try {
        const restored = await api.restoreTask(targetId);
        patchData((d) => ({
          ...d,
          tasks: d.tasks.map((t) =>
            t.id === targetId ? restored : t.parentId === targetId ? { ...t, deletedAt: null } : t,
          ),
        }));
      } catch (err) {
        fail(err, '恢复失败');
      }
    },
    [fail, patchData],
  );

  const deleteTask = useCallback(
    async (id: string, permanent = false) => {
      const snapshot = dataRef.current;
      if (!snapshot) return;
      const ids = descendantIds(snapshot.tasks, id);
      const ts = new Date().toISOString();
      if (permanent) {
        patchData((d) => ({ ...d, tasks: d.tasks.filter((t) => !ids.has(t.id)) }));
      } else {
        patchData((d) => ({
          ...d,
          tasks: d.tasks.map((t) => (ids.has(t.id) && !t.deletedAt ? { ...t, deletedAt: ts, updatedAt: ts } : t)),
          focusItems: d.focusItems.filter((f) => !ids.has(f.taskId)),
        }));
      }
      try {
        await api.deleteTask(id, permanent);
        if (!permanent) {
          toast('已移到回收站', {
            action: {
              label: '撤销',
              onClick: () => {
                void restoreTask(id);
              },
            },
          });
        }
      } catch (err) {
        setData(snapshot);
        fail(err, '删除失败');
      }
    },
    [fail, patchData, restoreTask, toast],
  );

  const duplicateTask = useCallback(
    async (id: string): Promise<Task | undefined> => {
      try {
        const copy = await api.duplicateTask(id);
        await reload();
        return copy;
      } catch (err) {
        fail(err, '复制失败');
        return undefined;
      }
    },
    [fail, reload],
  );

  const reorderTasks = useCallback(
    async (items: { id: string; sortOrder: number; status?: Task['status'] }[]) => {
      if (items.length === 0) return;
      const snapshot = dataRef.current;
      if (!snapshot) return;
      const byId = new Map(items.map((i) => [i.id, i]));
      const ts = new Date().toISOString();
      // 被拖到「已完成」的重复任务，稍后需要创建下一次
      const recurringDone = items
        .filter((i) => i.status === 'done')
        .map((i) => snapshot.tasks.find((t) => t.id === i.id))
        .filter((t): t is Task => !!t && t.status !== 'done' && !!t.recurrence && !t.parentId);
      patchData((d) => ({
        ...d,
        tasks: d.tasks.map((t) => {
          const change = byId.get(t.id);
          if (!change) return t;
          const next = { ...t, sortOrder: change.sortOrder, updatedAt: ts };
          if (change.status && change.status !== t.status) {
            next.status = change.status;
            next.completedAt = change.status === 'done' ? ts : null;
          }
          return next;
        }),
      }));
      try {
        await api.reorderTasks(items);
        for (const task of recurringDone) {
          const next = nextOccurrence(task.dueDate ?? task.scheduledDate ?? todayStr(), task.recurrence as Recurrence);
          const created = await createTask({
            title: task.title,
            notes: task.notes,
            priority: task.priority,
            projectId: task.projectId,
            tagIds: task.tagIds,
            recurrence: task.recurrence,
            startTime: task.startTime,
            estimateMinutes: task.estimateMinutes,
            dueDate: next,
            scheduledDate: next,
          });
          if (created) toast(`「${task.title}」已完成，下一次安排在 ${formatMonthDay(next)}`, { type: 'success' });
        }
      } catch (err) {
        setData(snapshot);
        fail(err, '排序保存失败');
      }
    },
    [createTask, fail, patchData, toast],
  );

  const bulkUpdateTasks = useCallback(
    async (ids: string[], patch: Partial<Task>) => {
      if (ids.length === 0) return;
      try {
        const updated = await api.bulkUpdateTasks(ids, patch);
        patchData((d) => {
          const map = new Map(updated.map((t) => [t.id, t]));
          return { ...d, tasks: d.tasks.map((t) => map.get(t.id) ?? t) };
        });
      } catch (err) {
        fail(err, '批量更新失败');
      }
    },
    [fail, patchData],
  );

  const restoreTasks = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      try {
        await api.restoreTasks(ids);
        const idSet = new Set(ids);
        patchData((d) => ({
          ...d,
          tasks: d.tasks.map((t) => (idSet.has(t.id) || (t.parentId && idSet.has(t.parentId)) ? { ...t, deletedAt: null } : t)),
        }));
      } catch (err) {
        fail(err, '恢复失败');
      }
    },
    [fail, patchData],
  );

  const deleteTasks = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const snapshot = dataRef.current;
      if (!snapshot) return;
      const allIds = new Set<string>();
      for (const id of ids) for (const descendant of descendantIds(snapshot.tasks, id)) allIds.add(descendant);
      const ts = new Date().toISOString();
      patchData((d) => ({
        ...d,
        tasks: d.tasks.map((t) => (allIds.has(t.id) && !t.deletedAt ? { ...t, deletedAt: ts, updatedAt: ts } : t)),
        focusItems: d.focusItems.filter((f) => !allIds.has(f.taskId)),
      }));
      try {
        await api.deleteTasks(ids);
        toast(`已把 ${ids.length} 个任务移到回收站`, {
          action: {
            label: '撤销',
            onClick: () => {
              void restoreTasks(ids);
            },
          },
        });
      } catch (err) {
        setData(snapshot);
        fail(err, '删除失败');
      }
    },
    [fail, patchData, restoreTasks, toast],
  );

  // ---------- 项目 ----------

  const createProject = useCallback(
    async (input: Partial<Project> & { name: string }) => {
      try {
        const created = await api.createProject(input);
        patchData((d) => ({ ...d, projects: upsert(d.projects, created) }));
        return created;
      } catch (err) {
        fail(err, '创建项目失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const updateProject = useCallback(
    async (id: string, patch: Partial<Project>) => {
      try {
        const saved = await api.updateProject(id, patch);
        patchData((d) => ({ ...d, projects: upsert(d.projects, saved) }));
        return saved;
      } catch (err) {
        fail(err, '更新项目失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const deleteProject = useCallback(
    async (id: string) => {
      try {
        await api.deleteProject(id);
        patchData((d) => ({
          ...d,
          projects: d.projects.filter((p) => p.id !== id),
          tasks: d.tasks.map((t) => (t.projectId === id ? { ...t, projectId: null } : t)),
          notes: d.notes.map((n) => (n.projectId === id ? { ...n, projectId: null } : n)),
        }));
        toast('项目已删除，原有任务和笔记已保留');
      } catch (err) {
        fail(err, '删除项目失败');
      }
    },
    [fail, patchData, toast],
  );

  // ---------- 标签 ----------

  const createTag = useCallback(
    async (name: string, color?: string) => {
      try {
        const created = await api.createTag({ name, color });
        patchData((d) => ({ ...d, tags: upsert(d.tags, created) }));
        return created;
      } catch (err) {
        fail(err, '创建标签失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const updateTag = useCallback(
    async (id: string, patch: Partial<Tag>) => {
      try {
        const saved = await api.updateTag(id, patch);
        patchData((d) => ({ ...d, tags: upsert(d.tags, saved) }));
        return saved;
      } catch (err) {
        fail(err, '更新标签失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const deleteTag = useCallback(
    async (id: string) => {
      try {
        await api.deleteTag(id);
        patchData((d) => ({
          ...d,
          tags: d.tags.filter((t) => t.id !== id),
          tasks: d.tasks.map((t) => (t.tagIds.includes(id) ? { ...t, tagIds: t.tagIds.filter((x) => x !== id) } : t)),
          notes: d.notes.map((n) => (n.tagIds.includes(id) ? { ...n, tagIds: n.tagIds.filter((x) => x !== id) } : n)),
        }));
      } catch (err) {
        fail(err, '删除标签失败');
      }
    },
    [fail, patchData],
  );

  // ---------- 笔记 ----------

  const createNote = useCallback(
    async (input: Partial<Note> = {}) => {
      try {
        const created = await api.createNote(input);
        patchData((d) => ({ ...d, notes: upsert(d.notes, created) }));
        return created;
      } catch (err) {
        fail(err, '创建笔记失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const updateNote = useCallback(
    async (id: string, patch: Partial<Note>) => {
      try {
        const saved = await api.updateNote(id, patch);
        patchData((d) => ({ ...d, notes: upsert(d.notes, saved) }));
        return saved;
      } catch (err) {
        fail(err, '保存笔记失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const restoreNote = useCallback(
    async (id: string) => {
      try {
        const restored = await api.restoreNote(id);
        patchData((d) => ({ ...d, notes: upsert(d.notes, restored) }));
      } catch (err) {
        fail(err, '恢复失败');
      }
    },
    [fail, patchData],
  );

  const deleteNote = useCallback(
    async (id: string, permanent = false) => {
      const snapshot = dataRef.current;
      if (!snapshot) return;
      const ts = new Date().toISOString();
      if (permanent) patchData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== id) }));
      else patchData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? { ...n, deletedAt: ts } : n)) }));
      try {
        await api.deleteNote(id, permanent);
        if (!permanent) {
          toast('已移到回收站', {
            action: {
              label: '撤销',
              onClick: () => {
                void restoreNote(id);
              },
            },
          });
        }
      } catch (err) {
        setData(snapshot);
        fail(err, '删除失败');
      }
    },
    [fail, patchData, restoreNote, toast],
  );

  // ---------- 习惯 ----------

  const createHabit = useCallback(
    async (input: Partial<Habit> & { name: string }) => {
      try {
        const created = await api.createHabit(input);
        patchData((d) => ({ ...d, habits: upsert(d.habits, created) }));
        return created;
      } catch (err) {
        fail(err, '创建习惯失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const updateHabit = useCallback(
    async (id: string, patch: Partial<Habit>) => {
      try {
        const saved = await api.updateHabit(id, patch);
        patchData((d) => ({ ...d, habits: upsert(d.habits, saved) }));
        return saved;
      } catch (err) {
        fail(err, '更新习惯失败');
        return undefined;
      }
    },
    [fail, patchData],
  );

  const deleteHabit = useCallback(
    async (id: string) => {
      try {
        await api.deleteHabit(id);
        patchData((d) => ({
          ...d,
          habits: d.habits.filter((h) => h.id !== id),
          habitLogs: d.habitLogs.filter((l) => l.habitId !== id),
        }));
      } catch (err) {
        fail(err, '删除习惯失败');
      }
    },
    [fail, patchData],
  );

  const toggleHabit = useCallback(
    async (habitId: string, date: string) => {
      const snapshot = dataRef.current;
      if (!snapshot) return;
      const exists = snapshot.habitLogs.some((l) => l.habitId === habitId && l.date === date);
      patchData((d) => ({
        ...d,
        habitLogs: exists
          ? d.habitLogs.filter((l) => !(l.habitId === habitId && l.date === date))
          : [...d.habitLogs, { habitId, date }],
      }));
      try {
        await api.toggleHabit(habitId, date);
      } catch (err) {
        setData(snapshot);
        fail(err, '打卡失败');
      }
    },
    [fail, patchData],
  );

  // ---------- 每日记录、焦点、专注、设置 ----------

  const saveDailyLog = useCallback(
    async (date: string, patch: Partial<DailyLog>) => {
      try {
        const saved = await api.putDailyLog(date, patch);
        patchData((d) => ({
          ...d,
          dailyLogs: d.dailyLogs.some((l) => l.date === saved.date)
            ? d.dailyLogs.map((l) => (l.date === saved.date ? saved : l))
            : [...d.dailyLogs, saved],
        }));
      } catch (err) {
        fail(err, '保存记录失败');
      }
    },
    [fail, patchData],
  );

  const setFocusSlots = useCallback(
    async (date: string, slots: (string | null)[]) => {
      const snapshot = dataRef.current;
      if (!snapshot) return;
      const next = slots.map((taskId, slot) => (taskId ? { date, slot, taskId } : null)).filter(Boolean) as {
        date: string;
        slot: number;
        taskId: string;
      }[];
      patchData((d) => ({ ...d, focusItems: [...d.focusItems.filter((f) => f.date !== date), ...next] }));
      try {
        await api.putFocusItems(date, slots);
      } catch (err) {
        setData(snapshot);
        fail(err, '保存焦点失败');
      }
    },
    [fail, patchData],
  );

  const logFocusSession = useCallback(
    async (input: Omit<FocusSession, 'id'>) => {
      try {
        const created = await api.createFocusSession(input);
        patchData((d) => ({ ...d, focusSessions: [...d.focusSessions, created] }));
      } catch (err) {
        fail(err, '记录专注时长失败');
      }
    },
    [fail, patchData],
  );

  const deleteFocusSession = useCallback(
    async (id: string) => {
      try {
        await api.deleteFocusSession(id);
        patchData((d) => ({ ...d, focusSessions: d.focusSessions.filter((s) => s.id !== id) }));
      } catch (err) {
        fail(err, '删除失败');
      }
    },
    [fail, patchData],
  );

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      patchData((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
      try {
        const saved = await api.putSettings(patch);
        patchData((d) => ({ ...d, settings: saved }));
      } catch (err) {
        fail(err, '保存设置失败');
        void reload();
      }
    },
    [fail, patchData, reload],
  );

  // ---------- 回收站与备份 ----------

  const emptyTrash = useCallback(async () => {
    try {
      await api.emptyTrash();
      patchData((d) => ({
        ...d,
        tasks: d.tasks.filter((t) => !t.deletedAt),
        notes: d.notes.filter((n) => !n.deletedAt),
      }));
      toast('回收站已清空', { type: 'success' });
    } catch (err) {
      fail(err, '清空回收站失败');
    }
  }, [fail, patchData, toast]);

  const exportBackup = useCallback(async () => {
    try {
      const payload = await api.exportBackup();
      downloadJson(`workbench-backup-${todayStr()}.json`, payload);
      toast('备份已导出', { type: 'success' });
    } catch (err) {
      fail(err, '导出失败');
    }
  }, [fail, toast]);

  const importBackup = useCallback(
    async (payload: unknown): Promise<boolean> => {
      try {
        await api.importBackup(payload);
        await reload();
        toast('备份已导入', { type: 'success' });
        return true;
      } catch (err) {
        fail(err, '导入失败');
        return false;
      }
    },
    [fail, reload, toast],
  );

  // ---------- 派生数据 ----------

  const safe = data ?? EMPTY_BOOTSTRAP;

  const taskById = useMemo(() => new Map(safe.tasks.map((t) => [t.id, t])), [safe.tasks]);
  const projectById = useMemo(() => new Map(safe.projects.map((p) => [p.id, p])), [safe.projects]);
  const tagById = useMemo(() => new Map(safe.tags.map((t) => [t.id, t])), [safe.tags]);
  const childrenMap = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of safe.tasks) {
      if (!task.parentId || task.deletedAt) continue;
      const list = map.get(task.parentId);
      if (list) list.push(task);
      else map.set(task.parentId, [task]);
    }
    for (const list of map.values()) list.sort(bySortOrder);
    return map;
  }, [safe.tasks]);

  const childrenOf = useCallback((taskId: string) => childrenMap.get(taskId) ?? [], [childrenMap]);
  const subtaskStats = useCallback(
    (taskId: string) => {
      const children = childrenMap.get(taskId) ?? [];
      return { done: children.filter((c) => c.status === 'done').length, total: children.length };
    },
    [childrenMap],
  );

  const settings = useMemo<Settings>(() => ({ ...DEFAULT_SETTINGS, ...safe.settings }), [safe.settings]);

  const value = useMemo<StoreValue>(
    () => ({
      data,
      ready,
      error,
      today,
      settings,
      taskById,
      projectById,
      tagById,
      childrenOf,
      subtaskStats,
      reload,
      createTask,
      updateTask,
      toggleTaskDone,
      deleteTask,
      restoreTask,
      duplicateTask,
      reorderTasks,
      bulkUpdateTasks,
      deleteTasks,
      restoreTasks,
      createProject,
      updateProject,
      deleteProject,
      createTag,
      updateTag,
      deleteTag,
      createNote,
      updateNote,
      deleteNote,
      restoreNote,
      createHabit,
      updateHabit,
      deleteHabit,
      toggleHabit,
      saveDailyLog,
      setFocusSlots,
      logFocusSession,
      deleteFocusSession,
      updateSettings,
      emptyTrash,
      exportBackup,
      importBackup,
    }),
    [
      data,
      ready,
      error,
      today,
      settings,
      taskById,
      projectById,
      tagById,
      childrenOf,
      subtaskStats,
      reload,
      createTask,
      updateTask,
      toggleTaskDone,
      deleteTask,
      restoreTask,
      duplicateTask,
      reorderTasks,
      bulkUpdateTasks,
      deleteTasks,
      restoreTasks,
      createProject,
      updateProject,
      deleteProject,
      createTag,
      updateTag,
      deleteTag,
      createNote,
      updateNote,
      deleteNote,
      restoreNote,
      createHabit,
      updateHabit,
      deleteHabit,
      toggleHabit,
      saveDailyLog,
      setFocusSlots,
      logFocusSession,
      deleteFocusSession,
      updateSettings,
      emptyTrash,
      exportBackup,
      importBackup,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore 必须在 StoreProvider 内使用');
  return ctx;
}

/** 便捷读取：保证 data 非空（仅在 ready 之后渲染的组件里使用） */
export function useData(): Bootstrap {
  const { data } = useStore();
  if (!data) throw new Error('数据尚未加载');
  return data;
}
