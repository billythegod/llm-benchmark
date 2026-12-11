(function () {
  /* 应用主控（二）：快速录入、搜索、命令面板、列表交互、快捷键。 */

  const { icon } = window.Icons;
  const { store, mutate, navigate } = window.app;

  /* --------------------------------------------------------- quick add */

  let qaPreviewTimer = null;
  let qaCache = null;

  function qaChip(text, cls = "") {
    return `<span class="qa-chip ${cls}">${U.escapeHtml(text)}</span>`;
  }

  function showQaPreview(parsed) {
    const host = document.getElementById("qaPreview");
    if (!parsed || (!parsed.due && !parsed.repeat && parsed.priority == null && !parsed.tags.length && !parsed.list && !parsed.estimatedMin && !parsed.detail)) {
      host.hidden = true;
      host.replaceChildren();
      return;
    }
    const chips = [];
    if (parsed.due) chips.push(qaChip(`📅 ${U.dueLabel(parsed.due)?.text ?? parsed.due}`, parsed.due.slice(0, 10) === U.localDate() ? "due-today" : ""));
    if (parsed.repeat) chips.push(qaChip(`🔁 ${U.repeatLabel(parsed.repeat)}`, "repeat"));
    if (parsed.priority != null) chips.push(qaChip(`优先级 ${["无", "低", "中", "高"][parsed.priority]}`, parsed.priority >= 2 ? "p2" : ""));
    if (parsed.list) chips.push(qaChip(`📂 ${parsed.list}`));
    for (const t of parsed.tags) chips.push(qaChip(`#${t}`, "tag"));
    if (parsed.estimatedMin) chips.push(qaChip(`⏱ ${U.minutesLabel(parsed.estimatedMin)}`));
    if (parsed.detail) chips.push(qaChip(`备注 ${parsed.detail.slice(0, 18)}`));
    host.replaceChildren(...chips.map((c) => U.el(c)));
    host.hidden = false;
  }

  function wireQuickAdd() {
    const input = document.getElementById("quickAdd");
    const preview = document.getElementById("qaPreview");

    input.addEventListener("input", () => {
      clearTimeout(qaPreviewTimer);
      const text = input.value.trim();
      if (!text) return showQaPreview(null);
      qaPreviewTimer = setTimeout(async () => {
        try {
          const res = await API.previewQuickAdd(text);
          qaCache = res.parsed;
          showQaPreview(res.parsed);
        } catch {
          /* preview is a nicety; never block typing on it */
        }
      }, 140);
    });

    input.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") {
        input.value = "";
        showQaPreview(null);
        return;
      }
      if (e.key !== "Enter") return;
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      try {
        await mutate.quick(text);
        input.value = "";
        qaCache = null;
        showQaPreview(null);
        U.toast("已添加", {
          action: {
            label: "再记一条",
            run: () => input.focus(),
          },
        });
      } catch (err) {
        U.toast(err.message, { error: true });
      }
    });

    preview.addEventListener("click", () => input.focus());
  }

  /* ------------------------------------------------------------- search */

  let searchSeq = 0;

  function closeSearch() {
    const host = document.getElementById("searchResults");
    host.hidden = true;
    host.replaceChildren();
  }

  function highlight(text, q) {
    const safe = U.escapeHtml(text);
    if (!q) return safe;
    const idx = text.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) return safe;
    return (
      U.escapeHtml(text.slice(0, idx)) +
      `<mark>${U.escapeHtml(text.slice(idx, idx + q.length))}</mark>` +
      U.escapeHtml(text.slice(idx + q.length))
    );
  }

  function wireSearch() {
    const input = document.getElementById("searchInput");
    const host = document.getElementById("searchResults");
    let timer;

    input.addEventListener("input", () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 1) return closeSearch();
      timer = setTimeout(async () => {
        const seq = ++searchSeq;
        const data = await API.search(q);
        if (seq !== searchSeq) return;
        host.replaceChildren();
        const { tasks, notes } = data;
        if (!tasks.length && !notes.length) {
          host.append(U.el(`<div class="sr-empty">没有匹配「${U.escapeHtml(q)}」的内容</div>`));
          host.hidden = false;
          return;
        }
        if (tasks.length) {
          host.append(U.el(`<div class="sr-group">任务 ${tasks.length}</div>`));
          for (const t of tasks.slice(0, 8)) {
            const row = U.el(`<button class="sr-item"><span class="t">${highlight(t.title, q)}</span>
              <span class="meta">${U.escapeHtml(t.list)}${t.due ? ` · ${U.dueLabel(t.due)?.text ?? ""}` : ""}</span></button>`);
            row.addEventListener("click", () => {
              closeSearch();
              input.value = "";
              window.Drawer.open(t.id);
            });
            host.append(row);
          }
        }
        if (notes.length) {
          host.append(U.el(`<div class="sr-group">笔记 ${notes.length}</div>`));
          for (const n of notes.slice(0, 8)) {
            const row = U.el(`<button class="sr-item"><span class="t">${highlight(n.title, q)}</span>
              <span class="meta">${U.escapeHtml(n.folder)}</span></button>`);
            row.addEventListener("click", async () => {
              closeSearch();
              input.value = "";
              navigate("notes");
              await window.NotesUI.openNote(n.id);
            });
            host.append(row);
          }
        }
        host.hidden = false;
      }, 160);
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        input.value = "";
        closeSearch();
        input.blur();
      }
    });

    document.addEventListener("click", (ev) => {
      if (!host.hidden && !host.contains(ev.target) && ev.target !== input) closeSearch();
    });
  }

  /* -------------------------------------------------------- task rows */

  let lastToggled = null;
  const doneStack = [];

  /**
   * One path for every way a task gets ticked (row circle, board card, dashboard
   * row, spacebar) so ⌘Z always has something to undo, and so an already-done
   * task un-completes instead of staying done.
   */
  async function toggleComplete(row) {
    const id = row?.dataset.id;
    if (!id) return;
    const wasDone = row.classList.contains("done") || !!row.querySelector(".check.done");
    const task = store.tasks.find((t) => t.id === id);
    const title = task?.title ?? row.querySelector(".task-title, .bc-title")?.textContent?.trim() ?? "任务";
    if (wasDone) {
      await mutate.complete(id, false);
      U.toast(`已取消完成「${title}」`);
      return;
    }
    const res = await mutate.complete(id);
    if (res.rolled) {
      U.toast(`已完成，下一次排在 ${U.dueLabel(res.task.due)?.text ?? "之后"}`);
    } else {
      doneStack.push({ id, title: res.task?.title ?? title });
      lastToggled = id;
      U.toast("已完成", {
        action: {
          label: "撤销",
          run: async () => {
            const at = doneStack.findIndex((d) => d.id === id);
            if (at >= 0) doneStack.splice(at, 1);
            await mutate.complete(id, false);
          },
        },
      });
    }
  }

  function undoLastCompletion() {
    const last = doneStack.pop();
    if (!last) return U.toast("没有可撤销的完成");
    return mutate.complete(last.id, false).then(() => U.toast(`已撤销「${last.title}」`));
  }

  function wireContentDelegation() {
    const content = document.getElementById("content");

    content.addEventListener("click", async (e) => {
      const row = e.target.closest(".task-row, .board-card, .sub-item");
      const act = e.target.closest("[data-act]");
      if (!act) {
        if (row?.dataset.id && !e.target.closest(".task-title")) {
          window.Drawer.open(row.dataset.id);
        }
        return;
      }
      const id = row?.dataset.id;
      const task = id ? store.tasks.find((t) => t.id === id) : null;

      switch (act.dataset.act) {
        case "toggle": {
          e.stopPropagation();
          await toggleComplete(row);
          break;
        }
        case "star": {
          e.stopPropagation();
          await mutate.update(id, { starred: !task.starred });
          break;
        }
        case "today": {
          e.stopPropagation();
          const today = U.localDate();
          await mutate.update(id, { status: "today", due: task.due && task.due.slice(0, 10) < today ? today : task.due ?? today });
          U.toast("已放到今天");
          break;
        }
        case "date-quick": {
          e.stopPropagation();
          if (!task) return;
          const d = new Date();
          d.setDate(d.getDate() + 1);
          const next = `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`;
          await mutate.update(id, { due: next, status: "next" });
          U.toast(`顺延到 ${U.dueLabel(next)?.text}`);
          break;
        }
        case "open-detail": {
          e.stopPropagation();
          window.Drawer.open(id);
          break;
        }
        case "open-list": {
          e.stopPropagation();
          navigate("list", { list: task.list, view: "all" });
          break;
        }
        case "rename": {
          e.stopPropagation();
          startInlineRename(act.closest(".task-row"), task);
          break;
        }
        case "delete": {
          e.stopPropagation();
          const undo = await mutate.remove(id);
          U.toast("已删除", { action: { label: "撤销", run: undo } });
          break;
        }
        case "inline-add": {
          const group = act.closest(".tasklist");
          window.TasksUI.openInlineAdd(act, group ? {} : {});
          break;
        }
        default:
          break;
      }
    });

    content.addEventListener("dblclick", (e) => {
      const title = e.target.closest(".task-title");
      if (!title) return;
      const row = title.closest(".task-row");
      startInlineRename(row, store.tasks.find((t) => t.id === row?.dataset.id));
    });
  }

  function startInlineRename(row, task) {
    if (!row || !task) return;
    const span = row.querySelector(".task-title");
    if (!span || span.isContentEditable) return;
    span.contentEditable = "plaintext-only";
    span.focus();
    document.getSelection()?.selectAllChildren(span);
    let settled = false;
    const finish = async (commit) => {
      if (settled) return;
      settled = true;
      const next = span.textContent.trim();
      span.contentEditable = "false";
      if (!commit || !next || next === task.title) {
        span.textContent = task.title;
        return;
      }
      span.textContent = next;
      try {
        await mutate.update(task.id, { title: next });
      } catch (err) {
        span.textContent = task.title;
        U.toast(err.message, { error: true });
      }
    };
    span.addEventListener("blur", () => finish(true), { once: true });
    span.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        // Commit directly: blur() is a no-op when the window isn't focused.
        e.preventDefault();
        finish(true);
        span.blur();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        span.textContent = task.title;
        finish(false);
        span.blur();
      }
    });
  }

  /* ------------------------------------------------------ command palette */

  const palette = {
    items: [],
    cursor: 0,

    open(initial = "") {
      const host = document.getElementById("palette");
      const input = document.getElementById("paletteInput");
      host.hidden = false;
      input.value = initial;
      this.fill(initial);
      input.focus();
    },

    close() {
      document.getElementById("palette").hidden = true;
    },

    async fill(query) {
      const host = document.getElementById("paletteList");
      const q = query.trim();
      const commands = [
        { k: "跳到「今天」", run: () => navigate("today", { view: "today" }), ico: "sun" },
        { k: "跳到「收集箱」", run: () => navigate("inbox", { view: "all", status: "inbox" }), ico: "tray" },
        { k: "跳到「下一步」", run: () => navigate("next", { view: "next" }), ico: "arrow" },
        { k: "跳到「看板」", run: () => navigate("board", { view: "all" }), ico: "columns" },
        { k: "跳到「仪表盘」", run: () => navigate("dashboard", {}), ico: "grid" },
        { k: "跳到「笔记」", run: async () => { navigate("notes", {}); await app.noteStore.load({}); }, ico: "book" },
        { k: "跳到「设置与数据」", run: () => navigate("settings", {}), ico: "gear" },
        { k: "新建笔记", run: () => window.NotesUI.create(), ico: "plus" },
        { k: "切换浅色 / 深色", run: () => {
            store.prefs.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
            U.savePrefs(store.prefs);
            app.applyTheme();
            window.render();
          }, ico: "eye" },
        { k: "立即备份数据", run: async () => { const i = await API.settings.backup(); U.toast(`已备份 ${i.name}`); }, ico: "db" },
        { k: "重算「今天」列表", run: () => mutate.roll(), ico: "repeat" },
      ].filter((c) => !q || c.k.toLowerCase().includes(q.toLowerCase()));

      host.replaceChildren();
      if (q) {
        host.append(U.el('<div class="pal-group">添加任务</div>'));
        host.append(
          U.el(`<div class="pal-item" data-add="1">${icon("plus", 15)}<span class="k">添加任务「${U.escapeHtml(q)}」</span><span class="hint">↵</span></div>`)
        );
        host.firstElementChild.nextElementSibling.addEventListener("click", async () => {
          this.close();
          await mutate.quick(q);
          U.toast("已添加");
        });
        const data = await API.search(q);
        if (data.tasks.length) {
          host.append(U.el('<div class="pal-group">任务</div>'));
          for (const t of data.tasks.slice(0, 6)) {
            const item = U.el(`<div class="pal-item">${icon("arrow", 15)}<span class="k">${U.escapeHtml(t.title)}</span><span class="hint">${U.escapeHtml(t.list)}</span></div>`);
            item.addEventListener("click", () => {
              this.close();
              window.Drawer.open(t.id);
            });
            host.append(item);
          }
        }
        if (data.notes.length) {
          host.append(U.el('<div class="pal-group">笔记</div>'));
          for (const n of data.notes.slice(0, 6)) {
            const item = U.el(`<div class="pal-item">${icon("book", 15)}<span class="k">${U.escapeHtml(n.title)}</span><span class="hint">${U.escapeHtml(n.folder)}</span></div>`);
            item.addEventListener("click", async () => {
              this.close();
              navigate("notes");
              await window.NotesUI.openNote(n.id);
            });
            host.append(item);
          }
        }
      }
      if (commands.length) {
        host.append(U.el(`<div class="pal-group">${q ? "命令" : "可用命令"}</div>`));
        for (const c of commands.slice(0, 12)) {
          const item = U.el(`<div class="pal-item">${icon(c.ico, 15)}<span class="k">${U.escapeHtml(c.k)}</span><span class="hint">↵</span></div>`);
          item.addEventListener("click", () => {
            this.close();
            c.run();
          });
          host.append(item);
        }
      }
      this.items = [...host.querySelectorAll(".pal-item")];
      this.cursor = 0;
      this.paint();
    },

    paint() {
      this.items.forEach((el, i) => el.classList.toggle("active", i === this.cursor));
      this.items[this.cursor]?.scrollIntoView({ block: "nearest" });
    },

    move(delta) {
      if (!this.items.length) return;
      this.cursor = (this.cursor + delta + this.items.length) % this.items.length;
      this.paint();
    },

    activate() {
      this.items[this.cursor]?.click();
    },
  };

  function wirePalette() {
    const host = document.getElementById("palette");
    const input = document.getElementById("paletteInput");
    input.addEventListener("input", () => palette.fill(input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        palette.move(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        palette.move(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        palette.activate();
      } else if (e.key === "Escape") {
        palette.close();
      }
    });
    host.addEventListener("mousedown", (e) => {
      if (e.target === host) palette.close();
    });
  }

  /* ------------------------------------------------------------ keyboard */

  const VIEW_ORDER = ["dashboard", "today", "inbox", "next", "waiting", "someday", "board", "starred", "done", "notes", "daily", "settings"];

  function wireShortcuts() {
    document.addEventListener("keydown", async (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("palette").hidden ? palette.open() : palette.close();
        return;
      }
      if (mod && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        await undoLastCompletion();
        return;
      }
      if (mod && e.key === "Enter") {
        const drawerOpen = !document.getElementById("drawer").hidden;
        if (drawerOpen) {
          e.preventDefault();
          await window.Drawer.save();
          window.Drawer.close();
        }
        return;
      }
      if (e.key === "Escape") {
        if (!document.getElementById("palette").hidden) return palette.close();
        if (!document.getElementById("drawer").hidden) return window.Drawer.close();
        if (!document.getElementById("searchResults").hidden) return closeSearch();
        return;
      }
      if (typing || mod || e.altKey) return;

      switch (e.key) {
        case "n":
        case "N":
          e.preventDefault();
          document.getElementById("quickAdd").focus();
          break;
        case "c":
        case "C":
          e.preventDefault();
          window.NotesUI.create();
          break;
        case "e": {
          if (["notes", "daily", "folder"].includes(store.view)) {
            e.preventDefault();
            document.querySelector('[data-nf="body"]')?.focus();
          }
          break;
        }
        case "/":
          e.preventDefault();
          document.getElementById("searchInput").focus();
          break;
        case "?":
          e.preventDefault();
          palette.open("快捷");
          break;
        case " ": {
          const row = document.querySelector(".task-row:hover, .task-row.selected, .board-card:hover, .sub-item:hover");
          if (row) {
            e.preventDefault();
            await toggleComplete(row);
          }
          break;
        }
        case "ArrowRight":
        case "ArrowLeft": {
          if (e.target.id !== "content") return;
          const at = VIEW_ORDER.indexOf(store.view);
          if (at < 0) return;
          const next = VIEW_ORDER[(at + (e.key === "ArrowRight" ? 1 : -1) + VIEW_ORDER.length) % VIEW_ORDER.length];
          navigate(next, window.app.VIEWS[next]?.params ?? {});
          break;
        }
        default:
          break;
      }
    });

    /* Day change: recompute 今天 without a reload. */
    let bootDay = U.localDate();
    setInterval(async () => {
      const today = U.localDate();
      if (today !== bootDay) {
        bootDay = today;
        await mutate.roll();
        U.toast("新的一天，「今天」已重新计算");
      }
    }, 60000);
  }

  window.AppInput = {
    boot() {
      wireQuickAdd();
      wireSearch();
      wireContentDelegation();
      wirePalette();
      wireShortcuts();
    },
    closeSearch,
    palette,
  };

})();
