// 前后端共享的数据类型（与 server/repo.js 输出的 JSON 一一对应）

export type TaskStatus = 'todo' | 'doing' | 'done';
export type Recurrence = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
export type Priority = 0 | 1 | 2 | 3;

export interface Task {
  id: string;
  title: string;
  notes: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  scheduledDate: string | null;
  startTime: string | null;
  estimateMinutes: number | null;
  projectId: string | null;
  parentId: string | null;
  recurrence: Recurrence | null;
  sortOrder: number;
  completedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tagIds: string[];
}

export interface Project {
  id: string;
  name: string;
  color: string;
  archived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  projectId: string | null;
  tagIds: string[];
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Habit {
  id: string;
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
  archived: boolean;
  createdAt: string;
}

export interface HabitLog {
  habitId: string;
  date: string;
}

export interface DailyLog {
  date: string;
  content: string;
  mood: number | null;
  energy: number | null;
  updatedAt: string;
}

export interface FocusItem {
  date: string;
  slot: number;
  taskId: string;
}

export interface FocusSession {
  id: string;
  taskId: string | null;
  startedAt: string;
  endedAt: string;
  minutes: number;
  kind: 'work' | 'shortBreak' | 'longBreak';
  completed: boolean;
}

export interface Settings {
  theme: 'light' | 'dark' | 'system';
  weekStartsOn: 0 | 1;
  startView: 'today' | 'tasks' | 'calendar' | 'notes';
  pomodoroWork: number;
  pomodoroShortBreak: number;
  pomodoroLongBreak: number;
  longBreakInterval: number;
  autoStartBreak: boolean;
  soundEnabled: boolean;
  showCompletedInToday: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  weekStartsOn: 1,
  startView: 'today',
  pomodoroWork: 25,
  pomodoroShortBreak: 5,
  pomodoroLongBreak: 15,
  longBreakInterval: 4,
  autoStartBreak: false,
  soundEnabled: true,
  showCompletedInToday: true,
};

export interface Bootstrap {
  projects: Project[];
  tags: Tag[];
  tasks: Task[];
  notes: Note[];
  habits: Habit[];
  habitLogs: HabitLog[];
  dailyLogs: DailyLog[];
  focusItems: FocusItem[];
  focusSessions: FocusSession[];
  settings: Partial<Settings>;
  serverTime: string;
}

export type ViewName = 'today' | 'tasks' | 'calendar' | 'notes' | 'review' | 'trash' | 'settings';

export const PRIORITY_LABEL: Record<Priority, string> = { 0: '无', 1: '低', 2: '中', 3: '高' };
export const STATUS_LABEL: Record<TaskStatus, string> = { todo: '待办', doing: '进行中', done: '已完成' };
export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  daily: '每天',
  weekdays: '每个工作日',
  weekly: '每周',
  monthly: '每月',
  yearly: '每年',
};

export const PROJECT_COLORS = [
  '#6366f1',
  '#3b82f6',
  '#0ea5e9',
  '#14b8a6',
  '#22c55e',
  '#84cc16',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#ec4899',
  '#a855f7',
  '#64748b',
];

export const TAG_COLORS = [
  '#64748b',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
];

export const HABIT_ICONS = ['☀️', '🏃', '📖', '💧', '🧘', '💤', '🥗', '✍️', '🎸', '🧹', '📵', '💊'];
