/* 个人工作台 — 前端 */
"use strict";

/* ---------------- 工具 ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const parseDate = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const fmtCN = (s) => {
  const d = parseDate(s);
  return `${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[d.getDay()]}`;
};

const fmtFullCN = (s) => {
  const d = parseDate(s);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[d.getDay()]}`;
};

const fmtTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const diffDays = (dueStr) => {
  const today = parseDate(localToday());
  const due = parseDate(dueStr);
  return Math.round((today - due) / 86400000);
};

const greeting = () => {
  const h = new Date().getHours();
  if (h < 6) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 14) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
};

/* ---------------- 图标（内联 SVG） ---------------- */
const ICONS = {
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16 16"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 4v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 1.9H8A2 2 0 0 1 6 20L5 6"/><path d="M10 11v6M14 11v6"/></svg>`,
  x: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  pin: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M14.8 3.2 21 9.4l-2.9.4-4.4 3.4.6 4.6 1.4 1.4a.9.9 0 0 1 0 1.3l-.2.2-1.4 1.4-4.9-4.9a.9.9 0 0 1-.2-1l.7-4.5-4.4-3.3-4.4.4-.1-1.3a1.1 1.1 0 0 1 1.3-1l.5 4.3a1.1 1.1 0 0 0 1 1l3.7-3.1L10 3.4a1.1 1.1 0 0 1 1.2-.3l2.5.2 1.1-.1z"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`,
  note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  task: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 12.5l2.3 2.3 4.7-5"/></svg>`,
  todo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`,
  inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13h4l2 3h4l2-3h4"/><path d="M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/></svg>`,
  sparkle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/></svg>`,
  trend: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>`,
};

const PRI = {
  high: { label: "高", cls: "pill-high" },
  medium: { label: "中", cls: "pill-medium" },
  low: { label: "低", cls: "pill-low" },
};

const STATUS = {
  todo: "待办",
  doing: "进行中",
  done: "已完成",
};

/* ---------------- 状态 ---------------- */
const state = {
  route: "dashboard",
  tasks: [],
  todos: [],
  notes: [],
  overview: null,
  ui: {
    taskFilter: "all",
    taskQuery: "",
    taskSort: "due",
    noteQuery: "",
  },
};

let tagDrafts = {}; // wrapId -> string[]
let segDraft = { priority: "medium", status: "todo" };
let pendingDelete = null; // { kind, id, title }

/* ---------------- API ---------------- */
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

async function fetchAll() {
  const [overview, tasks, todos, notes] = await Promise.all([
    api("GET", "/api/overview"),
    api("GET", "/api/tasks"),
    api("GET", "/api/todos"),
    api("GET", "/api/notes"),
  ]);
  state.overview = overview;
  state.tasks = tasks;
  state.todos = todos;
  state.notes = notes;
}

/* ---------------- Toast ---------------- */
function toast(msg) {
  const root = $("#toast-root");
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `${ICONS.check}<span>${esc(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 320);
  }, 2200);
}

/* ---------------- 模态框 ---------------- */
function openModal(html) {
  $("#modal-root").innerHTML = `<div class="modal-overlay">${html}</div>`;
  document.body.style.overflow = "hidden";
}
function closeModal() {
  $("#modal-root").innerHTML = "";
  document.body.style.overflow = "";
  pendingDelete = null;
}

/* ---------------- Markdown 渲染 ---------------- */
function inlineMd(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

function renderMarkdown(src) {
  const blocks = [];
  src = String(src ?? "").replace(/```([\s\S]*?)```/g, (m, code) => {
    blocks.push(esc(code.replace(/^\n/, "").replace(/\n$/, "")));
    return `\x00CODE${blocks.length - 1}\x00`;
  });
  const escHtml = esc(src);
  const lines = escHtml.split(/\r?\n/);
  let html = "";
  let inList = null;
  let para = [];

  const flushPara = () => {
    if (para.length) {
      html += `<p>${inlineMd(para.join(" "))}</p>`;
      para = [];
    }
  };
  const flushList = () => {
    if (inList) {
      html += `</${inList}>`;
      inList = null;
    }
  };

  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      flushPara();
      flushList();
      continue;
    }
    // 代码块占位符单独占一行时直接输出
    if (/^\x00CODE\d+\x00$/.test(t)) {
      flushPara();
      flushList();
      html += t;
      continue;
    }
    const h = t.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      flushPara();
      flushList();
      html += `<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) {
      flushPara();
      flushList();
      html += "<hr/>";
      continue;
    }
    const quote = t.match(/^&gt;\s?(.*)$/);
    if (quote) {
      flushPara();
      flushList();
      html += `<blockquote>${inlineMd(quote[1])}</blockquote>`;
      continue;
    }
    const ul = t.match(/^[-*]\s+(.*)$/);
    if (ul) {
      flushPara();
      if (inList !== "ul") {
        flushList();
        html += "<ul>";
        inList = "ul";
      }
      html += `<li>${inlineMd(ul[1])}</li>`;
      continue;
    }
    const ol = t.match(/^\d+[.)]\s+(.*)$/);
    if (ol) {
      flushPara();
      if (inList !== "ol") {
        flushList();
        html += "<ol>";
        inList = "ol";
      }
      html += `<li>${inlineMd(ol[1])}</li>`;
      continue;
    }
    para.push(t);
  }
  flushPara();
  flushList();

  html = html.replace(/\x00CODE(\d+)\x00/g, (m, i) => `<pre><code>${blocks[+i]}</code></pre>`);
  return html || '<p class="muted">暂无内容</p>';
}

/* ---------------- 环形进度 ---------------- */
function ringSvg(done, total, size = 92, stroke = 9, centerCls = "") {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = total ? Math.min(1, done / total) : 0;
  const offset = c * (1 - pct);
  return `<div class="ring" style="width:${size}px;height:${size}px;flex-basis:${size}px">
    <svg viewBox="0 0 ${size} ${size}">
      <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
      <circle class="prog" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"
        stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${c.toFixed(2)}" data-target="${offset.toFixed(2)}"/>
    </svg>
    <div class="ring-num ${centerCls}"><div><strong>${done}/${total}</strong><span>${total ? Math.round(pct * 100) + "% 完成" : "暂无待办"}</span></div></div>
  </div>`;
}

function animateRings() {
  requestAnimationFrame(() => {
    $$(".ring .prog").forEach((c) => {
      c.style.strokeDashoffset = c.dataset.target;
    });
  });
}

/* ---------------- 今日相关 ---------------- */
function todayTodos() {
  return state.todos.filter((t) => t.date === localToday());
}

function todayTasks() {
  const today = localToday();
  return state.tasks.filter((t) => t.status !== "done" && (t.due === today || (t.due && t.due < today) || !t.due));
}

function duePill(t) {
  if (t.status === "done") return '<span class="pill pill-done">已完成</span>';
  if (!t.due) return "";
  const today = localToday();
  if (t.due === today) return '<span class="pill pill-today">今天到期</span>';
  if (t.due < today) {
    const days = diffDays(t.due);
    return `<span class="pill pill-overdue">逾期 ${days} 天</span>`;
  }
  return `<span class="pill pill-due">${fmtCN(t.due)}</span>`;
}

/* ---------------- 视图：仪表盘 ---------------- */
function viewDashboard() {
  const today = localToday();
  const todos = todayTodos();
  const todoDone = todos.filter((t) => t.done).length;
  const openTasks = state.tasks.filter((t) => t.status !== "done");
  const doing = state.tasks.filter((t) => t.status === "doing");
  const pinned = state.notes.filter((n) => n.pinned).slice(0, 3);
  const dueList = state.tasks
    .filter((t) => t.status !== "done" && t.due && t.due <= today)
    .sort((a, b) => (a.due || "").localeCompare(b.due || ""))
    .slice(0, 5);
  const wk = state.overview?.counts || {};

  const stats = [
    {
      label: "待处理任务",
      value: openTasks.length,
      sub: `进行中 ${doing.length} · 已完成 ${state.tasks.filter((t) => t.status === "done").length}`,
      ico: ICONS.task, cls: "ico-accent",
    },
    {
      label: "今日待办",
      value: `${todoDone}<small>/${todos.length}</small>`,
      sub: todos.length ? `${Math.round((todoDone / todos.length) * 100)}% 完成` : "今天还没有待办",
      ico: ICONS.todo, cls: "ico-amber",
    },
    {
      label: "笔记",
      value: state.notes.length,
      sub: `已置顶 ${state.notes.filter((n) => n.pinned).length} 篇`,
      ico: ICONS.note, cls: "ico-blue",
    },
    {
      label: "本周完成",
      value: wk.doneThisWeek ?? 0,
      sub: "最近 7 天",
      ico: ICONS.trend, cls: "ico-green",
    },
  ];

  const taskRows = dueList.length
    ? dueList
        .map(
          (t) => `<div class="row">
            <button class="check ${t.status === "done" ? "done" : ""}" data-action="toggle-task" data-id="${t.id}" aria-label="切换完成">${ICONS.check}</button>
            <div class="row-main">
              <div class="row-title">${esc(t.title)}</div>
              <div class="row-meta">${duePill(t)}${t.status === "doing" ? '<span class="pill pill-today">进行中</span>' : ""}</div>
            </div>
            <button class="icon-btn" data-action="edit-task" data-id="${t.id}" aria-label="编辑">${ICONS.edit}</button>
          </div>`
        )
        .join("")
    : `<div class="empty"><p>今天没有到期任务，漂亮！</p></div>`;

  const todoRows = todos.length
    ? todos
        .slice(0, 5)
        .map(
          (t) => `<div class="row">
            <button class="check ${t.done ? "done" : ""}" data-action="toggle-todo" data-id="${t.id}" aria-label="切换完成">${ICONS.check}</button>
            <div class="row-main"><div class="row-title ${t.done ? "strike" : ""}">${esc(t.title)}</div></div>
          </div>`
        )
        .join("")
    : `<div class="empty"><p>今天没有待办，去添加一个吧</p></div>`;

  const noteCards = pinned.length
    ? pinned
        .map(
          (n) => `<div class="row note-open" role="button" tabindex="0" data-action="open-note" data-id="${n.id}" style="width:100%;text-align:left;cursor:pointer;border-radius:10px">
            <div class="row-main">
              <div class="row-title" style="font-family:var(--font-serif)">${esc(n.title)}</div>
              <div class="row-note">${esc(excerpt(n.content)) || "暂无内容"}</div>
            </div>
            <span class="icon-btn" style="pointer-events:none">${ICONS.edit}</span>
          </div>`
        )
        .join("")
    : `<div class="empty"><p>还没有置顶笔记，在笔记页点右上角的图钉即可置顶</p></div>`;

  return `<div class="view">
    <div class="page-head">
      <div>
        <div class="eyebrow">${fmtFullCN(today)}</div>
        <h1 class="h1">${greeting()}<span class="accent">。</span></h1>
        <p class="sub">你有 <strong>${openTasks.length}</strong> 个待处理任务 · 今日待办 <strong>${todoDone}/${todos.length}</strong> 完成</p>
      </div>
      <div class="head-actions">
        <a class="btn btn-ghost" href="#/todos">${ICONS.todo} 去待办</a>
        <button class="btn btn-primary" data-action="new-task">${ICONS.plus} 新建任务</button>
      </div>
    </div>

    <div class="stat-grid">
      ${stats
        .map(
          (s) => `<div class="stat">
            <div class="stat-top"><span class="stat-label">${s.label}</span><span class="stat-ico ${s.cls}">${s.ico}</span></div>
            <div class="stat-num">${s.value}</div>
            <div class="stat-sub">${s.sub}</div>
          </div>`
        )
        .join("")}
    </div>

    <div class="dash-grid">
      <div class="card">
        <div class="card-pad" style="padding-bottom:8px"><div class="card-title">今日任务 <span class="count">${dueList.length}</span></div></div>
        <div class="row-list">${taskRows}</div>
        <div class="card-pad" style="padding-top:6px;padding-bottom:12px"><a class="btn btn-ghost btn-sm" href="#/tasks">查看全部任务 →</a></div>
      </div>
      <div class="dash-col">
        <div class="card card-pad">
          <div class="card-title" style="margin-bottom:14px">今日待办 <span class="count">${todoDone}/${todos.length}</span></div>
          <div class="ring-wrap" style="margin-bottom:10px">
            ${ringSvg(todoDone, todos.length, 92, 9)}
            <div>
              <div style="font-family:var(--font-serif);font-size:17px;font-weight:600">${todoDone === todos.length && todos.length ? "全部完成！" : "保持节奏"}</div>
              <div style="font-size:12.5px;color:var(--ink-3);margin-top:6px;line-height:1.6">${todos.length ? (todoDone === todos.length ? "今天的待办已全部完成，记得放松一下。" : `还剩 ${todos.length - todoDone} 项，慢慢来。`) : "今天还没有待办项，去添加吧。"}</div>
            </div>
          </div>
          <div class="row-list">${todoRows}</div>
        </div>
        <div class="card">
          <div class="card-pad" style="padding-bottom:8px"><div class="card-title">置顶笔记 <span class="count">${pinned.length}</span></div></div>
          <div class="row-list">${noteCards}</div>
          <div class="card-pad" style="padding-top:6px;padding-bottom:12px"><a class="btn btn-ghost btn-sm" href="#/notes">打开笔记 →</a></div>
        </div>
      </div>
    </div>
  </div>`;
}

/* ---------------- 视图：任务 ---------------- */
function filteredTasks() {
  const q = state.ui.taskQuery.trim().toLowerCase();
  const today = localToday();
  let list = [...state.tasks];
  const f = state.ui.taskFilter;
  if (f === "doing") list = list.filter((t) => t.status === "doing");
  else if (f === "today") list = list.filter((t) => t.due === today && t.status !== "done");
  else if (f === "overdue") list = list.filter((t) => t.due && t.due < today && t.status !== "done");
  else if (f === "done") list = list.filter((t) => t.status === "done");
  else list = list.filter((t) => t.status !== "done");

  if (q) {
    list = list.filter(
      (t) => t.title.toLowerCase().includes(q) || (t.note || "").toLowerCase().includes(q) || (t.tags || []).some((x) => x.toLowerCase().includes(q))
    );
  }
  const priRank = { high: 0, medium: 1, low: 2 };
  const sort = state.ui.taskSort;
  list.sort((a, b) => {
    if (sort === "priority") return priRank[a.priority] - priRank[b.priority] || (a.due || "9999").localeCompare(b.due || "9999");
    if (sort === "created") return b.createdAt.localeCompare(a.createdAt);
    // due: 有日期的在前，按日期升序；无日期排最后
    if (!a.due && !b.due) return b.createdAt.localeCompare(a.createdAt);
    if (!a.due) return 1;
    if (!b.due) return -1;
    return a.due.localeCompare(b.due);
  });
  return list;
}

function taskFilterCounts() {
  const today = localToday();
  const base = state.tasks.filter((t) => t.status !== "done");
  return {
    all: base.length,
    doing: base.filter((t) => t.status === "doing").length,
    today: base.filter((t) => t.due === today).length,
    overdue: base.filter((t) => t.due && t.due < today).length,
    done: state.tasks.filter((t) => t.status === "done").length,
  };
}

function taskRow(t) {
  const pri = PRI[t.priority] || PRI.medium;
  return `<div class="task-card ${t.status === "done" ? "is-done" : ""}">
    <button class="check ${t.status === "done" ? "done" : ""}" data-action="toggle-task" data-id="${t.id}" aria-label="切换完成">${ICONS.check}</button>
    <div class="row-main">
      <div class="row-title">${esc(t.title)}</div>
      ${t.note ? `<div class="row-note">${esc(t.note)}</div>` : ""}
      <div class="row-meta">
        <span class="pill ${pri.cls}"><span class="pill-dot"></span>${pri.label}优先级</span>
        ${duePill(t)}
        ${t.status === "doing" ? '<span class="pill pill-today">进行中</span>' : ""}
        ${(t.tags || []).map((tag) => `<span class="pill pill-tag">#${esc(tag)}</span>`).join("")}
      </div>
    </div>
    <div class="task-actions">
      <button class="icon-btn" data-action="edit-task" data-id="${t.id}" aria-label="编辑任务">${ICONS.edit}</button>
      <button class="icon-btn danger" data-action="confirm-delete-task" data-id="${t.id}" aria-label="删除任务">${ICONS.trash}</button>
    </div>
  </div>`;
}

function viewTasks() {
  const list = filteredTasks();
  const counts = taskFilterCounts();
  const chips = [
    ["all", "全部", counts.all],
    ["doing", "进行中", counts.doing],
    ["today", "今日到期", counts.today],
    ["overdue", "已逾期", counts.overdue],
    ["done", "已完成", counts.done],
  ];
  const chipHtml = chips
    .map(
      ([key, label, count]) =>
        `<button class="chip ${state.ui.taskFilter === key ? "active" : ""}" data-action="set-task-filter" data-filter="${key}">${label}<span style="opacity:.65;margin-left:5px;font-size:11px">${count}</span></button>`
    )
    .join("");

  return `<div class="view">
    <div class="page-head">
      <div>
        <div class="eyebrow">任务管理</div>
        <h1 class="h1">任务</h1>
        <p class="sub">共 <strong>${state.tasks.length}</strong> 个任务 · 待处理 <strong>${counts.all}</strong></p>
      </div>
      <div class="head-actions">
        <button class="btn btn-accent" data-action="new-task">${ICONS.plus} 新建任务</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="search">${ICONS.search}<input id="task-search" type="search" placeholder="搜索任务标题、备注或标签…" value="${esc(state.ui.taskQuery)}"></div>
      <select class="select" id="task-sort" aria-label="排序方式">
        <option value="due" ${state.ui.taskSort === "due" ? "selected" : ""}>按截止日期</option>
        <option value="priority" ${state.ui.taskSort === "priority" ? "selected" : ""}>按优先级</option>
        <option value="created" ${state.ui.taskSort === "created" ? "selected" : ""}>按创建时间</option>
      </select>
    </div>
    <div class="toolbar" style="margin-top:-4px"><div class="chips">${chipHtml}</div></div>
    <div class="task-list">
      ${list.length ? list.map(taskRow).join("") : `<div class="card empty"><p><strong>还没有任务</strong>${state.ui.taskQuery ? "没有匹配的任务" : "点右上角「新建任务」开始"}</p></div>`}
    </div>
  </div>`;
}

/* ---------------- 视图：待办 ---------------- */
function weekDays() {
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const items = state.todos.filter((t) => t.date === s);
    out.push({
      date: s,
      label: i === 0 ? "今天" : `周${WEEKDAYS[d.getDay()]}`,
      done: items.filter((t) => t.done).length,
      total: items.length,
      today: i === 0,
    });
  }
  return out;
}

function viewTodos() {
  const today = localToday();
  const todos = todayTodos();
  const done = todos.filter((t) => t.done).length;
  const remaining = todos.length - done;
  const days = weekDays();

  return `<div class="view">
    <div class="page-head">
      <div>
        <div class="eyebrow">日常待办</div>
        <h1 class="h1">今天，${fmtCN(today)}</h1>
        <p class="sub">${todos.length ? (remaining ? `还剩 ${remaining} 项待办` : "全部完成，辛苦了") : "今天还没有待办项"}</p>
      </div>
      <div class="head-actions"><span class="pill pill-tag">每天自动归类 · 数据保存在本机</span></div>
    </div>

    <div class="todo-hero">
      ${ringSvg(done, todos.length, 104, 10)}
      <div class="todo-hero-text">
        <div class="eyebrow">今日进度</div>
        <h2>${done === todos.length && todos.length ? "今日全部完成" : `完成 ${done} / ${todos.length} 项`}</h2>
        <p>${todos.length ? `每天记录最重要的几件事，完成了就划掉。` : "在下方输入框添加今天的第一条待办。"}</p>
      </div>
    </div>

    <div class="card card-pad" style="margin-top:16px">
      <div class="card-title" style="margin-bottom:6px">今日待办 <span class="count">${done}/${todos.length}</span></div>
      <div class="row-list">
        ${
          todos.length
            ? todos
                .map(
                  (t) => `<div class="row">
                    <button class="check ${t.done ? "done" : ""}" data-action="toggle-todo" data-id="${t.id}" aria-label="切换完成">${ICONS.check}</button>
                    <div class="row-main"><div class="row-title ${t.done ? "strike" : ""}">${esc(t.title)}</div></div>
                    <button class="icon-btn danger" data-action="confirm-delete-todo" data-id="${t.id}" aria-label="删除待办">${ICONS.trash}</button>
                  </div>`
                )
                .join("")
            : `<div class="empty"><p>空空如也，添加第一条待办吧</p></div>`
        }
      </div>
      <form class="todo-add" id="todo-form">
        <input type="text" name="title" placeholder="添加一条待办，按回车保存…" maxlength="200" required>
        <button type="submit" class="btn btn-accent">${ICONS.plus} 添加</button>
      </form>
    </div>

    <div class="week-strip">
      ${days
        .map(
          (d) => `<div class="week-day ${d.today ? "today" : ""}">
            <div class="d">${d.label}</div>
            <div class="n">${d.done}<small>/${d.total}</small></div>
            <div class="m">${d.total ? Math.round((d.done / d.total) * 100) + "%" : "—"}</div>
          </div>`
        )
        .join("")}
    </div>
  </div>`;
}

/* ---------------- 视图：笔记 ---------------- */
function excerpt(content, max = 160) {
  const plain = String(content ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*`\-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? plain.slice(0, max) + "…" : plain;
}

function viewNotes() {
  const q = state.ui.noteQuery.trim().toLowerCase();
  let list = [...state.notes];
  if (q) {
    list = list.filter(
      (n) => n.title.toLowerCase().includes(q) || (n.content || "").toLowerCase().includes(q) || (n.tags || []).some((x) => x.toLowerCase().includes(q))
    );
  }
  list.sort((a, b) => (b.pinned - a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

  return `<div class="view">
    <div class="page-head">
      <div>
        <div class="eyebrow">笔记</div>
        <h1 class="h1">我的笔记</h1>
        <p class="sub">共 <strong>${state.notes.length}</strong> 篇 · 支持 <strong># 标题、**加粗**、列表、代码块</strong></p>
      </div>
      <div class="head-actions">
        <button class="btn btn-accent" data-action="new-note">${ICONS.plus} 新建笔记</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="search">${ICONS.search}<input id="note-search" type="search" placeholder="搜索笔记标题、内容或标签…" value="${esc(state.ui.noteQuery)}"></div>
    </div>
    <div class="note-grid">
      ${
        list.length
          ? list
              .map(
                (n) => `<div class="note-card ${n.pinned ? "pinned" : ""}" role="button" tabindex="0" data-action="open-note" data-id="${n.id}">
                  <div class="nc-top">
                    <h3>${esc(n.title)}</h3>
                    <button class="icon-btn ${n.pinned ? "pin-on" : ""}" style="flex:0 0 26px;width:26px;height:26px" data-action="toggle-pin-note" data-id="${n.id}" aria-label="置顶" title="${n.pinned ? "取消置顶" : "置顶"}">${ICONS.pin}</button>
                  </div>
                  <div class="excerpt">${esc(excerpt(n.content)) || "暂无内容"}</div>
                  <div class="nc-foot">
                    <span class="nc-time">${fmtTime(n.updatedAt)}</span>
                    <span class="nc-tags">${(n.tags || []).map((t) => `<span class="pill pill-tag">#${esc(t)}</span>`).join("")}</span>
                  </div>
                </div>`
              )
              .join("")
          : `<div class="card empty" style="grid-column:1/-1"><p><strong>${q ? "没有匹配的笔记" : "还没有笔记"}</strong>${q ? "换个关键词试试" : "点右上角「新建笔记」开始记录"}</p></div>`
      }
    </div>
  </div>`;
}

/* ---------------- 渲染调度 ---------------- */
const VIEWS = {
  dashboard: viewDashboard,
  tasks: viewTasks,
  todos: viewTodos,
  notes: viewNotes,
};

function parseHash() {
  const h = location.hash.replace(/^#\/?/, "").split("?")[0];
  return VIEWS[h] ? h : "dashboard";
}

function renderNavBadges() {
  const open = state.tasks.filter((t) => t.status !== "done").length;
  const remaining = todayTodos().filter((t) => !t.done).length;
  const taskBadge = $("#nav-badge-tasks");
  const todoBadge = $("#nav-badge-todos");
  if (taskBadge) taskBadge.textContent = open || "";
  if (todoBadge) todoBadge.textContent = remaining || "";
}

function render() {
  const route = parseHash();
  state.route = route;
  $$(".nav-item").forEach((a) => a.classList.toggle("active", a.dataset.route === route));
  $("#foot-date").textContent = fmtFullCN(localToday());

  const view = $("#view");
  view.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;

  fetchAll()
    .then(() => {
      if (parseHash() !== route) return;
      renderNavBadges();
      view.innerHTML = VIEWS[route]();
      animateRings();
    })
    .catch((err) => {
      view.innerHTML = `<div class="card empty"><p><strong>加载失败</strong>${esc(err.message)}</p></div>`;
    });
}

function refresh(preserveFocusId) {
  const view = $("#view");
  const focusEl = preserveFocusId ? $("#" + preserveFocusId) : null;
  const cursor = focusEl && focusEl.selectionStart;
  fetchAll()
    .then(() => {
      renderNavBadges();
      view.innerHTML = VIEWS[state.route]();
      animateRings();
      if (preserveFocusId) {
        const el = $("#" + preserveFocusId);
        if (el) {
          el.focus();
          try {
            el.setSelectionRange(cursor ?? el.value.length, cursor ?? el.value.length);
          } catch {}
        }
      }
    })
    .catch((err) => toast(err.message));
}

/* ---------------- 弹窗内容 ---------------- */
function tagInputHtml(tags, wrapId, placeholder = "输入标签后回车添加") {
  return `<div class="tag-input-wrap" id="${wrapId}">
    ${tags
      .map(
        (t) => `<span class="tag-chip">${esc(t)}<button type="button" data-action="remove-tag" data-wrap="${wrapId}" data-tag="${esc(t)}" aria-label="移除标签">×</button></span>`
      )
      .join("")}
    <input type="text" data-tag-input="${wrapId}" placeholder="${tags.length ? "" : placeholder}" maxlength="24">
  </div>`;
}

function segButtons(name, options, current, clsBuilder) {
  return options
    .map(([value, label]) => {
      const cls = clsBuilder ? clsBuilder(value) : "";
      return `<button type="button" data-seg="${name}" data-value="${value}" class="${cls}${current === value ? " active" : ""}">${label}</button>`;
    })
    .join("");
}

function taskModal(t) {
  const isNew = !t;
  segDraft = { priority: t?.priority || "medium", status: t?.status || "todo" };
  tagDrafts = { "tag-wrap-task": [...(t?.tags || [])] };

  return `<div class="modal-card">
    <div class="modal-head">
      <div>
        <h2>${isNew ? "新建任务" : "编辑任务"}</h2>
        <p>${isNew ? "写下一个具体、可执行的任务" : "更新任务的任何信息"}</p>
      </div>
      <button class="icon-btn" data-action="close-modal" aria-label="关闭">${ICONS.x}</button>
    </div>
    <form id="task-form">
      <div class="modal-body">
        <div class="field">
          <label>任务标题 <span class="req">*</span></label>
          <input type="text" name="title" placeholder="例如：整理本周复盘文档" value="${esc(t?.title || "")}" maxlength="200" required>
        </div>
        <div class="field">
          <label>备注</label>
          <textarea name="note" rows="2" maxlength="2000" placeholder="可选：补充上下文、链接或说明">${esc(t?.note || "")}</textarea>
        </div>
        <div class="field-row">
          <div class="field">
            <label>优先级</label>
            <div class="seg" id="pri-seg">
              ${segButtons("priority", [["high", "高"], ["medium", "中"], ["low", "低"]], segDraft.priority, (v) => "pri-" + v)}
            </div>
          </div>
          <div class="field">
            <label>截止日期</label>
            <input type="date" name="due" value="${esc(t?.due || "")}">
          </div>
        </div>
        <div class="field">
          <label>状态</label>
          <div class="seg" id="status-seg">
            ${segButtons("status", [["todo", "待办"], ["doing", "进行中"], ["done", "已完成"]], segDraft.status)}
          </div>
        </div>
        <div class="field">
          <label>标签</label>
          ${tagInputHtml(tagDrafts["tag-wrap-task"] || [], "tag-wrap-task")}
          <p class="hint">回车或逗号添加，最多 5 个标签</p>
        </div>
      </div>
      <div class="modal-foot">
        ${isNew ? "" : `<button type="button" class="btn btn-danger" data-action="confirm-delete-task" data-id="${t.id}">删除</button>`}
        <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-accent">保存任务</button>
      </div>
    </form>
  </div>`;
}

function noteModal(n) {
  const isNew = !n;
  tagDrafts = { "tag-wrap-note": [...(n?.tags || [])] };
  const pinned = n?.pinned || false;

  return `<div class="modal-card wide">
    <div class="modal-head">
      <div>
        <h2>${isNew ? "新建笔记" : "编辑笔记"}</h2>
        <p>支持 Markdown：# 标题 · **加粗** · - 列表 · "代码块"</p>
      </div>
      <div style="display:flex;gap:6px;align-items:center">
        ${isNew ? "" : `<button class="icon-btn ${pinned ? "pin-on" : ""}" data-action="toggle-pin-note" data-id="${n.id}" aria-label="置顶" title="${pinned ? "取消置顶" : "置顶"}">${ICONS.pin}</button>`}
        <button class="icon-btn" data-action="close-modal" aria-label="关闭">${ICONS.x}</button>
      </div>
    </div>
    <form id="note-form">
      <div class="modal-body">
        <div class="field">
          <input type="text" name="title" placeholder="笔记标题" value="${esc(n?.title || "")}" maxlength="200" required style="font-family:var(--font-serif);font-size:17px;font-weight:600;border:none;border-bottom:1px solid var(--line);border-radius:0;padding:6px 2px;background:transparent">
        </div>
        <div class="field">
          ${tagInputHtml(tagDrafts["tag-wrap-note"], "tag-wrap-note", "添加标签…")}
        </div>
        <div class="modal-tabs">
          <button type="button" data-action="note-tab" data-tab="edit" class="active">编辑</button>
          <button type="button" data-action="note-tab" data-tab="preview">预览</button>
        </div>
        <div class="field" id="note-edit-pane" style="margin-top:12px">
          <textarea name="content" id="note-content" rows="12" maxlength="50000" placeholder="写下你想记录的内容…" style="font-family:var(--font-mono);font-size:13px">${esc(n?.content || "")}</textarea>
        </div>
        <div class="field note-render" id="note-preview-pane" hidden></div>
      </div>
      <div class="modal-foot">
        ${isNew ? "" : `<button type="button" class="btn btn-danger" data-action="confirm-delete-note" data-id="${n.id}">删除</button>`}
        <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-accent">保存笔记</button>
      </div>
    </form>
  </div>`;
}

function confirmModal(title, message) {
  return `<div class="modal-card" style="max-width:430px">
    <div class="modal-head"><div><h2>${esc(title)}</h2></div></div>
    <div class="modal-body"><p style="color:var(--ink-2);font-size:13.5px;line-height:1.75">${esc(message)}</p></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-action="close-modal">取消</button>
      <button class="btn btn-danger" data-action="confirm-delete">删除</button>
    </div>
  </div>`;
}

/* ---------------- 操作 ---------------- */
async function doSaveTask(form) {
  const title = form.elements.title.value.trim();
  if (!title) {
    form.elements.title.focus();
    toast("请输入任务标题");
    return;
  }
  const body = {
    title,
    note: form.elements.note.value.trim(),
    due: form.elements.due.value || "",
    priority: segDraft.priority,
    status: segDraft.status,
    tags: tagDrafts["tag-wrap-task"] || [],
  };
  const id = form.dataset.id;
  if (id) {
    await api("PATCH", `/api/tasks/${id}`, body);
    toast("任务已更新");
  } else {
    await api("POST", "/api/tasks", body);
    toast("任务已创建");
  }
  closeModal();
  refresh();
}

async function doSaveNote(form) {
  const title = form.elements.title.value.trim();
  if (!title) {
    form.elements.title.focus();
    toast("请输入笔记标题");
    return;
  }
  const body = {
    title,
    content: form.elements.content.value,
    tags: tagDrafts["tag-wrap-note"] || [],
  };
  const id = form.dataset.id;
  if (id) {
    await api("PATCH", `/api/notes/${id}`, body);
    toast("笔记已保存");
  } else {
    await api("POST", "/api/notes", body);
    toast("笔记已创建");
  }
  closeModal();
  refresh();
}

async function doDelete(kind) {
  if (!pendingDelete) return;
  const { id, title } = pendingDelete;
  try {
    if (kind === "task") await api("DELETE", `/api/tasks/${id}`);
    else if (kind === "note") await api("DELETE", `/api/notes/${id}`);
    else if (kind === "todo") await api("DELETE", `/api/todos/${id}`);
    closeModal();
    toast(kind === "note" ? "笔记已删除" : kind === "task" ? "任务已删除" : "待办已删除");
    refresh();
  } catch (err) {
    closeModal();
    toast(err.message);
  }
}

/* ---------------- 全局事件 ---------------- */
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");

  // 模态框遮罩点击关闭
  if (e.target.classList?.contains("modal-overlay")) {
    closeModal();
    return;
  }
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id;

  try {
    switch (action) {
      case "close-modal":
        closeModal();
        break;

      case "new-task": {
        const html = taskModal(null);
        openModal(html);
        $("#task-form").dataset.id = "";
        const t = $("#task-form input[name=title]");
        if (t) t.focus();
        break;
      }
      case "edit-task": {
        const t = state.tasks.find((x) => x.id === id);
        if (!t) return;
        openModal(taskModal(t));
        $("#task-form").dataset.id = t.id;
        break;
      }
      case "toggle-task": {
        const t = state.tasks.find((x) => x.id === id);
        if (!t) return;
        const next = t.status === "done" ? "todo" : "done";
        await api("PATCH", `/api/tasks/${id}`, { status: next });
        refresh();
        break;
      }
      case "confirm-delete-task": {
        const t = state.tasks.find((x) => x.id === id);
        if (!t) return;
        pendingDelete = { kind: "task", id, title: t.title };
        openModal(confirmModal("删除任务", `确定要删除「${t.title}」吗？删除后无法恢复。`));
        break;
      }

      case "toggle-todo": {
        const t = state.todos.find((x) => x.id === id);
        if (!t) return;
        await api("PATCH", `/api/todos/${id}`, { done: !t.done });
        refresh();
        break;
      }
      case "confirm-delete-todo": {
        const t = state.todos.find((x) => x.id === id);
        if (!t) return;
        pendingDelete = { kind: "todo", id, title: t.title };
        openModal(confirmModal("删除待办", `确定要删除「${t.title}」吗？`));
        break;
      }

      case "new-note": {
        openModal(noteModal(null));
        $("#note-form").dataset.id = "";
        const t = $("#note-form input[name=title]");
        if (t) t.focus();
        break;
      }
      case "open-note": {
        const n = state.notes.find((x) => x.id === id);
        if (!n) return;
        openModal(noteModal(n));
        $("#note-form").dataset.id = n.id;
        break;
      }
      case "toggle-pin-note": {
        const n = state.notes.find((x) => x.id === id);
        if (!n) return;
        const pinned = !n.pinned;
        await api("PATCH", `/api/notes/${id}`, { pinned });
        el.classList.toggle("pin-on", pinned);
        el.title = pinned ? "取消置顶" : "置顶";
        toast(pinned ? "已置顶" : "已取消置顶");
        refresh();
        break;
      }
      case "confirm-delete-note": {
        const n = state.notes.find((x) => x.id === id);
        if (!n) return;
        pendingDelete = { kind: "note", id, title: n.title };
        openModal(confirmModal("删除笔记", `确定要删除笔记「${n.title}」吗？删除后无法恢复。`));
        break;
      }

      case "note-tab": {
        const tab = el.dataset.tab;
        $$(".modal-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
        $("#note-edit-pane").hidden = tab !== "edit";
        const preview = $("#note-preview-pane");
        preview.hidden = tab !== "preview";
        if (tab === "preview") preview.innerHTML = renderMarkdown($("#note-content").value);
        break;
      }

      case "confirm-delete":
        await doDelete(pendingDelete?.kind);
        break;

      case "set-task-filter":
        state.ui.taskFilter = el.dataset.filter;
        refresh();
        break;

      case "remove-tag": {
        const wrap = el.dataset.wrap;
        const tag = el.dataset.tag;
        tagDrafts[wrap] = (tagDrafts[wrap] || []).filter((t) => t !== tag);
        el.closest(".tag-chip")?.remove();
        break;
      }

    }
  } catch (err) {
    toast(err.message);
  }
});

// 分段选择器（优先级 / 状态）
document.addEventListener("click", (e) => {
  const seg = e.target.closest("[data-seg]");
  if (!seg) return;
  const name = seg.dataset.seg;
  const value = seg.dataset.value;
  segDraft[name] = value;
  $$(`[data-seg="${name}"]`).forEach((b) => b.classList.toggle("active", b === seg));
});

// 标签输入
document.addEventListener("keydown", (e) => {
  const input = e.target.closest("[data-tag-input]");
  if (!input) return;
  if (e.key === "Enter" || e.key === "," || e.key === "，") {
    e.preventDefault();
    const wrap = input.dataset.tagInput;
    const raw = input.value.trim().replace(/,$/, "").trim();
    if (!raw) return;
    const draft = tagDrafts[wrap] || (tagDrafts[wrap] = []);
    if (draft.includes(raw)) {
      input.value = "";
      return;
    }
    if (draft.length >= 5) {
      toast("最多 5 个标签");
      return;
    }
    draft.push(raw);
    const chip = document.createElement("span");
    chip.className = "tag-chip";
    chip.innerHTML = `${esc(raw)}<button type="button" data-action="remove-tag" data-wrap="${wrap}" data-tag="${esc(raw)}" aria-label="移除标签">×</button>`;
    input.parentElement.insertBefore(chip, input);
    input.value = "";
    if (draft.length >= 5) input.disabled = true;
  } else if (e.key === "Backspace" && !input.value && tagDrafts[input.dataset.tagInput]?.length) {
    const wrap = input.dataset.tagInput;
    const draft = tagDrafts[wrap];
    const last = draft.pop();
    tagDrafts[wrap] = draft;
    // 移除最后一个 chip
    const chips = input.parentElement.querySelectorAll(".tag-chip");
    const chip = chips[chips.length - 1];
    chip?.remove();
    if (draft.length < 5) input.disabled = false;
  }
});

// 表单提交
document.addEventListener("submit", async (e) => {
  const form = e.target;
  if (form.id === "task-form") {
    e.preventDefault();
    try {
      await doSaveTask(form);
    } catch (err) {
      toast(err.message);
    }
  } else if (form.id === "note-form") {
    e.preventDefault();
    try {
      await doSaveNote(form);
    } catch (err) {
      toast(err.message);
    }
  } else if (form.id === "todo-form") {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;
    try {
      await api("POST", "/api/todos", { title, date: localToday() });
      form.reset();
      refresh();
      toast("待办已添加");
    } catch (err) {
      toast(err.message);
    }
  }
});

// 搜索输入（保留焦点）
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "task-search") {
    state.ui.taskQuery = el.value;
    refresh("task-search");
  } else if (el.id === "note-search") {
    state.ui.noteQuery = el.value;
    refresh("note-search");
  } else if (el.id === "note-content") {
    const preview = $("#note-preview-pane");
    if (preview && !preview.hidden) preview.innerHTML = renderMarkdown(el.value);
  }
});

// 排序选择
document.addEventListener("change", (e) => {
  if (e.target.id === "task-sort") {
    state.ui.taskSort = e.target.value;
    refresh();
  }
});

// 笔记卡片 Enter 键触发打开
document.addEventListener("keydown", (e) => {
  const card = e.target.closest?.('[data-action="open-note"]');
  if (card && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    card.click();
  }
});

// 键盘：ESC 关闭模态框
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#modal-root").innerHTML) closeModal();
});

// 路由
window.addEventListener("hashchange", render);

/* ---------------- 启动 ---------------- */
if (!location.hash) location.hash = "#/dashboard";
render();
