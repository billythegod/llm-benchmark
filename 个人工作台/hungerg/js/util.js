(function () {
  /* 通用小工具：日期、转义、提示条、去抖、偏好存储。 */

  const pad = (n) => String(n).padStart(2, "0");

  function localDate(offsetDays = 0) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  const WEEK = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  /** Parse "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" as *local* time. */
  function parseDue(value) {
    if (!value) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 9), +(m[5] ?? 0));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function dayDiff(value) {
    const d = parseDue(value);
    if (!d) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const that = new Date(d);
    that.setHours(0, 0, 0, 0);
    return Math.round((that - today) / 86400000);
  }

  /** Human label for a due date, in the language a task app should use. */
  function dueLabel(value) {
    const diff = dayDiff(value);
    if (diff === null) return null;
    const d = parseDue(value);
    const time = value.includes("T") ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : null;
    let day;
    if (diff === 0) day = "今天";
    else if (diff === 1) day = "明天";
    else if (diff === 2) day = "后天";
    else if (diff === -1) day = "昨天";
    else if (diff < -1) day = `逾期 ${-diff} 天`;
    else if (diff < 7) day = WEEK[d.getDay()].slice(1);
    else if (d.getFullYear() === new Date().getFullYear()) day = `${d.getMonth() + 1}月${d.getDate()}日`;
    else day = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    return { text: time ? `${day} ${time}` : day, diff, time };
  }

  function relTime(iso) {
    if (!iso) return "";
    const then = new Date(iso).getTime();
    const mins = Math.round((Date.now() - then) / 60000);
    if (mins < 1) return "刚刚";
    if (mins < 60) return `${mins} 分钟前`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} 小时前`;
    const days = Math.round(hrs / 24);
    if (days < 7) return `${days} 天前`;
    const d = new Date(iso);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function minutesLabel(total) {
    if (!total) return "0 分钟";
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h ? (m ? `${h} 小时 ${m} 分` : `${h} 小时`) : `${m} 分钟`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function debounce(fn, ms = 250) {
    let timer;
    const wrapped = (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
    wrapped.flush = (...args) => {
      clearTimeout(timer);
      fn(...args);
    };
    wrapped.cancel = () => clearTimeout(timer);
    return wrapped;
  }

  /* ---------------------------------------------------------------- toasts */

  const toastLayer = () => document.getElementById("toasts");

  function toast(message, { action, ms = 4200, error = false } = {}) {
    const el = document.createElement("div");
    el.className = `toast${error ? " err" : ""}`;
    const msg = document.createElement("span");
    msg.className = "msg";
    msg.textContent = message;
    el.append(msg);
    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      el.remove();
    };
    if (action) {
      const btn = document.createElement("button");
      btn.textContent = action.label;
      btn.addEventListener("click", () => {
        close();
        action.run();
      });
      el.append(btn);
    }
    toastLayer().append(el);
    setTimeout(close, action ? 7000 : ms);
    return close;
  }

  /* --------------------------------------------------------------- prefs */

  const PREF_KEY = "workbench.prefs";

  const DEFAULT_PREFS = {
    theme: "auto", // auto | light | dark
    taskSort: "manual",
    noteSort: "updated",
    noteView: "write", // write | preview | split
    density: "comfortable",
    sidebarWidth: 236,
    editorFontSize: 14,
    showDoneInToday: false,
  };

  function loadPrefs() {
    try {
      return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      /* storage disabled — settings just won't persist across reloads */
    }
  }

  /** Remember the last place the user was, so reopening lands where they left off. */
  const ROUTE_KEY = "workbench.route";

  function el(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = html.trim();
    return tpl.content.firstElementChild;
  }

  /**
   * Markup with several sibling roots (a drawer head + its body) must not go
   * through el(), which hands back only the first child and drops the rest.
   */
  function frag(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = html.trim();
    return tpl.content;
  }

  const STATUS_META = {
    inbox: { label: "收集箱", color: "#8b90a0" },
    today: { label: "今天", color: "#2f6df6" },
    next: { label: "下一步", color: "#1f9d63" },
    waiting: { label: "等待中", color: "#cf7f26" },
    someday: { label: "将来某日", color: "#8b7ff0" },
    done: { label: "已完成", color: "#6c7280" },
  };

  const REPEAT_LABEL = {
    daily: "每天",
    weekdays: "工作日",
    weekly: "每周",
    monthly: "每月",
    yearly: "每年",
  };

  function repeatLabel(repeat) {
    if (!repeat) return null;
    const unit = typeof repeat === "string" ? { unit: repeat } : repeat;
    switch (unit.unit) {
      case "weekly":
        return unit.weekday ? `每周${"一二三四五六日"[unit.weekday - 1]}` : "每周";
      case "monthly":
        return unit.day ? `每月${unit.day}日` : "每月";
      case "yearly":
        return unit.month && unit.day ? `每年${unit.month}月${unit.day}日` : "每年";
      default:
        return REPEAT_LABEL[unit.unit] ?? unit.unit;
    }
  }

  window.U = {
    localDate,
    parseDue,
    parseQuickDue: null,
    dayDiff,
    dueLabel,
    relTime,
    minutesLabel,
    escapeHtml,
    debounce,
    toast,
    loadPrefs,
    savePrefs,
    DEFAULT_PREFS,
    ROUTE_KEY,
    el,
    frag,
    STATUS_META,
    repeatLabel,
    pad,
  };

})();
