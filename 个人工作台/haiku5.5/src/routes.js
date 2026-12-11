import {
  idField,
  idListField,
  invalid,
  normalizeImport,
  normalizeItemInput,
  normalizeNoteInput,
  normalizeTaskInput,
  normalizeTodoInput,
  requireObject,
  TASK_STATUSES,
} from './validate.js';
import { localDateString } from './time.js';

const BODY_LIMIT = 4 * 1024 * 1024;
const IMPORT_LIMIT = 64 * 1024 * 1024;

const route = (method, path, handler, { limit = BODY_LIMIT } = {}) => ({ method, path, handler, limit });

/**
 * API definition. Handlers return { status?, body?, headers? }.
 * Every mutation responds with the stored record as the database now holds it.
 */
export function buildRoutes({ repo, dataFile, backupBeforeImport }) {
  return [
    route('GET', '/api/health', () => ({ body: { ok: true } })),

    route('GET', '/api/bootstrap', () => ({
      body: {
        meta: { app: 'workbench', format: 1, serverTime: new Date().toISOString(), dataFile },
        ...repo.bootstrap(),
      },
    })),

    route('GET', '/api/export', () => ({
      headers: { 'Content-Disposition': `attachment; filename="workbench-${localDateString()}.json"` },
      body: { app: 'workbench', format: 1, exportedAt: new Date().toISOString(), ...repo.bootstrap() },
    })),

    route(
      'POST',
      '/api/import',
      ({ body }) => {
        const data = normalizeImport(body);
        backupBeforeImport();
        return { body: { ok: true, counts: repo.replaceAll(data) } };
      },
      { limit: IMPORT_LIMIT },
    ),

    // ---- tasks ----
    route('POST', '/api/tasks', ({ body }) => ({
      status: 201,
      body: repo.createTask(normalizeTaskInput(body)),
    })),

    route('POST', '/api/tasks/reorder', ({ body }) => {
      requireObject(body);
      if (!TASK_STATUSES.includes(body.status)) throw invalid('任务状态无效。');
      const ids = idListField(body.ids, '任务列表');
      return { body: { tasks: repo.reorderTasks(body.status, ids) } };
    }),

    route('PATCH', '/api/tasks/:id', ({ params, body }) => ({
      body: repo.updateTask(idField(params.id), normalizeTaskInput(body, { partial: true })),
    })),

    route('DELETE', '/api/tasks/:id', ({ params }) => {
      repo.deleteTask(idField(params.id));
      return { status: 204 };
    }),

    route('POST', '/api/tasks/:id/items', ({ params, body }) => ({
      status: 201,
      body: repo.addTaskItem(idField(params.id), normalizeItemInput(body).text),
    })),

    route('PATCH', '/api/items/:id', ({ params, body }) => ({
      body: repo.updateTaskItem(idField(params.id), normalizeItemInput(body, { partial: true })),
    })),

    route('DELETE', '/api/items/:id', ({ params }) => ({
      body: repo.deleteTaskItem(idField(params.id)),
    })),

    // ---- daily to-dos ----
    route('POST', '/api/todos', ({ body }) => ({
      status: 201,
      body: repo.createTodo(normalizeTodoInput(body)),
    })),

    route('POST', '/api/todos/reorder', ({ body }) => {
      requireObject(body);
      const { date } = normalizeTodoInput({ date: body.date }, { partial: true });
      const ids = idListField(body.ids, '待办列表');
      return { body: { todos: repo.reorderTodos(date, ids) } };
    }),

    route('POST', '/api/todos/move', ({ body }) => {
      requireObject(body);
      const { date } = normalizeTodoInput({ date: body.date }, { partial: true });
      const ids = idListField(body.ids, '待办列表');
      return { body: { todos: repo.moveTodos(ids, date) } };
    }),

    route('PATCH', '/api/todos/:id', ({ params, body }) => ({
      body: repo.updateTodo(idField(params.id), normalizeTodoInput(body, { partial: true })),
    })),

    route('DELETE', '/api/todos/:id', ({ params }) => {
      repo.deleteTodo(idField(params.id));
      return { status: 204 };
    }),

    // ---- notes ----
    route('POST', '/api/notes', ({ body }) => ({
      status: 201,
      body: repo.createNote(normalizeNoteInput(body)),
    })),

    route('PATCH', '/api/notes/:id', ({ params, body }) => ({
      body: repo.updateNote(idField(params.id), normalizeNoteInput(body, { partial: true })),
    })),

    route('DELETE', '/api/notes/:id', ({ params }) => {
      repo.deleteNote(idField(params.id));
      return { status: 204 };
    }),
  ];
}
