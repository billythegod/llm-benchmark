(function () {
  /* 任务详情抽屉 + 看板视图 + 通用确认框。 */

  const { icon } = window.Icons;

  /* ---------------------------------------------------------- confirm modal */

  function confirmDialog(title, message, { danger = false, okLabel = "确定" } = {}) {
    return new Promise((resolve) => {
      const box = U.el(`<div class="drawer" id="confirmBox">
        <div class="drawer-scrim" data-close></div>
        <div class="drawer-panel" style="width:min(420px,100%);justify-content:center" role="dialog" aria-modal="true">
          <div class="dw-body" style="gap:12px">
            <h2 style="font-size:16px;color:var(--ink);margin:0">${U.escapeHtml(title)}</h2>
            <p class="muted" style="margin:0;font-size:13px">${U.escapeHtml(message ?? "")}</p>
            <div class="btn-row" style="margin-top:8px;justify-content:flex-end">
              <button class="btn" data-no>取消</button>
              <button class="btn ${danger ? "danger" : "primary"}" data-yes>${okLabel}</button>
            </div>
          </div>
        </div>
      </div>`);
      document.body.append(box);
      const done = (value) => {
        box.remove();
        document.removeEventListener("keydown", onKey);
        resolve(value);
      };
      box.querySelector("[data-yes]").addEventListener("click", () => done(true));
      box.querySelector("[data-no]").addEventListener("click", () => done(false));
      box.querySelector("[data-close]").addEventListener("click", () => done(false));
      const onKey = (e) => {
        if (e.key === "Escape") done(false);
        if (e.key === "Enter") done(true);
      };
      document.addEventListener("keydown", onKey);
      box.querySelector("[data-yes]").focus();
    });
  }

  function promptDialog(title, value = "", placeholder = "") {
    return new Promise((resolve) => {
      const box = U.el(`<div class="drawer" style="z-index:70">
        <div class="drawer-scrim" data-close></div>
        <div class="drawer-panel" style="width:min(420px,100%);justify-content:center">
          <div class="dw-body" style="gap:10px">
            <h2 style="font-size:15px;color:var(--ink);margin:0">${U.escapeHtml(title)}</h2>
            <input type="text" placeholder="${U.escapeHtml(placeholder)}" value="${U.escapeHtml(value)}">
            <div class="btn-row" style="justify-content:flex-end">
              <button class="btn" data-no>取消</button><button class="btn primary" data-ok>确定</button>
            </div>
          </div>
        </div>
      </div>`);
      document.body.append(box);
      const input = box.querySelector("input");
      const done = (v) => {
        box.remove();
        document.removeEventListener("keydown", onKey);
        resolve(v);
      };
      input.focus();
      input.select();
      box.querySelector("[data-ok]").addEventListener("click", () => done(input.value.trim() || null));
      box.querySelector("[data-no]").addEventListener("click", () => done(null));
      box.querySelector("[data-close]").addEventListener("click", () => done(null));
      const onKey = (e) => {
        if (e.key === "Escape") done(null);
        if (e.key === "Enter") done(input.value.trim() || null);
      };
      document.addEventListener("keydown", onKey);
    });
  }

  /* --------------------------------------------------------------- drawer */

  const drawer = {
    el: null,
    taskId: null,
    task: null,

    async open(id) {
      const { task } = await API.tasks.get(id);
      this.taskId = id;
      this.task = task;
      const host = document.getElementById("drawer");
      host.hidden = false;
      host.querySelector("#drawerPanel").replaceChildren(this.render());
      this.wire();
    },

    close() {
      const host = document.getElementById("drawer");
      host.hidden = true;
      host.querySelector("#drawerPanel").replaceChildren();
      this.taskId = null;
    },

    render() {
      const t = this.task;
      const panel = U.frag(`<div class="dw-head">
          <h2>任务详情</h2>
          <button class="icon-btn" data-act="close" title="关闭">${icon("x", 16)}</button>
        </div>
        <div class="dw-body">
          <div class="field"><label>标题</label>
            <input type="text" data-f="title" value="${U.escapeHtml(t.title)}"></div>

          <div class="field"><label>备注</label>
            <textarea data-f="detail" placeholder="补充背景、链接、要点…">${U.escapeHtml(t.detail ?? "")}</textarea></div>

          <div class="field-row">
            <div class="field"><label>清单</label>
              <input type="text" list="listOptions" data-f="list" value="${U.escapeHtml(t.list)}">
              <datalist id="listOptions">${app.store.meta.lists.map((l) => `<option value="${U.escapeHtml(l.name)}">`).join("")}</datalist></div>
            <div class="field"><label>状态</label>
              <div class="seg" data-f="status">
                ${Object.entries(U.STATUS_META)
                  .map(
                    ([k, v]) =>
                      `<button data-status="${k}" aria-pressed="${t.status === k}" title="${v.label}">${v.label}</button>`
                  )
                  .join("")}
              </div></div>
          </div>

          <div class="field-row">
            <div class="field"><label>截止日</label>
              <div style="display:flex;gap:6px">
                <input type="date" data-f="dueDate" value="${(t.due ?? "").slice(0, 10)}">
                <input type="time" data-f="dueTime" value="${(t.due ?? "").slice(11, 16)}" style="width:110px">
              </div>
              <div class="field-help">留空 = 无截止日</div></div>
            <div class="field"><label>优先级</label>
              <div class="seg" data-f="priority">
                ${[1, 2, 3].map((p) => `<button data-p="${p}" aria-pressed="${(t.priority || 0) === p}">${["", "低", "中", "高"][p]}</button>`).join("")}
                <button data-p="0" aria-pressed="${!t.priority}">无</button>
              </div></div>
          </div>

          <div class="field"><label>重复</label>
            <div class="seg" data-f="repeat">
              ${[["", "不重复"], ["daily", "每天"], ["weekdays", "工作日"], ["weekly", "每周"], ["monthly", "每月"]]
                .map(([v, label]) => `<button data-repeat="${v}" aria-pressed="${(t.repeat?.unit ?? "") === v}">${label}</button>`)
                .join("")}
            </div>
            <div class="field-help">${t.repeat ? `当前：${U.repeatLabel(t.repeat)} · 完成后自动顺延` : "选一种，之后每次完成都会顺延到下一轮"}</div>
          </div>

          <div class="field"><label>标签</label>
            <div style="display:flex;flex-wrap:wrap;gap:6px" data-f="tags">
              ${app.store.meta.tags
                .map(
                  (tag) =>
                    `<button class="chip-toggle" data-tag="${tag.id}" aria-pressed="${(t.tag_ids ?? []).includes(tag.id)}"
                       style="${(t.tag_ids ?? []).includes(tag.id) ? `border-color:${tag.color};color:${tag.color}` : ""}">#${U.escapeHtml(tag.name)}</button>`
                )
                .join("") || '<span class="field-help">还没有标签，侧栏「标签」旁可以新建</span>'}
            </div></div>

          <div class="field"><label>预估用时（分钟）</label>
            <input type="number" min="0" max="1440" step="5" data-f="estimated" value="${t.estimated_min ?? ""}" style="width:120px"></div>

          <div class="btn-row">
            <button class="btn primary" data-act="save">保存</button>
            <button class="btn" data-act="toggle-done">${t.status === "done" ? "标记未完成" : "标记完成"}</button>
            <button class="btn${t.starred ? " primary" : ""}" data-act="star">${icon("star", 14)}${t.starred ? "已星标" : "星标"}</button>
            <span style="flex:1"></span>
            <button class="btn danger" data-act="delete">${icon("trash", 14)}删除</button>
          </div>

          <div class="dw-sub">
            <h3>子任务 ${(t.children ?? []).length ? `（${(t.children ?? []).filter((c) => c.status !== "done").length} 未完成）` : ""}</h3>
            <div data-f="children">
              ${(t.children ?? [])
                .map(
                  (c) => `<div class="sub-item" data-id="${c.id}">
                    <button class="check${c.status === "done" ? " done" : ""}" data-act="sub-toggle">${icon("check", 12)}</button>
                    <span class="task-title" style="${c.status === "done" ? "color:var(--faint);text-decoration:line-through" : ""}">${U.escapeHtml(c.title)}</span>
                    <span style="flex:1"></span>
                    <button class="icon-btn danger" data-act="sub-del" title="删除">${icon("x", 14)}</button>
                  </div>`
                )
                .join("")}
            </div>
            <div style="display:flex;gap:6px;margin-top:8px">
              <input type="text" data-f="new-child" placeholder="添加子任务，回车确认" style="flex:1;padding:7px 9px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--panel)">
              <button class="btn small" data-act="add-child">添加</button>
            </div>
          </div>

          <div class="dw-sub muted" style="font-size:11.5px;display:flex;gap:14px;flex-wrap:wrap">
            <span>创建 ${new Date(t.created_at).toLocaleDateString("zh-CN")} ${new Date(t.created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span>
            <span>更新 ${U.relTime(t.updated_at)}前</span>
            ${t.completed_at ? `<span>完成 ${U.relTime(t.completed_at)}前</span>` : ""}
          </div>
        </div>`);
      return panel;
    },

    collect() {
      const panel = document.getElementById("drawerPanel");
      const q = (sel) => panel.querySelector(sel);
      const date = q('[data-f="dueDate"]').value;
      const time = q('[data-f="dueTime"]').value;
      const due = date ? `${date}${time ? `T${time}` : ""}` : null;
      const tags = [...panel.querySelectorAll("[data-f='tags'] .chip-toggle[aria-pressed='true']")].map((b) => b.dataset.tag);
      const repeatBtn = panel.querySelector("[data-f='repeat'] [aria-pressed='true']");
      const unit = repeatBtn?.dataset.repeat;
      return {
        title: q('[data-f="title"]').value.trim(),
        detail: q('[data-f="detail"]').value,
        list: q('[data-f="list"]').value.trim() || "收集箱",
        status: panel.querySelector("[data-f='status'] [aria-pressed='true']")?.dataset.status ?? this.task.status,
        priority: Number(panel.querySelector("[data-f='priority'] [aria-pressed='true']")?.dataset.p ?? 0),
        due,
        tag_ids: tags,
        repeat: unit ? this.task.repeat?.unit === unit ? this.task.repeat : { unit } : null,
        estimated_min: q('[data-f="estimated"]').value === "" ? null : Number(q('[data-f="estimated"]').value),
      };
    },

    /** Saves, then repaints. Must be awaited: callers close the drawer right
     *  after, and an un-awaited reopen would silently pop it back open. */
    async save() {
      const draft = this.collect();
      if (!draft.title) return U.toast("标题不能为空", { error: true });
      try {
        const task = await app.mutate.update(this.taskId, draft, { silent: true });
        this.task = { ...task, children: this.task.children };
        U.toast("已保存");
        await app.refreshMeta();
        await this.reopen();
      } catch (err) {
        U.toast(err.message, { error: true });
      }
    },

    async reopen() {
      const id = this.taskId;
      if (id) await this.open(id);
    },

    wire() {
      const panel = document.getElementById("drawerPanel");
      const segPick = (containerSel, attr) => {
        panel.querySelectorAll(`${containerSel} button`).forEach((btn) =>
          btn.addEventListener("click", () => {
            panel.querySelectorAll(`${containerSel} button`).forEach((b) => b.setAttribute("aria-pressed", "false"));
            btn.setAttribute("aria-pressed", "true");
            if (attr === "status" || attr === "priority") this.autoSave();
          })
        );
      };
      segPick("[data-f='status']");
      segPick("[data-f='priority']");
      segPick("[data-f='repeat']");
      panel.querySelectorAll("[data-f='tags'] .chip-toggle").forEach((btn) =>
        btn.addEventListener("click", () => {
          btn.setAttribute("aria-pressed", btn.getAttribute("aria-pressed") === "true" ? "false" : "true");
          this.autoSave();
        })
      );

      panel.querySelector('[data-act="close"]').addEventListener("click", () => this.close());
      panel.querySelector('[data-act="save"]').addEventListener("click", () => this.save());
      panel.querySelector('[data-act="toggle-done"]').addEventListener("click", async () => {
        await app.mutate.complete(this.taskId, this.task.status !== "done");
        await this.reopen();
      });
      panel.querySelector('[data-act="star"]').addEventListener("click", async () => {
        await app.mutate.update(this.taskId, { starred: !this.task.starred });
        await this.reopen();
      });
      panel.querySelector('[data-act="delete"]').addEventListener("click", async () => {
        const yes = await confirmDialog("删除这个任务？", "包含它的子任务；删除后可以用提示条上的「撤销」找回。", {
          danger: true,
          okLabel: "删除",
        });
        if (!yes) return;
        const undo = await app.mutate.remove(this.taskId);
        this.close();
        U.toast("已删除", { action: { label: "撤销", run: undo } });
      });

      const childInput = panel.querySelector('[data-f="new-child"]');
      const addChild = async () => {
        const text = childInput.value.trim();
        if (!text) return;
        childInput.value = "";
        await API.tasks.create({ title: text, parent_id: this.taskId, list: this.task.list, status: this.task.status });
        await app.loadTasks("task:child");
        await this.reopen();
      };
      panel.querySelector('[data-act="add-child"]').addEventListener("click", addChild);
      childInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") addChild();
      });

      panel.querySelectorAll("[data-f='children'] .sub-item").forEach((item) => {
        const id = item.dataset.id;
        item.querySelector('[data-act="sub-toggle"]').addEventListener("click", async () => {
          const done = item.querySelector(".task-title").style.textDecoration === "line-through";
          await app.mutate.complete(id, !done);
          await this.reopen();
        });
        item.querySelector('[data-act="sub-del"]').addEventListener("click", async () => {
          await app.mutate.remove(id);
          await this.reopen();
        });
      });

      // Debounced autosave for the text fields so nothing typed is lost.
      const autosize = U.debounce(() => this.autoSave(), 900);
      ["title", "detail", "list", "estimated", "dueDate", "dueTime"].forEach((f) => {
        const input = panel.querySelector(`[data-f="${f}"]`);
        input?.addEventListener("input", autosize);
        input?.addEventListener("change", () => this.autoSave());
      });
    },

    async autoSave() {
      const draft = this.collect();
      if (!draft.title) return;
      try {
        await app.mutate.update(this.taskId, draft, { silent: true });
      } catch (err) {
        U.toast(err.message, { error: true });
      }
    },
  };

  /* ----------------------------------------------------------- board view */

  const BOARD_COLUMNS = [
    { status: "inbox", label: "收集箱" },
    { status: "today", label: "今天" },
    { status: "next", label: "下一步" },
    { status: "waiting", label: "等待中" },
    { status: "someday", label: "将来某日" },
    { status: "done", label: "已完成" },
  ];

  function boardCard(task) {
    return `<div class="board-card" data-id="${task.id}" draggable="true">
      <div class="bc-title">
        <button class="check${task.status === "done" ? " done" : ""}" data-act="toggle">${icon("check", 12)}</button>
        <span>${U.escapeHtml(task.title)}</span>
      </div>
      <div class="bc-meta">${window.TasksUI.duePill(task)}${task.starred ? `<span class="pill">★</span>` : ""}${(task.tags ?? []).slice(0, 2).map((tg) => `<span class="pill tag" style="color:${tg.color};border-color:${tg.color}66">#${U.escapeHtml(tg.name)}</span>`).join("")}</div>
    </div>`;
  }

  function renderBoard(root) {
    const tasks = app.store.tasks;
    const board = U.el('<div class="board"></div>');
    for (const col of BOARD_COLUMNS) {
      const items = tasks.filter((t) => (t.status === "done" ? col.status === "done" : t.status === col.status));
      const column = U.el(`<div class="board-col" data-status="${col.status}">
        <div class="board-head"><span class="dot" style="background:${U.STATUS_META[col.status].color}"></span>
          <span>${col.label}</span><span class="n">${items.length}</span></div>
        ${items.map(boardCard).join("")}
        <button class="board-add" data-act="board-add">${icon("plus", 12)} 添加</button>
      </div>`);
      board.append(column);
    }
    root.append(board);

    board.addEventListener("dragstart", (e) => {
      const card = e.target.closest(".board-card");
      if (!card) return;
      card.classList.add("dragging");
      e.dataTransfer.setData("text/plain", card.dataset.id);
      e.dataTransfer.effectAllowed = "move";
    });
    board.addEventListener("dragend", (e) => e.target.closest(".board-card")?.classList.remove("dragging"));
    board.addEventListener("dragover", (e) => {
      const col = e.target.closest(".board-col");
      if (!col) return;
      e.preventDefault();
      board.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
      col.classList.add("over");
    });
    board.addEventListener("dragleave", (e) => e.target.closest(".board-col")?.classList.remove("over"));
    board.addEventListener("drop", async (e) => {
      const col = e.target.closest(".board-col");
      const id = e.dataTransfer.getData("text/plain");
      if (!col || !id) return;
      e.preventDefault();
      board.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
      const to = col.dataset.status;
      const task = app.store.tasks.find((t) => t.id === id);
      if (!task || task.status === to) return;
      await app.mutate.move([id], { status: to });
      U.toast(`已移到「${U.STATUS_META[to].label}」`);
    });

    board.querySelectorAll(".board-card").forEach((card) =>
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-act]")) return;
        drawer.open(card.dataset.id);
      })
    );
    board.querySelectorAll("[data-act='board-add']").forEach((btn) =>
      btn.addEventListener("click", () => {
        const status = btn.closest(".board-col").dataset.status;
        openBoardAdd(btn, status);
      })
    );
  }

  function openBoardAdd(btn, status) {
    const input = U.el(`<input type="text" placeholder="标题，回车保存" style="padding:7px 9px;border:1px solid var(--accent);border-radius:var(--radius-sm);background:var(--panel);width:100%">`);
    btn.replaceWith(input);
    input.focus();
    const restore = () => {
      const again = U.el(`<button class="board-add" data-act="board-add">${icon("plus", 12)} 添加</button>`);
      again.addEventListener("click", () => openBoardAdd(again, status));
      input.replaceWith(again);
    };
    input.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") return restore();
      if (e.key !== "Enter") return;
      const text = input.value.trim();
      if (!text) return restore();
      try {
        await app.mutate.quick(text, { status });
        input.value = "";
        U.toast("已添加");
      } catch (err) {
        U.toast(err.message, { error: true });
      }
    });
    input.addEventListener("blur", () => setTimeout(() => input.value.trim() || restore(), 150));
  }

  window.Drawer = drawer;
  window.Board = { render: renderBoard, BOARD_COLUMNS };
  window.ui = { confirm: confirmDialog, prompt: promptDialog };

})();
