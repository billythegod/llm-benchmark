import crypto from 'node:crypto';
import { notFound } from './http.js';

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
const flag = (value) => (value ? 1 : 0);

function parseTags(raw) {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((tag) => typeof tag === 'string') : [];
  } catch {
    return [];
  }
}

const toItem = (row) => ({
  id: row.id,
  taskId: row.task_id,
  text: row.text,
  done: row.done === 1,
  position: row.position,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toTask = (row, items) => ({
  id: row.id,
  title: row.title,
  description: row.description,
  status: row.status,
  priority: row.priority,
  project: row.project,
  tags: parseTags(row.tags),
  dueDate: row.due_date ?? null,
  position: row.position,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  completedAt: row.completed_at ?? null,
  items,
});

const toTodo = (row) => ({
  id: row.id,
  text: row.text,
  date: row.day,
  done: row.done === 1,
  position: row.position,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  completedAt: row.completed_at ?? null,
});

const toNote = (row) => ({
  id: row.id,
  title: row.title,
  body: row.body,
  project: row.project,
  tags: parseTags(row.tags),
  pinned: row.pinned === 1,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** All database access goes through this repository. Every write runs in a transaction. */
export function createRepo(db) {
  const cache = new Map();
  const stmt = (sql) => {
    let prepared = cache.get(sql);
    if (!prepared) {
      prepared = db.prepare(sql);
      cache.set(sql, prepared);
    }
    return prepared;
  };

  let depth = 0;
  function tx(fn) {
    if (depth > 0) return fn();
    db.exec('BEGIN IMMEDIATE');
    depth += 1;
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    } finally {
      depth -= 1;
    }
  }

  // table and column names below are fixed in this file, never taken from user input.
  const nextPosition = (table, column, value) =>
    stmt(`SELECT COALESCE(MAX(position), -1) + 1 AS next FROM ${table} WHERE ${column} = ?`).get(value).next;

  function updateRow(table, id, cols) {
    const keys = Object.keys(cols);
    if (keys.length === 0) return;
    const sql = `UPDATE ${table} SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`;
    const values = keys.map((key) => {
      const value = cols[key];
      if (typeof value === 'boolean') return flag(value);
      return value === undefined ? null : value;
    });
    stmt(sql).run(...values, id);
  }

  // ---- tasks -------------------------------------------------------------

  const requireTaskRow = (id) => {
    const row = stmt('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!row) throw notFound('任务不存在，可能已被删除。');
    return row;
  };

  const itemsOfTask = (taskId) =>
    stmt('SELECT * FROM task_items WHERE task_id = ? ORDER BY position, created_at').all(taskId).map(toItem);

  const loadTask = (id) => toTask(requireTaskRow(id), itemsOfTask(id));

  const touchTask = (id, ts) => updateRow('tasks', id, { updated_at: ts });

  function listTasks() {
    const itemsByTask = new Map();
    for (const row of stmt('SELECT * FROM task_items ORDER BY position, created_at').all()) {
      const list = itemsByTask.get(row.task_id) ?? [];
      list.push(toItem(row));
      itemsByTask.set(row.task_id, list);
    }
    return stmt('SELECT * FROM tasks ORDER BY created_at').all()
      .map((row) => toTask(row, itemsByTask.get(row.id) ?? []));
  }

  function createTask(input) {
    const ts = nowIso();
    const id = newId();
    tx(() => {
      const position = nextPosition('tasks', 'status', input.status);
      stmt(`INSERT INTO tasks (id, title, description, status, priority, project, tags, due_date,
              position, created_at, updated_at, completed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          id,
          input.title,
          input.description,
          input.status,
          input.priority,
          input.project,
          JSON.stringify(input.tags),
          input.dueDate,
          position,
          ts,
          ts,
          input.status === 'done' ? ts : null,
        );
    });
    return loadTask(id);
  }

  function updateTask(id, patch) {
    tx(() => {
      const current = requireTaskRow(id);
      const ts = nowIso();
      const cols = {};
      if ('title' in patch) cols.title = patch.title;
      if ('description' in patch) cols.description = patch.description;
      if ('priority' in patch) cols.priority = patch.priority;
      if ('project' in patch) cols.project = patch.project;
      if ('tags' in patch) cols.tags = JSON.stringify(patch.tags);
      if ('dueDate' in patch) cols.due_date = patch.dueDate;
      if ('status' in patch && patch.status !== current.status) {
        // A task that changes column goes to the end of the new column.
        cols.status = patch.status;
        cols.position = nextPosition('tasks', 'status', patch.status);
        cols.completed_at = patch.status === 'done' ? ts : null;
      }
      if (Object.keys(cols).length > 0) updateRow('tasks', id, { ...cols, updated_at: ts });
    });
    return loadTask(id);
  }

  function deleteTask(id) {
    const result = stmt('DELETE FROM tasks WHERE id = ?').run(id);
    if (result.changes === 0) throw notFound('任务不存在，可能已被删除。');
  }

  function reorderTasks(status, ids) {
    tx(() => {
      const ts = nowIso();
      ids.forEach((id, index) => {
        const current = requireTaskRow(id);
        const cols = { position: index };
        if (current.status !== status) {
          cols.status = status;
          cols.completed_at = status === 'done' ? ts : null;
          cols.updated_at = ts;
        }
        updateRow('tasks', id, cols);
      });
    });
    return ids.map(loadTask);
  }

  // ---- checklist items of a task ----------------------------------------

  const requireItemRow = (id) => {
    const row = stmt('SELECT * FROM task_items WHERE id = ?').get(id);
    if (!row) throw notFound('检查项不存在，可能已被删除。');
    return row;
  };

  function addTaskItem(taskId, text) {
    tx(() => {
      requireTaskRow(taskId);
      const ts = nowIso();
      const position = stmt('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM task_items WHERE task_id = ?')
        .get(taskId).next;
      stmt(`INSERT INTO task_items (id, task_id, text, done, position, created_at, updated_at)
            VALUES (?, ?, ?, 0, ?, ?, ?)`).run(newId(), taskId, text, position, ts, ts);
      touchTask(taskId, ts);
    });
    return loadTask(taskId);
  }

  function updateTaskItem(itemId, patch) {
    let taskId;
    tx(() => {
      const current = requireItemRow(itemId);
      taskId = current.task_id;
      const ts = nowIso();
      const cols = {};
      if ('text' in patch) cols.text = patch.text;
      if ('done' in patch) cols.done = patch.done;
      if (Object.keys(cols).length > 0) {
        updateRow('task_items', itemId, { ...cols, updated_at: ts });
        touchTask(taskId, ts);
      }
    });
    return loadTask(taskId);
  }

  function deleteTaskItem(itemId) {
    let taskId;
    tx(() => {
      taskId = requireItemRow(itemId).task_id;
      stmt('DELETE FROM task_items WHERE id = ?').run(itemId);
      touchTask(taskId, nowIso());
    });
    return loadTask(taskId);
  }

  // ---- daily to-dos ------------------------------------------------------

  const requireTodoRow = (id) => {
    const row = stmt('SELECT * FROM todos WHERE id = ?').get(id);
    if (!row) throw notFound('待办不存在，可能已被删除。');
    return row;
  };

  const loadTodo = (id) => toTodo(requireTodoRow(id));

  function listTodos() {
    return stmt('SELECT * FROM todos ORDER BY day, position, created_at').all().map(toTodo);
  }

  function createTodo(input) {
    const ts = nowIso();
    const id = newId();
    tx(() => {
      const position = nextPosition('todos', 'day', input.date);
      stmt(`INSERT INTO todos (id, text, day, done, position, created_at, updated_at, completed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, input.text, input.date, flag(input.done), position, ts, ts, input.done ? ts : null);
    });
    return loadTodo(id);
  }

  function updateTodo(id, patch) {
    tx(() => {
      const current = requireTodoRow(id);
      const ts = nowIso();
      const cols = {};
      if ('text' in patch) cols.text = patch.text;
      if ('date' in patch && patch.date !== current.day) {
        cols.day = patch.date;
        cols.position = nextPosition('todos', 'day', patch.date);
      }
      if ('done' in patch && patch.done !== (current.done === 1)) {
        cols.done = patch.done;
        cols.completed_at = patch.done ? ts : null;
      }
      if (Object.keys(cols).length > 0) updateRow('todos', id, { ...cols, updated_at: ts });
    });
    return loadTodo(id);
  }

  function deleteTodo(id) {
    const result = stmt('DELETE FROM todos WHERE id = ?').run(id);
    if (result.changes === 0) throw notFound('待办不存在，可能已被删除。');
  }

  function reorderTodos(date, ids) {
    tx(() => {
      const ts = nowIso();
      ids.forEach((id, index) => {
        const current = requireTodoRow(id);
        const cols = { position: index };
        if (current.day !== date) {
          cols.day = date;
          cols.updated_at = ts;
        }
        updateRow('todos', id, cols);
      });
    });
    return ids.map(loadTodo);
  }

  function moveTodos(ids, date) {
    tx(() => {
      const ts = nowIso();
      for (const id of ids) {
        requireTodoRow(id);
        const position = nextPosition('todos', 'day', date);
        updateRow('todos', id, { day: date, position, updated_at: ts });
      }
    });
    return ids.map(loadTodo);
  }

  // ---- notes -------------------------------------------------------------

  const requireNoteRow = (id) => {
    const row = stmt('SELECT * FROM notes WHERE id = ?').get(id);
    if (!row) throw notFound('笔记不存在，可能已被删除。');
    return row;
  };

  function listNotes() {
    return stmt('SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC').all().map(toNote);
  }

  function createNote(input) {
    const ts = nowIso();
    const id = newId();
    stmt(`INSERT INTO notes (id, title, body, project, tags, pinned, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, input.title, input.body, input.project, JSON.stringify(input.tags), flag(input.pinned), ts, ts);
    return toNote(requireNoteRow(id));
  }

  function updateNote(id, patch) {
    tx(() => {
      requireNoteRow(id);
      const cols = {};
      for (const key of ['title', 'body', 'project']) {
        if (key in patch) cols[key] = patch[key];
      }
      if ('tags' in patch) cols.tags = JSON.stringify(patch.tags);
      if ('pinned' in patch) cols.pinned = patch.pinned;
      // Pinning does not count as an edit, so it does not reorder the list by recency.
      const contentChanged = ['title', 'body', 'project', 'tags'].some((key) => key in patch);
      if (contentChanged) cols.updated_at = nowIso();
      updateRow('notes', id, cols);
    });
    return toNote(requireNoteRow(id));
  }

  function deleteNote(id) {
    const result = stmt('DELETE FROM notes WHERE id = ?').run(id);
    if (result.changes === 0) throw notFound('笔记不存在，可能已被删除。');
  }

  // ---- whole-database operations ----------------------------------------

  function bootstrap() {
    return { tasks: listTasks(), todos: listTodos(), notes: listNotes() };
  }

  /** Replaces every record with validated backup data. */
  function replaceAll(data) {
    tx(() => {
      stmt('DELETE FROM task_items').run();
      stmt('DELETE FROM tasks').run();
      stmt('DELETE FROM todos').run();
      stmt('DELETE FROM notes').run();

      const insertTask = stmt(`INSERT INTO tasks (id, title, description, status, priority, project, tags,
          due_date, position, created_at, updated_at, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const insertItem = stmt(`INSERT INTO task_items (id, task_id, text, done, position, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`);
      const insertTodo = stmt(`INSERT INTO todos (id, text, day, done, position, created_at, updated_at, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      const insertNote = stmt(`INSERT INTO notes (id, title, body, project, tags, pinned, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

      for (const task of data.tasks) {
        insertTask.run(
          task.id,
          task.title,
          task.description,
          task.status,
          task.priority,
          task.project,
          JSON.stringify(task.tags),
          task.dueDate,
          task.position,
          task.createdAt,
          task.updatedAt,
          task.completedAt,
        );
        for (const item of task.items) {
          insertItem.run(item.id, task.id, item.text, flag(item.done), item.position, item.createdAt, item.updatedAt);
        }
      }
      for (const todo of data.todos) {
        insertTodo.run(
          todo.id,
          todo.text,
          todo.date,
          flag(todo.done),
          todo.position,
          todo.createdAt,
          todo.updatedAt,
          todo.completedAt,
        );
      }
      for (const note of data.notes) {
        insertNote.run(
          note.id,
          note.title,
          note.body,
          note.project,
          JSON.stringify(note.tags),
          flag(note.pinned),
          note.createdAt,
          note.updatedAt,
        );
      }
    });
    return {
      tasks: data.tasks.length,
      checklistItems: data.tasks.reduce((sum, task) => sum + task.items.length, 0),
      todos: data.todos.length,
      notes: data.notes.length,
    };
  }

  return {
    bootstrap,
    listTasks,
    createTask,
    updateTask,
    deleteTask,
    reorderTasks,
    addTaskItem,
    updateTaskItem,
    deleteTaskItem,
    listTodos,
    createTodo,
    updateTodo,
    deleteTodo,
    reorderTodos,
    moveTodos,
    listNotes,
    createNote,
    updateNote,
    deleteNote,
    replaceAll,
  };
}
