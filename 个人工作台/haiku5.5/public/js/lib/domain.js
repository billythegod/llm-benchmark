// Rules that do not depend on the DOM: ordering, grouping, and carry-over selection.

export const STATUS_LABEL = { todo: '待开始', doing: '进行中', done: '已完成' };
export const STATUS_ORDER = ['todo', 'doing', 'done'];
export const PRIORITY_LABEL = { high: '高', medium: '中', low: '低', none: '无' };
export const PRIORITY_OPTIONS = ['high', 'medium', 'low', 'none'];

const PRIORITY_RANK = { high: 0, medium: 1, low: 2, none: 3 };

function compareDue(a, b) {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b);
}

/** List order: priority, then due date (earliest first, no date last), then manual position. */
export function compareTasks(a, b) {
  return (
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    compareDue(a.dueDate, b.dueDate) ||
    a.position - b.position ||
    a.createdAt.localeCompare(b.createdAt)
  );
}

export function taskProgress(task) {
  const total = task.items.length;
  const done = task.items.filter((item) => item.done).length;
  return { done, total };
}

export function isTaskOverdue(task, today) {
  return task.status !== 'done' && Boolean(task.dueDate) && task.dueDate < today;
}

/** Open tasks that need attention today: overdue, due today, or in progress. Most urgent first. */
export function attentionTasks(tasks, today) {
  const rank = (task) => {
    if (isTaskOverdue(task, today)) return 0;
    if (task.dueDate === today) return 1;
    return 2;
  };
  return tasks
    .filter((task) => task.status !== 'done' && (task.status === 'doing' || (task.dueDate && task.dueDate <= today)))
    .sort((a, b) => rank(a) - rank(b) || compareDue(a.dueDate, b.dueDate) || compareTasks(a, b));
}

/** To-dos of one day: open items in manual order, then completed items. */
export function todosForDay(todos, day) {
  return todos
    .filter((todo) => todo.date === day)
    .sort((a, b) => Number(a.done) - Number(b.done) || a.position - b.position || a.createdAt.localeCompare(b.createdAt));
}

/** Open to-dos from earlier days, oldest first. These are candidates for moving to today. */
export function carryOverTodos(todos, today) {
  return todos
    .filter((todo) => !todo.done && todo.date < today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.position - b.position);
}

/** Notes with pinned ones first, then the most recently edited. */
export function sortNotes(notes) {
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

/** Project names with open-task and note counts, most used first. */
export function projectSummary(tasks, notes) {
  const map = new Map();
  const bump = (name, key) => {
    if (!name) return;
    const entry = map.get(name) ?? { name, openTasks: 0, notes: 0 };
    entry[key] += 1;
    map.set(name, entry);
  };
  for (const task of tasks) if (task.status !== 'done') bump(task.project, 'openTasks');
  for (const note of notes) bump(note.project, 'notes');
  return [...map.values()].sort((a, b) => b.openTasks + b.notes - (a.openTasks + a.notes) || a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

/** Tags used by tasks or notes, most used first. */
export function tagSummary(items) {
  const counts = new Map();
  for (const item of items) {
    for (const tag of item.tags ?? []) {
      const key = tag.toLowerCase();
      const entry = counts.get(key) ?? { name: tag, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));
}
