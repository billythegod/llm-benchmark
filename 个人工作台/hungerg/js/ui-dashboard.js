(function () {
  /* 仪表盘：把「做了多少、欠了多少」讲清楚。 */

  function renderDashboard(root) {
    const d = app.store.dashboard;
    if (!d) {
      root.append(U.el('<div class="empty-state"><div class="glyph">◴</div><h3>正在统计…</h3></div>'));
      API.dashboard().then((data) => {
        app.store.dashboard = data;
        app.emit("dashboard");
      });
      return;
    }

    const s = d.stats;
    const dash = U.el(`<div class="dash">
      <div class="dash-hero">
        <div>
          <div class="greeting">${U.escapeHtml(d.greeting)}，今天有 ${s.dueToday} 件事到期。</div>
          <div class="date">${new Date(d.today).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}
            · 连续 ${s.streak} 天有产出</div>
        </div>
        <div class="hero-actions">
          <button class="btn" data-go="today">${window.Icons.icon("sun", 14)}去看今天</button>
          <button class="btn" data-act="daily">${window.Icons.icon("book", 14)}写今日日记</button>
        </div>
      </div>

      <div class="stat-grid">
        <div class="stat accent"><span class="v">${s.todayList}</span><span class="k">今天在办</span></div>
        <div class="stat danger"><span class="v">${s.overdue}</span><span class="k">已逾期</span></div>
        <div class="stat ok"><span class="v">${s.completedToday}</span><span class="k">今天完成</span></div>
        <div class="stat"><span class="v">${s.open}</span><span class="k">全部待办</span></div>
        <div class="stat"><span class="v">${U.minutesLabel(s.minutesToday).replace(" ", "")}</span><span class="k">今天投入</span></div>
        <div class="stat"><span class="v">${s.notes}</span><span class="k">笔记篇数</span></div>
      </div>

      <div class="dash-cols">
        <div class="panel">
          <h3>近 7 天完成<span class="rule"></span><span class="muted mono">${s.weekTotal} 件</span></h3>
          <div class="chart" id="dashChart"></div>
          <p class="muted" style="margin:10px 0 0;font-size:12px">表现最好：${U.escapeHtml(s.bestDay)}</p>
        </div>
        <div class="panel">
          <h3>任务落在哪些日子<span class="rule"></span></h3>
          <div class="bars" id="dashWeekday"></div>
          <p class="muted" style="margin:10px 0 0;font-size:12px">近 12 周完成分布，看看自己哪天的效率高。</p>
        </div>
      </div>

      <div class="dash-cols">
        <div class="panel">
          <h3>该处理<span class="rule"></span><a data-go="today">全部 →</a></h3>
          <div id="dashFocus"></div>
        </div>
        <div class="panel">
          <h3>接下来的安排<span class="rule"></span><a data-go="all">全部 →</a></h3>
          <div id="dashUpcoming"></div>
        </div>
      </div>

      <div class="dash-cols">
        <div class="panel">
          <h3>按清单<span class="rule"></span></h3>
          <div class="bars" id="dashLists"></div>
        </div>
        <div class="panel">
          <h3>最近编辑的笔记<span class="rule"></span><a data-go="notes">笔记 →</a></h3>
          <div id="dashNotes"></div>
        </div>
      </div>
    </div>`);

    root.append(dash);

    /* completion trend */
    const max = Math.max(1, ...d.series.map((x) => x.count));
    dash.querySelector("#dashChart").replaceChildren(
      ...d.series.map((x) =>
        U.el(`<div class="bar${x.date === d.today ? " today" : ""}" title="${x.date}：${x.count} 件">
          <b>${x.count || ""}</b><i style="height:${Math.round((x.count / max) * 78)}px"></i><span>${x.label}</span></div>`)
      )
    );

    /* weekday distribution */
    const labels = ["日", "一", "二", "三", "四", "五", "六"];
    const wmax = Math.max(1, ...d.completedByWeekday);
    dash.querySelector("#dashWeekday").replaceChildren(
      ...d.completedByWeekday.map((n, i) =>
        U.el(`<div class="brow"><span class="lbl">周${labels[i]}</span>
          <span class="track"><span class="fill" style="width:${Math.round((n / wmax) * 100)}%;background:var(--accent)"></span></span>
          <span class="n">${n}</span></div>`)
      )
    );

    /* per list */
    const lmax = Math.max(1, ...d.perList.map((l) => l.open));
    const colors = ["#2f6df6", "#1f9d63", "#cf7f26", "#8b7ff0", "#e0668a", "#38b3c9", "#c98b38", "#7a8698"];
    dash.querySelector("#dashLists").replaceChildren(
      ...d.perList.map((l, i) =>
        U.el(`<div class="brow" data-list="${U.escapeHtml(l.name)}" style="cursor:pointer">
          <span class="lbl">${U.escapeHtml(l.name)}</span>
          <span class="track"><span class="fill" style="width:${Math.round((l.open / lmax) * 100)}%;background:${colors[i % colors.length]}"></span></span>
          <span class="n">${l.open}</span></div>`)
      )
    );
    dash.querySelectorAll("[data-list]").forEach((row) =>
      row.addEventListener("click", () => app.navigate("list", { list: row.dataset.list }))
    );

    /* focus + upcoming rows */
    const miniRow = (t, kind) =>
      U.el(`<div class="sub-item" data-id="${t.id}" style="cursor:pointer">
        <button class="check" data-act="toggle">${window.Icons.icon("check", 12)}</button>
        <span class="task-title">${U.escapeHtml(t.title)}</span>
        <span style="flex:1"></span>
        <span class="muted mono">${kind === "focus" ? (U.dueLabel(t.due)?.text ?? t.list) : (U.dueLabel(t.due)?.text ?? "")}</span>
      </div>`);
    const focus = dash.querySelector("#dashFocus");
    const upcoming = dash.querySelector("#dashUpcoming");
    if (!d.focused.length) focus.append(U.el('<p class="muted" style="font-size:12.5px">没有逾期或今天该做的事，很好。</p>'));
    for (const t of d.focused) focus.append(miniRow(t, "focus"));
    if (!d.upcoming.length) upcoming.append(U.el('<p class="muted" style="font-size:12.5px">未来两周没有安排。</p>'));
    for (const t of d.upcoming) upcoming.append(miniRow(t, "upcoming"));

    for (const host of [focus, upcoming]) {
      host.querySelectorAll("[data-act='toggle']").forEach((btn) =>
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          await app.mutate.complete(btn.closest("[data-id]").dataset.id);
          await app.refreshSidebarCounts();
        })
      );
      host.querySelectorAll("[data-id]").forEach((row) =>
        row.addEventListener("click", () => window.Drawer.open(row.dataset.id))
      );
    }

    /* recent notes */
    const notesHost = dash.querySelector("#dashNotes");
    if (!d.recentNotes.length) notesHost.append(U.el('<p class="muted" style="font-size:12.5px">还没有笔记。</p>'));
    for (const n of d.recentNotes) {
      const row = U.el(`<div class="note-mini">
        <span class="nm-title">${U.escapeHtml(n.title)}</span>
        <span class="nm-sum">${U.escapeHtml(n.summary || "空白")}</span>
        <span class="nm-meta">${U.escapeHtml(n.folder)} · ${U.relTime(n.updated_at)}前</span></div>`);
      row.addEventListener("click", async () => {
        app.navigate("notes");
        await window.NotesUI.openNote(n.id);
      });
      notesHost.append(row);
    }

    dash.querySelectorAll("[data-go]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const v = btn.dataset.go;
        app.navigate(v === "all" ? "inbox" : v);
      })
    );
    dash.querySelector('[data-act="daily"]').addEventListener("click", () => app.navigate("daily"));
  }

  window.DashboardUI = { render: renderDashboard };

})();
