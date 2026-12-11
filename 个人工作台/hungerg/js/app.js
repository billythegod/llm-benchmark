(function () {
  /* 应用主控（一）：主题、侧栏、视图路由与渲染。
   * 交互部分（快速录入、搜索、命令面板、快捷键）在 app-input.js。 */

  const { icon } = window.Icons;
  const { store, VIEWS, navigate, loadTasks, mutate, noteStore } = window.app;

  /* --------------------------------------------------------------- theme */

  function applyTheme() {
    const pref = store.prefs.theme;
    const dark = pref === "dark" || (pref === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (store.prefs.theme === "auto") applyTheme();
  });
  app.applyTheme = applyTheme;

  /* -------------------------------------------------------------- sidebar */

  function renderSidebar() {
    document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
      const isCountedView =
        !btn.dataset.list && !btn.dataset.tag && !btn.dataset.folder && btn.dataset.view === store.view;
      btn.setAttribute("aria-current", String(isCountedView));
    });

    const listsHost = document.getElementById("navLists");
    listsHost.replaceChildren();
    const perList = store.dashboard?.perList ?? [];
    for (const list of store.meta.lists) {
      if (list.archived && list.name !== store.params.list) continue;
      const open = perList.find((c) => c.name === list.name)?.open ?? list.open ?? 0;
      const btn = U.el(`<button class="nav-item" data-list="${U.escapeHtml(list.name)}" title="双击重命名">
        <span class="dot" style="background:${list.color}"></span>
        <span>${U.escapeHtml(list.name)}</span><b class="count">${open}</b></button>`);
      btn.addEventListener("click", () => navigate("list", { list: list.name, view: "all" }));
      btn.addEventListener("dblclick", async (e) => {
        e.preventDefault();
        const next = await window.ui.prompt("重命名清单", list.name);
        if (!next || next === list.name) return;
        await API.patch(`/api/lists/${encodeURIComponent(list.name)}`, { rename: next });
        if (store.params.list === list.name) navigate("list", { list: next, view: "all" });
        await app.refreshMeta();
      });
      listsHost.append(btn);
    }
    if (!listsHost.children.length) listsHost.append(U.el('<div class="list-empty">还没有清单</div>'));

    const tagsHost = document.getElementById("navTags");
    tagsHost.replaceChildren();
    for (const tag of store.meta.tags) {
      const btn = U.el(`<button class="nav-item" data-tag="${tag.id}">
        <span class="dot" style="background:${tag.color}"></span>
        <span>#${U.escapeHtml(tag.name)}</span><b class="count">${tag.open}</b></button>`);
      btn.addEventListener("click", () => navigate("tag", { tag: tag.id }));
      tagsHost.append(btn);
    }
    if (!tagsHost.children.length) tagsHost.append(U.el('<div class="list-empty">还没有标签</div>'));

    const foldersHost = document.getElementById("navFolders");
    foldersHost.replaceChildren();
    for (const folder of store.meta.folders ?? store.notes.folders ?? []) {
      const btn = U.el(`<button class="nav-item" data-folder="${U.escapeHtml(folder.folder)}">
        <span>${icon("box", 15)}</span><span>${U.escapeHtml(folder.folder)}</span><b class="count">${folder.total}</b></button>`);
      btn.addEventListener("click", () => navigate("folder", { folder: folder.folder }));
      foldersHost.append(btn);
    }
    if (!foldersHost.children.length) foldersHost.append(U.el('<div class="list-empty">还没有分类</div>'));

    const counts = store.dashboard?.stats;
    const map = {
      today: counts?.todayList ?? counts?.dueToday,
      inbox: perList.find((l) => l.name === "收集箱")?.open,
      next: counts ? Math.max(0, counts.open - (counts.dueToday ?? 0) - (perList.find((l) => l.name === "收集箱")?.open ?? 0)) : undefined,
    };
    document.querySelectorAll("[data-count]").forEach((badge) => {
      const value = map[badge.dataset.count];
      badge.textContent = value ? String(value) : "";
    });

    document.getElementById("storageHint").textContent = store.dashboard ? "数据在本机 data/workbench.db" : "";
  }

  /* ---------------------------------------------------------------- views */

  function titleFor(view, params) {
    if (view === "list") return params.list;
    if (view === "tag") return `#${store.meta.tags.find((t) => t.id === params.tag)?.name ?? "标签"}`;
    if (view === "folder") return params.folder;
    if (view === "daily") return "今日日记";
    return (VIEWS[view] ?? VIEWS.today).title;
  }

  function subtitleFor(view) {
    const d = store.dashboard?.stats;
    if (!d) return "";
    switch (view) {
      case "today":
        return d.overdue ? `${d.overdue} 项已逾期 · 今天完成 ${d.completedToday} 项` : `今天到期 ${d.dueToday} 项 · 已完成 ${d.completedToday} 项`;
      case "inbox":
        return "还没决定什么时候做的事，先都扔这儿";
      case "next":
        return "已经决定要做、但不在今天";
      case "waiting":
        return "等别人回复或等条件成熟";
      case "someday":
        return "想过但没排期";
      case "board":
        return "拖动卡片改变状态";
      case "done":
        return "勾选过的都在这里";
      case "notes":
        return `${store.notes.notes.length} 篇 · 自动保存`;
      case "daily":
        return new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
      default:
        return "";
    }
  }

  /** Fetch only when the current view's query isn't what's in the cache. */
  async function ensureTasks(reason) {
    const key = JSON.stringify(window.app.taskQuery());
    if (key !== store.tasksLoadedKey) await loadTasks(reason);
  }

  async function render() {
    const content = document.getElementById("content");
    const view = store.view;
    const meta = VIEWS[view] ?? { title: titleFor(view, store.params) };

    document.getElementById("viewTitle").textContent = titleFor(view, store.params);
    document.getElementById("viewSub").textContent = subtitleFor(view);
    document.getElementById("quickaddBar").hidden = ["dashboard", "settings", "notes", "daily", "archive"].includes(view);

    renderSidebar();
    content.replaceChildren();

    try {
      if (view === "board") {
        await ensureTasks("board");
        window.Board.render(content);
        return;
      }
      if (view === "dashboard") return window.DashboardUI.render(content);
      if (view === "settings") return window.SettingsUI.render(content);
      if (view === "notes" || view === "folder" || view === "archive") {
        store.notesParams = { folder: store.params.folder, archived: view === "archive" ? "1" : undefined };
        if (JSON.stringify(store.notesParams) !== store.notesLoadedKey) {
          await noteStore.load(store.notesParams);
        }
        window.NotesUI.view = store.prefs.noteView ?? "write";
        return window.NotesUI.render(content);
      }
      if (view === "daily") return renderDaily(content);

      // task-list views
      await ensureTasks("render");
      window.TasksUI.renderList(content);
    } catch (err) {
      console.error(err);
      content.append(
        U.el(`<div class="empty-state"><div class="glyph">⚠</div><h3>这个视图打不开</h3><p>${U.escapeHtml(err.message)}</p></div>`)
      );
    }
  }

  /* ------------------------------------------------------------ daily note */

  async function renderDaily(root) {
    const today = U.localDate();
    let note = null;
    try {
      const res = await API.notes.daily(today);
      note = res.note;
    } catch {
      /* treat as missing */
    }
    if (!note) {
      const settings = await API.settings.get();
      const template = (settings.dailyNoteTemplate ?? "# {日期}\n\n## 今天做了什么\n\n## 随手记\n").replace(
        /\{日期\}/g,
        new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })
      );
      const created = await API.notes.saveDaily(today, { body: template });
      note = created.note;
    }
    store.currentNote = note;
    const pane = U.el('<div class="note-layout list-hidden"></div>');
    window.NotesUI.view = store.prefs.noteView ?? "write";
    pane.append(U.el('<div class="note-list-pane"></div>'), window.NotesUI.renderEditor());
    root.replaceChildren(pane);

    // Persist edits through the daily endpoint so the note stays keyed to its date.
    const body = pane.querySelector('[data-nf="body"]');
    const status = pane.querySelector(".ne-status");
    const save = U.debounce(async () => {
      status.textContent = "保存中…";
      status.classList.add("saving");
      const res = await API.notes.saveDaily(today, { body: body.value });
      store.currentNote = res.note;
      status.textContent = `已保存 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
      status.classList.remove("saving");
    }, 700);
    body.addEventListener("input", save);
    pane.querySelectorAll("[data-act='mode'] button").forEach((btn) =>
      btn.addEventListener("click", () => {
        store.prefs.noteView = btn.dataset.mode;
        U.savePrefs(store.prefs);
        render();
      })
    );
    const preview = pane.querySelector(".md-preview");
    if (window.NotesUI.view !== "write") preview.innerHTML = Markdown.render(body.value);
  }

  /* ------------------------------------------------------------ subscribe */

  app.subscribe((reason) => {
    if (reason === "navigate") {
      render().catch(console.error);
      window.AppInput?.closeSearch();
      document.getElementById("content").focus({ preventScroll: true });
      document.getElementById("sidebar").classList.remove("open");
      document.getElementById("scrim").hidden = true;
      return;
    }
    if (reason.startsWith("task:")) {
      render().catch(console.error);
      return;
    }
    if (reason === "dashboard" || reason === "meta") {
      renderSidebar();
      return;
    }
    if (reason.startsWith("notes:")) {
      renderSidebar();
      if (["notes", "daily", "archive", "folder"].includes(store.view)) render().catch(console.error);
    }
  });

  /* ------------------------------------------------------------- boot */

  function wireSidebarButtons() {
    document.querySelectorAll(".nav-item[data-view]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const view = btn.dataset.view;
        const params = VIEWS[view]?.params ?? {};
        if (view === "notes") {
          store.currentNote = null;
          noteStore.load({}).catch(() => {});
        }
        navigate(view, params);
      })
    );

    document.getElementById("addList").addEventListener("click", async () => {
      const name = await window.ui.prompt("新清单名", "", "例如：副业、家庭");
      if (!name) return;
      await API.post("/api/lists", { name });
      await app.refreshMeta();
      navigate("list", { list: name, view: "all" });
    });
    document.getElementById("addTag").addEventListener("click", async () => {
      const name = await window.ui.prompt("新标签名", "", "例如：重要");
      if (!name) return;
      await API.post("/api/tags", { name });
      await app.refreshMeta();
    });
    document.getElementById("addNote").addEventListener("click", () => window.NotesUI.create());

    const menu = document.getElementById("menuBtn");
    const scrim = document.getElementById("scrim");
    const sidebar = document.getElementById("sidebar");
    const toggleSidebar = (open) => {
      sidebar.classList.toggle("open", open);
      scrim.hidden = !open;
    };
    menu.addEventListener("click", () => toggleSidebar(!sidebar.classList.contains("open")));
    scrim.addEventListener("click", () => toggleSidebar(false));
    document.getElementById("sidebarClose").addEventListener("click", () => toggleSidebar(false));
  }

  async function boot() {
    window.Icons.hydrate(document);
    applyTheme();
    document.documentElement.style.setProperty("--note-font", `${store.prefs.editorFontSize}px`);
    wireSidebarButtons();

    let start;
    try {
      start = JSON.parse(localStorage.getItem(U.ROUTE_KEY) || "null");
    } catch {
      start = null;
    }
    // list / tag / folder are dynamic views keyed off params, so they aren't in
    // VIEWS; accepting them keeps a reload from landing on the wrong screen.
    const DYNAMIC_VIEWS = { list: "list", tag: "tag", folder: "folder" };
    const restored =
      start?.view && (VIEWS[start.view] || (DYNAMIC_VIEWS[start.view] && start.params?.[DYNAMIC_VIEWS[start.view]]));
    store.view = restored ? start.view : "today";
    store.params = restored ? (start.params ?? {}) : (VIEWS[store.view]?.params ?? { view: "today" });

    try {
      await Promise.all([app.refreshMeta(), loadTasks("boot")]);
      await app.refreshSidebarCounts();
      // A tag/list/folder can be deleted while the tab is closed; don't strand
      // the user on an empty screen named after something that no longer exists.
      const gone =
        (store.view === "tag" && !store.meta.tags.some((t) => t.id === store.params.tag)) ||
        (store.view === "list" && !store.meta.lists.some((l) => l.name === store.params.list)) ||
        (store.view === "folder" && !store.meta.folders?.some((f) => f.folder === store.params.folder));
      if (gone) {
        store.view = "today";
        store.params = VIEWS.today.params;
        localStorage.setItem(U.ROUTE_KEY, JSON.stringify({ view: store.view, params: store.params }));
        await loadTasks("boot");
      }
      if (store.view === "notes" || store.view === "archive") await noteStore.load(store.params);
    } catch (err) {
      U.toast(err.message, { error: true, ms: 12000 });
    }
    await render();
    window.AppInput.boot();
  }

  window.render = render;
  window.renderSidebar = renderSidebar;
  document.addEventListener("DOMContentLoaded", boot);

})();
