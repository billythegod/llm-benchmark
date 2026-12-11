(function () {
  /* 笔记界面：左侧列表 + 右侧 Markdown 编辑器。
   * 编辑自动保存（停手 800ms），保存前旧内容进历史版本，可随时回滚。 */

  const { icon } = window.Icons;

  const notes = {
    view: "write",
    dirty: false,
    saveTimer: null,
    filter: "",
    versions: [],

    scheduleSave() {
      clearTimeout(this.saveTimer);
      this.dirty = true;
      this.setStatus("编辑中…", "saving");
      this.saveTimer = setTimeout(() => this.flush(), 800);
    },

    async flush() {
      if (!this.dirty || !app.store.currentNote) return;
      this.dirty = false;
      clearTimeout(this.saveTimer);
      const note = app.store.currentNote;
      const title = document.querySelector('[data-nf="title"]')?.value.trim() || "未命名笔记";
      const body = document.querySelector('[data-nf="body"]')?.value ?? note.body;
      try {
        const saved = await API.notes.update(note.id, { title, body });
        app.store.currentNote = { ...app.store.currentNote, ...saved.note };
        const i = app.store.notes.notes.findIndex((n) => n.id === note.id);
        if (i >= 0) app.store.notes.notes[i] = { ...app.store.notes.notes[i], ...saved.note };
        this.setStatus(`已保存 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`);
      } catch (err) {
        this.setStatus("保存失败", "saving");
        U.toast(err.message, { error: true });
      }
    },

    setStatus(text, kind = "") {
      const el = document.querySelector(".ne-status");
      if (!el) return;
      el.textContent = text;
      el.className = `ne-status ${kind}`;
    },

    filtered() {
      const q = this.filter.trim().toLowerCase();
      if (!q) return app.store.notes.notes;
      return app.store.notes.notes.filter(
        (n) => (n.title || "").toLowerCase().includes(q) || (n.summary || "").toLowerCase().includes(q)
      );
    },

    render(root) {
      const listPane = U.el(`<div class="note-list-pane">
        <div class="nl-head">
          <input type="search" placeholder="筛选笔记" value="${U.escapeHtml(this.filter)}">
          <button class="mini-btn" data-act="new" title="新建笔记">${icon("plus", 15)}</button>
        </div>
        <div class="nl-items"></div>
      </div>`);

      const items = listPane.querySelector(".nl-items");
      const current = app.store.notes.notes.filter((n) => n.id === app.store.currentNote?.id);
      for (const note of [...current, ...this.filtered().filter((n) => n.id !== app.store.currentNote?.id)]) {
        const card = U.el(`<button class="note-card" data-id="${note.id}" ${note.id === app.store.currentNote?.id ? 'aria-current="true"' : ""}>
          <span class="nc-title">${note.pinned ? '<span class="pin">●</span>' : ""}${U.escapeHtml(note.title)}</span>
          <span class="nc-sum">${U.escapeHtml(note.summary || "空白笔记")}</span>
          <span class="nc-meta"><span>${U.escapeHtml(note.folder)}</span><span>${U.relTime(note.updated_at)}前</span><span>${note.words} 字</span></span>
        </button>`);
        card.addEventListener("click", () => this.openNote(note.id));
        items.append(card);
      }
      if (!items.children.length) {
        items.append(
          U.el(`<div class="empty-state" style="padding:32px 12px"><div class="glyph">✎</div><h3>${this.filter ? "没匹配到" : "还没有笔记"}</h3><p>${this.filter ? "换个词试试" : "点上面的 + 新建，或按 ⌘⇧N"}</p></div>`)
        );
      }

      listPane.querySelector("input").addEventListener("input", (e) => {
        this.filter = e.target.value;
        this.renderItemsOnly(items);
      });
      listPane.querySelector('[data-act="new"]').addEventListener("click", () => this.create());

      const editorPane = this.renderEditor();
      root.replaceChildren(U.el('<div class="note-layout"></div>'));
      root.firstChild.append(listPane, editorPane);
      if (!app.store.currentNote) editorPane.querySelector(".ne-body")?.replaceChildren();
    },

    renderItemsOnly(items) {
      items.replaceChildren();
      const list = this.filtered();
      for (const note of list) {
        const card = U.el(`<button class="note-card" data-id="${note.id}" ${note.id === app.store.currentNote?.id ? 'aria-current="true"' : ""}>
          <span class="nc-title">${note.pinned ? '<span class="pin">●</span>' : ""}${U.escapeHtml(note.title)}</span>
          <span class="nc-sum">${U.escapeHtml(note.summary || "空白笔记")}</span>
          <span class="nc-meta"><span>${U.escapeHtml(note.folder)}</span><span>${U.relTime(note.updated_at)}前</span><span>${note.words} 字</span></span>
        </button>`);
        card.addEventListener("click", () => this.openNote(note.id));
        items.append(card);
      }
    },

    renderEditor() {
      const note = app.store.currentNote;
      if (!note) {
        return U.el(`<div class="note-editor-pane"><div class="empty-state"><div class="glyph">✎</div>
          <h3>选一篇笔记，或者新建一篇</h3><p>左侧列表按更新时间排列。笔记支持 Markdown，边写边自动保存。</p>
          <div class="btn-row" style="margin-top:12px"><button class="btn primary" data-act="new-empty">新建笔记</button></div>
          </div></div>`);
      }

      const CODETICK = String.fromCharCode(96);
      const pane = U.el(`<div class="note-editor-pane">
        <div class="ne-head">
          <button class="icon-btn" data-act="back" title="返回列表">${icon("arrow", 16)}</button>
          <input class="ne-title" data-nf="title" value="${U.escapeHtml(note.title)}" placeholder="笔记标题">
          <span class="ne-status">已保存</span>
          <button class="icon-btn${note.pinned ? " on" : ""}" data-act="pin" title="置顶">${icon("star", 16)}</button>
          <button class="icon-btn" data-act="history" title="历史版本">${icon("history", 16)}</button>
          <button class="icon-btn" data-act="folder" title="移动到其他分类">${icon("box", 16)}</button>
          <button class="icon-btn" data-act="archive" title="${note.archived ? "取消归档" : "归档"}">${icon(note.archived ? "upload" : "download", 16)}</button>
          <button class="icon-btn danger" data-act="delete" title="删除">${icon("trash", 16)}</button>
        </div>
        <div class="ne-tools">
          <button class="tool-btn" data-md="**" title="加粗 ⌘B"><b>B</b></button>
          <button class="tool-btn" data-md="*" title="斜体 ⌘I"><i>I</i></button>
          <button class="tool-btn" data-md="~~" title="删除线"><s>S</s></button>
          <button class="tool-btn" data-md="${CODETICK}" title="行内代码">&lt;/&gt;</button>
          <span class="sep"></span>
          <button class="tool-btn" data-block="# " title="一级标题">H1</button>
          <button class="tool-btn" data-block="## " title="二级标题">H2</button>
          <button class="tool-btn" data-block="- " title="无序列表">•</button>
          <button class="tool-btn" data-block="- [ ] " title="任务项">☐</button>
          <button class="tool-btn" data-block="> " title="引用">❝</button>
          <button class="tool-btn" data-wrap="codeblock" title="代码块">{ }</button>
          <button class="tool-btn" data-wrap="table" title="插入表格">▦</button>
          <button class="tool-btn" data-wrap="link" title="插入链接 ⌘K">🔗</button>
          <span class="spacer" style="flex:1"></span>
          <div class="seg" data-act="mode">
            ${[["write", "编辑"], ["preview", "预览"], ["split", "分屏"]]
              .map(([v, l]) => `<button data-mode="${v}" aria-pressed="${this.view === v}">${l}</button>`)
              .join("")}
          </div>
          <button class="tool-btn" data-act="copy" title="复制全文">⧉</button>
        </div>
        <div class="ne-body ${this.view === "split" ? "split" : ""}" data-mode="${this.view}">
          <textarea class="md-input" data-nf="body" placeholder="用 Markdown 写点什么…" spellcheck="false"
            style="${this.view === "preview" ? "display:none" : ""}">${U.escapeHtml(note.body ?? "")}</textarea>
          <div class="md md-preview" style="${this.view === "write" ? "display:none" : ""}">${Markdown.render(note.body ?? "")}</div>
        </div>
      </div>`);

      const input = pane.querySelector('[data-nf="body"]');
      const preview = pane.querySelector(".md-preview");
      const titleInput = pane.querySelector('[data-nf="title"]');

      input.addEventListener("input", () => {
        this.scheduleSave();
        if (this.view === "split") preview.innerHTML = Markdown.render(input.value);
      });
      // Tab indents instead of leaving the field; two spaces keeps markdown tidy.
      input.addEventListener("keydown", (e) => {
        if (e.key === "Tab") {
          e.preventDefault();
          const { selectionStart: s, selectionEnd: e2 } = input;
          input.setRangeText("  ", s, e2, "end");
          this.scheduleSave();
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          this.flush().then(() => U.toast("已保存"));
        }
        if ((e.metaKey || e.ctrlKey) && ["b", "i"].includes(e.key.toLowerCase())) {
          e.preventDefault();
          this.wrap(e.key.toLowerCase() === "b" ? "**" : "*");
        }
      });
      titleInput.addEventListener("input", () => this.scheduleSave());

      pane.querySelectorAll("[data-md]").forEach((btn) =>
        btn.addEventListener("click", () => this.wrap(btn.dataset.md))
      );
      pane.querySelectorAll("[data-block]").forEach((btn) =>
        btn.addEventListener("click", () => this.prefixLine(btn.dataset.block))
      );
      pane.querySelectorAll("[data-wrap]").forEach((btn) =>
        btn.addEventListener("click", () => {
          if (btn.dataset.wrap === "codeblock") this.insert("\n```text\n", "\n```\n");
          if (btn.dataset.wrap === "table")
            this.insert("\n| 列 A | 列 B |\n| --- | --- |\n|  |  |\n", "");
          if (btn.dataset.wrap === "link") this.insert("[", "](https://)");
        })
      );
      pane.querySelectorAll("[data-act='mode'] button").forEach((btn) =>
        btn.addEventListener("click", () => {
          this.view = btn.dataset.mode;
          app.store.prefs.noteView = this.view;
          U.savePrefs(app.store.prefs);
          this.flushSync();
          app.emit("notes:redraw");
        })
      );
      pane.querySelector('[data-act="copy"]')?.addEventListener("click", async () => {
        await navigator.clipboard.writeText(`${titleInput.value}\n\n${input.value}`);
        U.toast("已复制到剪贴板");
      });
      pane.querySelector('[data-act="back"]').addEventListener("click", () => {
        app.store.currentNote = null;
        app.emit("notes:list");
      });
      pane.querySelector('[data-act="pin"]').addEventListener("click", async () => {
        await this.flush();
        const { note } = await API.notes.update(note.id, { pinned: !app.store.currentNote.pinned });
        app.store.currentNote = { ...app.store.currentNote, ...note };
        app.emit("notes:save");
      });
      pane.querySelector('[data-act="folder"]').addEventListener("click", async () => {
        const folders = app.store.notes.folders.map((f) => f.folder);
        const name = await window.ui.prompt(
          `移动到分类（现有：${folders.join("、") || "无"}）`,
          app.store.currentNote.folder,
          "新分类名"
        );
        if (!name) return;
        await this.flush();
        const { note } = await API.notes.update(note.id, { folder: name });
        app.store.currentNote = { ...app.store.currentNote, ...note };
        await app.noteStore.load(app.store.notesParams);
      });
      pane.querySelector('[data-act="archive"]').addEventListener("click", async () => {
        await this.flush();
        const toArchive = !app.store.currentNote.archived;
        await API.notes.update(note.id, { archived: toArchive });
        app.store.currentNote = null;
        U.toast(toArchive ? "已归档，可在侧栏「已归档」找回" : "已取消归档");
        await app.noteStore.load(app.store.notesParams);
      });
      pane.querySelector('[data-act="delete"]').addEventListener("click", async () => {
        const yes = await window.ui.confirm("删除这篇笔记？", "删除前会先保存一次备份；也可以在「设置与数据」里从历史版本恢复。", {
          danger: true,
          okLabel: "删除",
        });
        if (!yes) return;
        await API.notes.remove(note.id);
        app.store.currentNote = null;
        await app.noteStore.load(app.store.notesParams);
        U.toast("已删除");
      });
      pane.querySelector('[data-act="history"]').addEventListener("click", () => this.showHistory(note.id));
      pane.querySelector('[data-act="new-empty"]')?.addEventListener("click", () => this.create());

      if (this.view === "preview") preview.innerHTML = Markdown.render(input.value);
      return pane;
    },

    flushSync() {
      clearTimeout(this.saveTimer);
      if (this.dirty) this.flush();
    },

    async openNote(id) {
      this.flushSync();
      await app.noteStore.open(id);
      app.emit("notes:open");
    },

    async create(seed = {}) {
      const note = await app.noteStore.create({
        title: seed.title ?? "未命名笔记",
        body: seed.body ?? "",
        folder: seed.folder ?? "笔记",
      });
      await app.noteStore.open(note.id);
      app.navigate("notes");
      setTimeout(() => document.querySelector('[data-nf="title"]')?.select(), 30);
      return note;
    },

    wrap(token) {
      const input = document.querySelector('[data-nf="body"]');
      if (!input) return;
      const s = input.selectionStart;
      const e = input.selectionEnd;
      const sel = input.value.slice(s, e) || "文字";
      input.setRangeText(`${token}${sel}${token}`, s, e, "select");
      input.focus();
      this.scheduleSave();
    },

    prefixLine(prefix) {
      const input = document.querySelector('[data-nf="body"]');
      if (!input) return;
      const s = input.selectionStart;
      const lineStart = input.value.lastIndexOf("\n", s - 1) + 1;
      input.setRangeText(prefix, lineStart, lineStart, "end");
      input.focus();
      this.scheduleSave();
    },

    insert(before, after) {
      const input = document.querySelector('[data-nf="body"]');
      if (!input) return;
      const s = input.selectionStart;
      const e = input.selectionEnd;
      const sel = input.value.slice(s, e);
      input.setRangeText(`${before}${sel}${after}`, s, e, "end");
      input.focus();
      this.scheduleSave();
    },

    async showHistory(id) {
      const host = document.getElementById("drawer");
      const panel = document.getElementById("drawerPanel");
      const { versions } = await API.notes.versions(id);
      this.versions = versions;
      host.hidden = false;
      panel.replaceChildren(
        U.frag(`<div class="dw-head"><h2>历史版本</h2>
          <button class="icon-btn" data-act="close">${icon("x", 16)}</button></div>
          <div class="dw-body" style="gap:8px">
            <p class="muted" style="margin:0;font-size:12.5px">每次内容有变化前的存档，最近 ${versions.length} 个。点「恢复」会把当前内容也存成版本。</p>
            ${versions.length
              ? versions
                  .map(
                    (v) => `<div class="panel" style="padding:11px 13px">
                      <div style="display:flex;align-items:center;gap:8px">
                        <b style="font-size:13px">${U.escapeHtml(v.title)}</b>
                        <span class="muted" style="font-size:11.5px">${new Date(v.saved_at).toLocaleString("zh-CN")}</span>
                        <span style="flex:1"></span>
                        <button class="btn small" data-view-v="${v.id}">查看</button>
                        <button class="btn small primary" data-restore="${v.id}">恢复</button>
                      </div>
                      <pre class="mono" data-vbody="${v.id}" style="display:none;margin:8px 0 0;max-height:200px;overflow:auto;white-space:pre-wrap;background:var(--bg-sunken);padding:8px;border-radius:6px">${U.escapeHtml((v.body ?? "").slice(0, 1200))}</pre>
                    </div>`
                  )
                  .join("")
              : '<div class="empty-state"><div class="glyph">◷</div><h3>还没有历史版本</h3><p>编辑并保存几次之后，这里就会出现可回滚的存档。</p></div>'}
          </div>`)
      );
      panel.querySelector('[data-act="close"]').addEventListener("click", () => {
        host.hidden = true;
        panel.replaceChildren();
      });
      panel.querySelectorAll("[data-view-v]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const pre = panel.querySelector(`[data-vbody="${btn.dataset.viewV}"]`);
          pre.style.display = pre.style.display === "none" ? "block" : "none";
          btn.textContent = pre.style.display === "none" ? "查看" : "收起";
        })
      );
      panel.querySelectorAll("[data-restore]").forEach((btn) =>
        btn.addEventListener("click", async () => {
          const yes = await window.ui.confirm("恢复这个版本？", "当前内容会先自动存成一个版本，所以还能再换回来。");
          if (!yes) return;
          await API.notes.restore(id, btn.dataset.restore);
          host.hidden = true;
          panel.replaceChildren();
          await this.openNote(id);
          U.toast("已恢复");
        })
      );
    },
  };

  window.NotesUI = notes;

})();
