(function () {
  /* 任务界面：列表 / 看板 / 详情抽屉。
   * 行内直接可勾选、改名、星标；详情抽屉负责字段级编辑与子任务。 */

  const { icon } = window.Icons;

  /* ------------------------------------------------------------ row parts */

  function duePill(task) {
    const info = U.dueLabel(task.due);
    if (!info) return "";
    let cls = "pill";
    if (task.status !== "done") {
      if (info.diff < 0) cls += " due-over";
      else if (info.diff === 0) cls += " due-today";
      else if (info.diff <= 2) cls += " due-soon";
    }
    const iconSvg = task.dueIsTime || info.time ? icon("clock", 12) : icon("calendar", 12);
    return `<button class="${cls}" data-act="date-quick" title="点击顺延一天">${iconSvg}<span>${info.text}</span></button>`;
  }

  function metaBits(task) {
    const bits = [];
    if (task.list && task.list !== "收集箱") {
      const known = app.store.meta.lists.find((l) => l.name === task.list);
      bits.push(
        `<span class="item" data-act="open-list" title="清单"><i class="dot" style="background:${known?.color ?? "var(--muted)"};width:7px;height:7px;border-radius:50%"></i>${U.escapeHtml(task.list)}</span>`
      );
    }
    if (task.priority >= 2) {
      bits.push(`<span class="pill ${task.priority === 3 ? "p-high" : "p-mid"}">${icon("flag", 12)}${task.priority === 3 ? "高" : "中"}</span>`);
    }
    if (task.repeat) bits.push(`<span class="pill" data-act="open-detail">${icon("repeat", 12)}${U.repeatLabel(task.repeat)}</span>`);
    if (task.estimated_min) bits.push(`<span class="item">${icon("clock", 12)}${U.minutesLabel(task.estimated_min)}</span>`);
    for (const tag of task.tags ?? []) {
      bits.push(
        `<span class="pill tag" style="color:${tag.color};border-color:${tag.color}66">#${U.escapeHtml(tag.name)}</span>`
      );
    }
    const openSubs = (task.children ?? []).filter((c) => c.status !== "done").length;
    if (openSubs) bits.push(`<span class="pill sub-open">${openSubs} 个子任务</span>`);
    if (task.detail) bits.push(`<span class="item" data-act="open-detail" title="有备注">${icon("pencil", 12)}</span>`);
    return bits.join("");
  }

  function taskRowEl(task) {
    const row = U.el(`<div class="task-row${task.status === "done" ? " done" : ""}" data-id="${task.id}" draggable="true">
      <button class="check${task.status === "done" ? " done" : ""}" data-act="toggle" title="完成 / 撤销" aria-label="完成">${icon("check", 12)}</button>
      <div class="task-main">
        <div class="task-title-row">
          <span class="task-title" data-act="rename" tabindex="0">${U.escapeHtml(task.title)}</span>
        </div>
        ${task.detail ? `<div class="task-detail">${U.escapeHtml(task.detail)}</div>` : ""}
        <div class="task-sub">${duePill(task)}${metaBits(task)}</div>
      </div>
      <div class="task-actions">
        <button class="icon-btn${task.starred ? " on" : ""}" data-act="star" title="星标">${icon("star", 15)}</button>
        <button class="icon-btn" data-act="today" title="移到今天">${icon("sun", 15)}</button>
        <button class="icon-btn" data-act="open-detail" title="详情">${icon("arrow", 15)}</button>
        <button class="icon-btn danger" data-act="delete" title="删除">${icon("trash", 15)}</button>
      </div>
    </div>`);
    return row;
  }

  /* --------------------------------------------------------------- groups */

  function groupTasks(tasks) {
    const view = app.store.view;
    if (view === "done") {
      const buckets = new Map();
      for (const t of tasks) {
        const key = t.completed_at ? U.relTime(t.completed_at).replace(/ 前$/, "") : "完成";
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(t);
      }
      return [...buckets];
    }
    if (view === "today") {
      const overdue = tasks.filter((t) => U.dayDiff(t.due) !== null && U.dayDiff(t.due) < 0 && t.status !== "done");
      const rest = tasks.filter((t) => !overdue.includes(t));
      const groups = [];
      if (overdue.length) groups.push([`已逾期 ${overdue.length} 项`, overdue]);
      const timed = rest.filter((t) => t.due?.includes("T")).sort((a, b) => a.due.localeCompare(b.due));
      const undated = rest.filter((t) => !t.due?.includes("T"));
      if (timed.length) groups.push(["今天有时间点", timed]);
      if (undated.length) groups.push(["今天要做", undated]);
      return groups;
    }
    if (["inbox", "next", "someday", "waiting", "all"].includes(view) || app.store.params.list) {
      const buckets = new Map();
      for (const t of tasks) {
        const key = t.list || "收集箱";
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(t);
      }
      return [...buckets];
    }
    return [["任务", tasks]];
  }

  /* ----------------------------------------------------------- list view */

  function renderList(root) {
    const tasks = app.store.tasks;
    const bar = U.el(`<div class="toolbar">
      <button class="chip-toggle" data-act="show-done" aria-pressed="${app.store.prefs.showDoneInToday ? "true" : "false"}">${icon("eye", 14)}显示已完成</button>
      <span class="spacer"></span>
      <select class="select" data-act="sort">
        ${["manual:手动", "due:按截止日", "priority:按优先级", "created:按创建", "updated:按更新"]
          .map((o) => {
            const [v, label] = o.split(":");
            return `<option value="${v}"${v === app.store.prefs.taskSort ? " selected" : ""}>${label}</option>`;
          })
          .join("")}
      </select>
      <button class="chip-toggle" data-act="roll">${icon("repeat", 14)}重算今天</button>
      <button class="chip-toggle" data-act="cleanup">${icon("box", 14)}清理完成项</button>
    </div>`);
    root.append(bar);

    if (!tasks.length) {
      root.append(U.el(emptyHtml()));
      bindToolbar(bar);
      return;
    }

    const list = U.el('<div class="tasklist" role="list"></div>');
    for (const [label, group] of groupTasks(tasks)) {
      list.append(
        U.el(`<div class="group-head"><span>${U.escapeHtml(label)}</span><span class="rule"></span><span class="n">${group.length}</span></div>`)
      );
      for (const task of group) list.append(taskRowEl(task));
      list.append(inlineAddEl(label));
    }
    root.append(list);
    bindToolbar(bar);
    wireListDnd(list);
  }

  function emptyHtml() {
    const copy = {
      today: ["今天没有安排", "在上方快速录入里写一句，比如「明天下午3点评审 !! @工作」，任务会自动带上日期和优先级。"],
      inbox: ["收集箱是空的", "收集箱放还没决定什么时候做的事。想到就记下来，之后再去「今天」安排。"],
      done: ["还没有完成的任务", "勾选任务左侧的圆圈，它就会出现在这里。"],
      board: ["看板上还空着", "把任务拖到不同列，就是在改它的状态。"],
    };
    const [title, hint] = copy[app.store.view] ?? ["这里还没有内容", "用顶部的快速录入添加第一条。"];
    return `<div class="empty-state"><div class="glyph">✦</div><h3>${title}</h3><p>${hint}</p></div>`;
  }

  /** A quiet "+ 添加" affordance that turns into an input in place. */
  function inlineAddEl(groupLabel) {
    const btn = U.el(`<button class="add-row-btn" data-act="inline-add">${icon("plus", 13)} 在这一组添加</button>`);
    btn.dataset.group = groupLabel;
    return btn;
  }

  function openInlineAdd(rowEl, defaults = {}) {
    const wrap = U.el(`<div class="new-task-inline">${icon("plus", 14)}<input placeholder="标题，回车保存 · Esc 取消"><span class="hint muted">支持「明天 !」</span></div>`);
    rowEl.replaceWith(wrap);
    const input = wrap.querySelector("input");
    input.focus();
    const cancel = () => wrap.replaceWith(inlineAddEl(rowEl.dataset.group ?? ""));
    input.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") return cancel();
      if (e.key !== "Enter") return;
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return cancel();
      try {
        await app.mutate.quick(text, defaults);
        U.toast("已添加");
      } catch (err) {
        U.toast(err.message, { error: true });
      }
    });
    input.addEventListener("blur", () => setTimeout(() => input.value.trim() || cancel(), 120));
  }

  function bindToolbar(bar) {
    bar.querySelector('[data-act="show-done"]').addEventListener("click", (e) => {
      app.store.prefs.showDoneInToday = !app.store.prefs.showDoneInToday;
      U.savePrefs(app.store.prefs);
      e.currentTarget.setAttribute("aria-pressed", String(app.store.prefs.showDoneInToday));
      app.loadTasks();
    });
    bar.querySelector('[data-act="sort"]').addEventListener("change", async (e) => {
      app.store.prefs.taskSort = e.target.value;
      U.savePrefs(app.store.prefs);
      await app.loadTasks("task:sort");
    });
    bar.querySelector('[data-act="roll"]').addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      try {
        await app.mutate.roll();
        U.toast("已重新计算「今天」");
      } finally {
        e.currentTarget.disabled = false;
      }
    });
    bar.querySelector('[data-act="cleanup"]').addEventListener("click", async () => {
      const yes = await window.ui?.confirm("清理 7 天前完成的任务？", "删除后无法恢复，但会先做一次备份。");
      if (!yes) return;
      const { removed } = await API.post("/api/tasks/cleanup", { days: 7 });
      await app.loadTasks("task:cleanup");
      U.toast(removed ? `清理了 ${removed} 项` : "没有需要清理的");
    });
  }

  /* ------------------------------------------------------------ dnd (list) */

  let dragId = null;

  function wireListDnd(list) {
    list.addEventListener("dragstart", (e) => {
      const row = e.target.closest(".task-row");
      if (!row) return;
      dragId = row.dataset.id;
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragId);
    });
    list.addEventListener("dragend", () => {
      dragId = null;
      list.querySelectorAll(".dragging, .drop-before").forEach((n) => n.classList.remove("dragging", "drop-before"));
    });
    list.addEventListener("dragover", (e) => {
      const row = e.target.closest(".task-row");
      if (!row || row.dataset.id === dragId) return;
      e.preventDefault();
      list.querySelectorAll(".drop-before").forEach((n) => n.classList.remove("drop-before"));
      row.classList.add("drop-before");
    });
    list.addEventListener("drop", async (e) => {
      const row = e.target.closest(".task-row");
      if (!row || !dragId) return;
      e.preventDefault();
      const targetId = row.dataset.id;
      const ids = app.store.tasks.map((t) => t.id).filter((id) => id !== dragId);
      const at = ids.indexOf(targetId);
      ids.splice(at < 0 ? ids.length : at, 0, dragId);
      list.querySelectorAll(".drop-before").forEach((n) => n.classList.remove("drop-before"));
      await app.mutate.reorder(ids);
      await app.loadTasks("task:reorder");
      dragId = null;
    });
  }

  window.TasksUI = { taskRowEl, renderList, openInlineAdd, duePill, metaBits };

})();
