(function () {
  /* 设置与数据：外观偏好、主题、快捷键、备份、导入导出、只读 SQL 控制台。 */

  const { icon } = window.Icons;

  function setRow(title, hint, controlHtml) {
    return `<div class="set-row"><div class="txt"><b>${title}</b><span>${hint}</span></div><div class="ctrl">${controlHtml}</div></div>`;
  }

  async function renderSettings(root) {
    const [stats, serverSettings, backups] = await Promise.all([
      API.settings.stats(),
      API.settings.get(),
      API.settings.backups(),
    ]);
    const prefs = app.store.prefs;

    const kb = (k) => `<kbd class="mono" style="padding:2px 6px;border:1px solid var(--line);border-radius:5px">${k}</kbd>`;
    const mb = navigator.platform.toLowerCase().includes("mac") ? "⌘" : "Ctrl";

    const wrap = U.el(`<div class="settings">
      <div class="panel">
        <h3>外观</h3>
        ${setRow("主题", "浅色、深色，或跟随系统。", `<div class="seg" data-pref="theme">
          ${[["auto", "跟随系统"], ["light", "浅色"], ["dark", "深色"]]
            .map(([v, l]) => `<button data-v="${v}" aria-pressed="${prefs.theme === v}">${l}</button>`)
            .join("")}</div>`)}
        ${setRow("笔记字号", "编辑器与预览的字号。", `<input type="range" min="12" max="19" step="1" data-pref-range="editorFontSize" value="${prefs.editorFontSize}">
          <span class="mono muted" data-fontsize-out>${prefs.editorFontSize}px</span>`)}
        ${setRow("任务排序", "决定列表默认排序方式，也可在列表工具条临时改。", `<select class="select" data-pref-select="taskSort">
          ${["manual:手动拖拽", "due:按截止日", "priority:按优先级", "created:按创建时间", "updated:按更新时间"]
            .map((o) => { const [v, l] = o.split(":"); return `<option value="${v}"${v === prefs.taskSort ? " selected" : ""}>${l}</option>`; })
            .join("")}</select>`)}
        ${setRow("「今天」里显示已完成", "默认隐藏，勾上后完成的条目留在今天列表。", `<button class="chip-toggle" data-pref-toggle="showDoneInToday" aria-pressed="${prefs.showDoneInToday}">${prefs.showDoneInToday ? "已开启" : "已关闭"}</button>`)}
      </div>

      <div class="panel">
        <h3>日记与模板</h3>
        ${setRow("每日日记模板", "首次打开某天的日记时按这个模板生成；{日期} 会替换成当天。", "")}
        <textarea data-sf="dailyNoteTemplate" style="width:100%;min-height:130px;padding:10px;border:1px solid var(--line);border-radius:var(--radius-sm);font:13px/1.6 var(--mono);background:var(--panel)">${U.escapeHtml(serverSettings.dailyNoteTemplate ?? "")}</textarea>
        <div class="btn-row" style="margin-top:10px"><button class="btn primary" data-act="save-template">保存模板</button></div>
      </div>

      <div class="panel">
        <h3>快捷键</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:2px 18px;font-size:13px">
          ${[[`${mb} K`, "命令面板 / 搜索"], ["N", "新建任务（快速录入）"], ["C", "新建笔记"], ["E", "编辑选中笔记"],
             [`${mb} Enter`, "保存并关闭抽屉"], ["空格", "完成 / 撤销选中任务"], ["← →", "切换视图"],
             [`${mb} Z`, "撤销上一次完成"], ["?", "查看这张表"], ["Esc", "关闭弹层"]]
            .map(([k, d]) => `<div class="set-row"><div class="txt"><span>${d}</span></div><div class="ctrl">${kb(k)}</div></div>`)
            .join("")}
        </div>
      </div>

      <div class="panel">
        <h3>数据</h3>
        <div class="bars" style="margin-bottom:6px">
          <div class="brow"><span class="lbl">任务</span><span class="track"><span class="fill" style="width:${Math.min(100, stats.counts.task / 5)}%;background:var(--accent)"></span></span><span class="n">${stats.counts.task}</span></div>
          <div class="brow"><span class="lbl">笔记</span><span class="track"><span class="fill" style="width:${Math.min(100, stats.counts.note / 2)}%;background:var(--ok)"></span></span><span class="n">${stats.counts.note}</span></div>
          <div class="brow"><span class="lbl">历史版本</span><span class="track"><span class="fill" style="width:${Math.min(100, stats.counts.note_version / 20)}%;background:var(--warn)"></span></span><span class="n">${stats.counts.note_version}</span></div>
        </div>
        <div class="set-row"><div class="txt"><b>数据库</b><span class="mono">${U.escapeHtml(stats.dbPath)} · ${(stats.dbBytes / 1024).toFixed(0)} KB</span></div>
          <div class="ctrl"><button class="btn small" data-act="reveal" title="在访达中显示">显示文件</button></div></div>
        <div class="set-row"><div class="txt"><b>自动备份</b><span>每天首次启动备份一次，退出时再备份一次，保留 14 天。当前 ${stats.backups} 份，共 ${(stats.backupBytes / 1024 / 1024).toFixed(2)} MB。</span></div>
          <div class="ctrl"><button class="btn small" data-act="backup-now">立即备份</button></div></div>
        <div class="set-row"><div class="txt"><b>导出全部数据</b><span>导出为 JSON，可以换机器或存档。</span></div>
          <div class="ctrl"><a class="btn small" href="/api/export" download>${icon("download", 14)} 导出</a></div></div>
        <div class="set-row"><div class="txt"><b>导入备份</b><span>选择之前导出的 JSON。默认合并同类表；勾选覆盖则先清空。</span></div>
          <div class="ctrl"><input type="file" accept=".json,application/json" data-act="import" style="font-size:12px">
            <label class="muted" style="font-size:12px;display:flex;gap:4px;align-items:center;margin-top:6px">
            <input type="checkbox" data-act="import-replace"> 覆盖现有数据</label></div></div>
        <div id="backupList" style="margin-top:8px"></div>
      </div>

      <div class="panel danger-zone">
        <h3>危险操作</h3>
        <div class="set-row"><div class="txt"><b>清空任务与笔记</b><span>保留数据库文件与标签设置；执行前会自动备份，可从上方备份列表恢复。</span></div>
          <div class="ctrl"><button class="btn danger" data-act="wipe">清空</button></div></div>
      </div>

      <div class="panel">
        <h3>SQL 控制台 <span class="rule"></span><span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">只读</span></h3>
        <p class="muted" style="margin:0 0 8px;font-size:12.5px">表：task · note · note_version · tag · list · meta。一次一条 SELECT。</p>
        <textarea data-sf="sql" spellcheck="false" placeholder="SELECT list, COUNT(*) AS n FROM task WHERE status != 'done' GROUP BY list"
          style="width:100%;min-height:74px;padding:10px;border:1px solid var(--line);border-radius:var(--radius-sm);font:12.5px/1.6 var(--mono);background:var(--panel)"></textarea>
        <div class="btn-row" style="margin-top:8px"><button class="btn primary" data-act="run-sql">运行</button><span class="muted" data-act="sql-note"></span></div>
        <div class="sql-out" hidden></div>
      </div>

      <p class="muted mono" style="font-size:11.5px">个人工作台 v${stats.version} · 数据只存在这台机器上</p>
    </div>`);

    root.replaceChildren(wrap);

    /* ---- wiring ---- */
    const savePrefs = () => {
      U.savePrefs(prefs);
      app.applyTheme();
    };

    wrap.querySelectorAll("[data-pref] button").forEach((btn) =>
      btn.addEventListener("click", () => {
        const group = btn.parentElement;
        group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false"));
        btn.setAttribute("aria-pressed", "true");
        // Appearance lives in localStorage; the server only holds document data.
        prefs[btn.parentElement.dataset.pref] = btn.dataset.v;
        savePrefs();
      })
    );
    wrap.querySelectorAll("[data-pref-toggle]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const key = btn.dataset.prefToggle;
        prefs[key] = !prefs[key];
        btn.setAttribute("aria-pressed", String(prefs[key]));
        btn.textContent = prefs[key] ? "已开启" : "已关闭";
        savePrefs();
        if (key === "showDoneInToday") app.loadTasks();
      })
    );
    const range = wrap.querySelector("[data-pref-range]");
    range?.addEventListener("input", () => {
      prefs.editorFontSize = Number(range.value);
      wrap.querySelector("[data-fontsize-out]").textContent = `${range.value}px`;
      document.documentElement.style.setProperty("--note-font", `${range.value}px`);
      savePrefs();
    });
    const sel = wrap.querySelector("[data-pref-select]");
    sel?.addEventListener("change", () => {
      prefs.taskSort = sel.value;
      U.savePrefs(prefs);
      app.loadTasks();
    });

    wrap.querySelector('[data-act="save-template"]').addEventListener("click", async () => {
      const dailyNoteTemplate = wrap.querySelector('[data-sf="dailyNoteTemplate"]').value;
      await API.settings.save({ dailyNoteTemplate });
      U.toast("模板已保存");
    });

    wrap.querySelector('[data-act="backup-now"]').addEventListener("click", async () => {
      const info = await API.settings.backup();
      U.toast(`已备份 ${info.name}`);
      renderBackups(wrap.querySelector("#backupList"));
    });

    wrap.querySelector('[data-act="reveal"]').addEventListener("click", async () => {
      try {
        await API.post("/api/reveal", {});
        U.toast("已在访达中显示");
      } catch (err) {
        U.toast(err.message, { error: true });
      }
    });

    const importInput = wrap.querySelector('[data-act="import"]');
    importInput.addEventListener("change", async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      const text = await file.text();
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        return U.toast("这个文件不是合法 JSON", { error: true });
      }
      const replace = wrap.querySelector('[data-act="import-replace"]').checked;
      const yes = await window.ui.confirm(
        replace ? "覆盖导入？" : "合并导入？",
        replace ? "现有任务与笔记会被清空，然后用备份内容替换。当前状态已先自动备份。" : "备份中的表会覆盖同名表的内容。当前状态已先自动备份。",
        { okLabel: "开始导入", danger: replace }
      );
      if (!yes) return;
      payload.replace = replace;
      try {
        const res = await API.post("/api/import", payload);
        U.toast(`导入完成：${res.imported.map((r) => `${r.table} ${r.rows}`).join("，")}`);
        await app.refreshMeta();
        await app.navigate(app.store.view, app.store.params);
      } catch (err) {
        U.toast(err.message, { error: true });
      }
      importInput.value = "";
    });

    wrap.querySelector('[data-act="wipe"]').addEventListener("click", async () => {
      const yes = await window.ui.confirm("清空所有任务与笔记？", "会先做一次备份，之后可以在上面的备份列表里恢复。", {
        danger: true,
        okLabel: "确认清空",
      });
      if (!yes) return;
      await API.settings.wipe();
      U.toast("已清空，可从备份恢复");
      await app.loadTasks();
      await app.refreshMeta();
      await app.noteStore.load();
    });

    /* ---- sql console ---- */
    const sqlInput = wrap.querySelector('[data-sf="sql"]');
    const out = wrap.querySelector(".sql-out");
    const runSql = async () => {
      const sql = sqlInput.value.trim();
      if (!sql) return;
      try {
        const res = await API.settings.sql(sql);
        out.hidden = false;
        if (!res.rows.length) {
          out.replaceChildren(U.el('<p class="muted" style="margin:0;padding:10px">没有返回行。</p>'));
          return;
        }
        const cols = res.columns?.length ? res.columns : Object.keys(res.rows[0]);
        out.replaceChildren(
          U.el(`<table><thead><tr>${cols.map((c) => `<th>${U.escapeHtml(c)}</th>`).join("")}</tr></thead>
            <tbody>${res.rows
              .map((r) => `<tr>${cols.map((c) => `<td>${U.escapeHtml(r[c] ?? "")}</td>`).join("")}</tr>`)
              .join("")}</tbody></table>`)
        );
        wrap.querySelector('[data-act="sql-note"]').textContent = `${res.rows.length} 行${res.truncated ? "（已截断到 500 行）" : ""}`;
      } catch (err) {
        out.hidden = true;
        U.toast(err.message, { error: true });
      }
    };
    wrap.querySelector('[data-act="run-sql"]').addEventListener("click", runSql);
    sqlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        runSql();
      }
    });

    renderBackups(wrap.querySelector("#backupList"));
  }

  async function renderBackups(host) {
    if (!host) return;
    const { backups, last } = await API.settings.backups();
    host.replaceChildren(
      U.el(`<div class="field"><label>本机备份${last ? ` · 最近一次 ${new Date(last.at).toLocaleString("zh-CN")}（${last.reason}）` : ""}</label>
        ${backups.length
          ? backups
              .slice(0, 12)
              .map(
                (b) => `<div class="set-row">
                  <div class="txt"><b class="mono">${b.name}</b><span>${(b.bytes / 1024).toFixed(0)} KB · ${new Date(b.mtimeMs).toLocaleString("zh-CN")}</span></div>
                  <div class="ctrl btn-row"><button class="btn small" data-restore="${U.escapeHtml(b.name)}">恢复</button>
                  <button class="btn small danger" data-delbackup="${U.escapeHtml(b.name)}">删除</button></div></div>`
              )
              .join("")
          : '<p class="muted" style="margin:0;font-size:12.5px">还没有备份文件。</p>'}
      </div>`)
    );
    host.querySelectorAll("[data-restore]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const yes = await window.ui.confirm(`用 ${btn.dataset.restore} 覆盖当前数据？`, "恢复前会先把现在的状态备份一份。", {
          danger: true,
          okLabel: "恢复",
        });
        if (!yes) return;
        try {
          const res = await API.settings.restore(btn.dataset.restore);
          U.toast(`已恢复：${res.imported.map((r) => `${r.table} ${r.rows}`).join("，")}`);
          await app.refreshMeta();
          await app.loadTasks();
          await app.noteStore.load();
        } catch (err) {
          U.toast(err.message, { error: true });
        }
      })
    );
    host.querySelectorAll("[data-delbackup]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const yes = await window.ui.confirm("删除这份备份？", "文件删除后不可恢复。", { danger: true, okLabel: "删除" });
        if (!yes) return;
        await API.settings.deleteBackup(btn.dataset.delbackup);
        renderBackups(host);
      })
    );
  }

  window.SettingsUI = { render: renderSettings };

})();
