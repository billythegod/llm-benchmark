(function () {
  /* 前端状态：视图路由 + 缓存的数据 + 变更通知。
   * 约定：所有写操作都经过 store.mutate*，它负责请求、更新本地缓存、发事件，
   * 界面只听事件重绘，避免到处散落 fetch 与手动 patch DOM。 */

  const listeners = new Set();

  const store = {
    view: "today",
    params: {},
    tasks: [],
    tasksLoadedKey: null,
    meta: { tags: [], lists: [], folders: [] },
    dashboard: null,
    notes: { notes: [], folders: [] },
    notesParams: {},
    notesLoadedKey: null,
    currentNote: null,
    prefs: U.loadPrefs(),
    loading: false,
    selection: new Set(),
  };

  function emit(reason) {
    for (const fn of listeners) fn(reason, store);
  }
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  async function refreshMeta() {
    store.meta = await API.meta();
    emit("meta");
  }

  let inflightKey = null;
  let inflight = null;

  /** The query the current view + prefs answer, shared by loader and cache key. */
  function taskQuery() {
    // Views may pin their own sort (已完成 = 按更新); otherwise follow the preference.
    const params = { sort: store.prefs.taskSort, ...store.params };
    if (store.view === "today" && store.prefs.showDoneInToday) params.done = "1";
    return params;
  }

  async function loadTasks(reason = "task:load") {
    const params = taskQuery();
    const key = JSON.stringify(params);
    // The loading emit below re-enters render(); a request for the same rows that
    // is already running answers it, so the key is claimed before emitting.
    if (inflightKey === key) return inflight ?? Promise.resolve();
    inflightKey = key;
    store.loading = true;
    emit(reason);
    inflight = (async () => {
      try {
        const { tasks } = await API.tasks.list(params);
        store.tasks = tasks;
        // Remember which query these rows answer, so switching views refetches.
        store.tasksLoadedKey = key;
      } finally {
        store.loading = false;
        inflight = null;
        inflightKey = null;
        emit(reason);
      }
    })();
    return inflight;
  }

  function navigate(view, params = {}) {
    store.view = view;
    store.params = params;
    store.selection.clear();
    try {
      localStorage.setItem(U.ROUTE_KEY, JSON.stringify({ view, params }));
    } catch {
      /* ignore */
    }
    emit("navigate");
  }

  const VIEWS = {
    dashboard: { title: "仪表盘", load: "dashboard" },
    today: { title: "今天", params: { view: "today" } },
    inbox: { title: "收集箱", params: { view: "all", status: "inbox" } },
    next: { title: "下一步", params: { view: "next" } },
    waiting: { title: "等待中", params: { view: "waiting" } },
    someday: { title: "将来某日", params: { view: "someday" } },
    starred: { title: "星标", params: { view: "starred" } },
    done: { title: "已完成", params: { view: "done", sort: "updated" } },
    board: { title: "看板", params: { view: "all", done: "1" } },
    notes: { title: "笔记", load: "notes" },
    daily: { title: "今日日记", load: "daily" },
    archive: { title: "已归档", load: "notes", params: { archived: "1" } },
    settings: { title: "设置与数据", load: "settings" },
  };

  /* ------------------------------------------------------------ mutations */

  const mutate = {
    async quick(text, extra) {
      const res = await API.tasks.quick(text, extra);
      await Promise.all([loadTasks("task:create"), refreshMeta()]);
      return res;
    },
    async create(draft) {
      const res = await API.tasks.create(draft);
      await Promise.all([loadTasks("task:create"), refreshMeta()]);
      return res;
    },
    async update(id, patch, { silent = false } = {}) {
      const res = await API.tasks.update(id, patch);
      // Optimistic local merge keeps typing and toggles instant.
      const i = store.tasks.findIndex((t) => t.id === id);
      if (i >= 0) store.tasks[i] = { ...store.tasks[i], ...res.task };
      if (!silent) emit("task:update");
      else emit("task:update:quiet");
      return res.task;
    },
    /**
     * Completing may roll a recurring task to its next date, which changes which
     * row belongs on screen — so the list is always re-read for that case.
     */
    async complete(id, done = true) {
      const res = await API.tasks.complete(id, done);
      const i = store.tasks.findIndex((t) => t.id === id);
      if (res.rolled || i < 0 || done === false) {
        await loadTasks("task:complete");
      } else {
        store.tasks[i] = { ...store.tasks[i], ...res.task };
        emit("task:complete");
      }
      await refreshSidebarCounts();
      return res;
    },
    /** Soft delete with an exact undo: the row (and its subtasks) is restored by id. */
    async remove(id) {
      const before = store.tasks.slice();
      store.tasks = store.tasks.filter((t) => t.id !== id && t.parent_id !== id);
      emit("task:delete");
      await API.tasks.remove(id);
      await refreshMeta();
      return async () => {
        try {
          await API.tasks.restore(id);
        } catch (err) {
          store.tasks = before;
          emit("task:restore");
          throw err;
        }
        store.tasks = before;
        emit("task:restore");
        await Promise.all([loadTasks("task:restore"), refreshMeta()]);
      };
    },

    async reorder(ids) {
      await API.tasks.reorder(ids);
    },
    async move(ids, to) {
      await API.tasks.move(ids, to);
      await Promise.all([loadTasks("task:move"), refreshMeta()]);
    },
    async roll() {
      await API.post("/api/tasks/roll");
      await loadTasks("task:roll");
    },
  };

  /* ---------------------------------------------------------------- notes */

  const noteStore = {
    async load(params = {}) {
      const { notes, folders } = await API.notes.list(params);
      store.notes = { notes, folders };
      store.notesLoadedKey = JSON.stringify(params);
      // Keep the sidebar folder list fresh without a full meta round-trip.
      store.meta = { ...store.meta, folders };
      emit("notes:list");
    },
    async open(id) {
      const { note } = await API.notes.get(id);
      store.currentNote = note;
      emit("notes:open");
      return note;
    },
    async create(draft = {}) {
      const { note } = await API.notes.create(draft);
      await noteStore.load(store.notesParams);
      return note;
    },
    async save(id, patch) {
      const { note } = await API.notes.update(id, patch);
      const i = store.notes.notes.findIndex((n) => n.id === id);
      if (i >= 0) store.notes.notes[i] = { ...store.notes.notes[i], ...note };
      store.currentNote = { ...store.currentNote, ...note };
      emit("notes:save");
      return note;
    },
    async remove(id) {
      await API.notes.remove(id);
      store.currentNote = null;
      await noteStore.load(store.notesParams);
    },
  };

  /* ---------------------------------------------------- sidebar counts */

  async function refreshSidebarCounts() {
    const dash = await API.dashboard();
    store.dashboard = dash;
    emit("dashboard");
  }

  window.store = store;
  window.app = {
    store,
    VIEWS,
    emit,
    subscribe,
    navigate,
    loadTasks,
    taskQuery,
    refreshMeta,
    refreshSidebarCounts,
    mutate,
    noteStore,
  };

})();
