// 与环境无关的小工具，浏览器和 Node 测试里都能直接用。

/** 拼接 class 名，自动跳过空值 */
export function cx(...parts) {
  let out = '';
  for (const part of parts) {
    if (!part) continue;
    const text = typeof part === 'string' ? part : Array.isArray(part) ? cx(...part) : '';
    if (text) out = out ? `${out} ${text}` : text;
  }
  return out;
}

/** 生成 id：优先用 crypto，不可用时退回时间戳 + 随机数 */
export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** a / b 的百分比（0–100 的整数），b 为 0 时返回 0 */
export function percent(a, b) {
  if (!b) return 0;
  return Math.round((a / b) * 100);
}

export function uniq(list) {
  return [...new Set(list)];
}

/** 去掉标签前缀、裁剪空白、去重、限制数量 */
export function normalizeTags(list, max = 20) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const tag = String(raw ?? '').replace(/^#+/, '').trim();
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}

export function groupBy(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

/** 稳定排序：依次比较多个取值函数，undefined 排最后 */
export function sortBy(list, ...fns) {
  const nil = (v) => v === undefined || v === null || v === '';
  return [...list].sort((a, b) => {
    for (const fn of fns) {
      const va = fn(a);
      const vb = fn(b);
      if (nil(va) && nil(vb)) continue;
      if (nil(va)) return 1;
      if (nil(vb)) return -1;
      if (va < vb) return -1;
      if (va > vb) return 1;
    }
    return 0;
  });
}

/** 防抖：wait 毫秒内只执行最后一次 */
export function debounce(fn, wait = 300) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, wait);
  };
  wrapped.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    timer = null;
    fn(...args);
  };
  wrapped.pending = () => timer !== null;
  return wrapped;
}

/** 节流：leading + trailing */
export function throttle(fn, wait = 100) {
  let last = 0;
  let timer = null;
  let lastArgs = null;
  return (...args) => {
    const now = Date.now();
    const remaining = wait - (now - last);
    lastArgs = args;
    if (remaining <= 0) {
      clearTimeout(timer);
      timer = null;
      last = now;
      fn(...lastArgs);
    } else if (!timer) {
      timer = setTimeout(() => {
        last = Date.now();
        timer = null;
        fn(...lastArgs);
      }, remaining);
    }
  };
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 把 HTML 文本转成纯文本（去标签、解常用实体） */
const ENTITIES = { nbsp: " ", lt: "<", gt: ">", quot: "\u0022", "#39": "\u0027", amp: "&" };
export function htmlToText(html) {
  return String(html ?? "")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (_, name) => ENTITIES[name])
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .trim();
}
