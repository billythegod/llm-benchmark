// 前端与本地服务通信的唯一入口。所有写操作都走 JSON，失败时抛出带中文信息的 Error。
import type {
  Bootstrap,
  DailyLog,
  FocusItem,
  FocusSession,
  Habit,
  HabitLog,
  Note,
  Project,
  Settings,
  Tag,
  Task,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const headers = new Headers(init.headers);
  if (method !== 'GET') headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(path, { ...init, method, headers });
  } catch {
    throw new ApiError(0, '无法连接本地服务，请确认服务仍在运行');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `请求失败（${res.status}）`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: 'DELETE', body: '{}' });

export type TaskInput = Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'completedAt' | 'deletedAt'>> & {
  title: string;
};

export const api = {
  bootstrap: () => request<Bootstrap>('/api/bootstrap'),

  createTask: (input: TaskInput) => post<Task>('/api/tasks', input),
  updateTask: (id: string, patchBody: Partial<Task>) => patch<Task>(`/api/tasks/${id}`, patchBody),
  deleteTask: (id: string, permanent = false) => del<{ ok: true }>(`/api/tasks/${id}${permanent ? '?permanent=1' : ''}`),
  restoreTask: (id: string) => post<Task>(`/api/tasks/${id}/restore`),
  duplicateTask: (id: string) => post<Task>(`/api/tasks/${id}/duplicate`),
  reorderTasks: (items: { id: string; sortOrder: number; status?: Task['status'] }[]) =>
    post<{ ok: true }>('/api/tasks/reorder', { items }),
  bulkUpdateTasks: (ids: string[], patchBody: Partial<Task>) => post<Task[]>('/api/tasks/bulk', { ids, patch: patchBody }),
  deleteTasks: (ids: string[]) => post<{ ok: true }>('/api/tasks/bulk-delete', { ids }),
  restoreTasks: (ids: string[]) => post<{ ok: true }>('/api/tasks/bulk-restore', { ids }),

  createProject: (input: Partial<Project> & { name: string }) => post<Project>('/api/projects', input),
  updateProject: (id: string, patchBody: Partial<Project>) => patch<Project>(`/api/projects/${id}`, patchBody),
  deleteProject: (id: string) => del<{ ok: true }>(`/api/projects/${id}`),

  createTag: (input: { name: string; color?: string }) => post<Tag>('/api/tags', input),
  updateTag: (id: string, patchBody: Partial<Tag>) => patch<Tag>(`/api/tags/${id}`, patchBody),
  deleteTag: (id: string) => del<{ ok: true }>(`/api/tags/${id}`),

  createNote: (input: Partial<Note>) => post<Note>('/api/notes', input),
  updateNote: (id: string, patchBody: Partial<Note>) => patch<Note>(`/api/notes/${id}`, patchBody),
  deleteNote: (id: string, permanent = false) => del<{ ok: true }>(`/api/notes/${id}${permanent ? '?permanent=1' : ''}`),
  restoreNote: (id: string) => post<Note>(`/api/notes/${id}/restore`),

  createHabit: (input: Partial<Habit> & { name: string }) => post<Habit>('/api/habits', input),
  updateHabit: (id: string, patchBody: Partial<Habit>) => patch<Habit>(`/api/habits/${id}`, patchBody),
  deleteHabit: (id: string) => del<{ ok: true }>(`/api/habits/${id}`),
  toggleHabit: (id: string, date: string) => post<HabitLog & { done: boolean }>(`/api/habits/${id}/toggle`, { date }),

  putDailyLog: (date: string, patchBody: Partial<DailyLog>) => put<DailyLog>(`/api/daily/${date}`, patchBody),
  putFocusItems: (date: string, slots: (string | null)[]) => put<FocusItem[]>(`/api/focus/${date}`, { slots }),
  createFocusSession: (input: Omit<FocusSession, 'id'>) => post<FocusSession>('/api/focus-sessions', input),
  deleteFocusSession: (id: string) => del<{ ok: true }>(`/api/focus-sessions/${id}`),

  putSettings: (patchBody: Partial<Settings>) => put<Partial<Settings>>('/api/settings', patchBody),

  emptyTrash: () => post<{ tasks: number; notes: number }>('/api/trash/empty'),
  exportBackup: () => request<{ version: number; exportedAt: string; data: Bootstrap }>('/api/backup/export'),
  importBackup: (payload: unknown) => post<Record<string, number>>('/api/backup/import', payload),
};
