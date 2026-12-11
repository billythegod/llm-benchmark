/**
 * 轻量 Markdown 渲染器（零依赖，先转义再渲染，避免注入）
 * 支持：标题、段落、粗斜体、删除线、行内代码、围栏代码块、链接、图片、
 *       有序/无序列表、任务清单、引用、表格、分隔线、自动链接
 */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

/* ------------------------------ 行内解析 ------------------------------ */

function inline(text) {
  const codes = [];
  // 1. 抽出 `code`
  let s = escHtml(text).replace(/`([^`]+?)`/g, (_, c) => {
    codes.push(c);
    return `\u0000C${codes.length - 1}\u0000`;
  });

  // 2. 图片 / 链接
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (_, alt, src) => `<img src="${safeUrl(src)}" alt="${alt}" loading="lazy">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_, label, href) => `<a href="${safeUrl(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`);

  // 3. 自动链接
  s = s.replace(/(^|[\s(])((?:https?:\/\/|www\.)[^\s<>()]+)/g, (_, pre, url) => {
    const href = url.startsWith('www.') ? 'http://' + url : url;
    return `${pre}<a href="${escHtml(href)}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });

  // 4. 强调
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/(^|[^\w*])\*\*([^*]+?)\*\*/g, '$1<strong>$2</strong>');
  s = s.replace(/(^|[^\w*__])\*([^*\n]+?)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w_])__([^_]+?)__/g, '$1<strong>$2</strong>');
  s = s.replace(/(^|[^\w_])_([^_\n]+?)_/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
  s = s.replace(/==([^=]+?)==/g, '<mark>$1</mark>');

  // 5. 还原代码
  s = s.replace(/\u0000C(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  return s;
}

function safeUrl(u) {
  const s = String(u).trim();
  if (/^(javascript|data|vbscript):/i.test(s.replace(/&colon;/gi, ''))) return '#';
  return escHtml(s);
}

/* ------------------------------ 块级解析 ------------------------------ */

const RE = {
  fence: /^ {0,3}(`{3,}|~{3,})\s*(\S*)$/,
  heading: /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
  hr: /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/,
  quote: /^ {0,3}>\s?(.*)$/,
  list: /^( *)([*+-]|\d{1,9}[.)])\s+(.*)$/,
  tableSep: /^ {0,3}\|?[-: ]+\|[-:| ]+\|?$/,
};

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

export function renderMarkdown(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;

  const flushPara = (buf) => {
    if (buf.length) {
      out.push(`<p>${inline(buf.join(' ')).replace(/\n/g, '<br>')}</p>`);
      buf.length = 0;
    }
  };

  let para = [];

  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块
    const fm = line.match(RE.fence);
    if (fm) {
      flushPara(para);
      const fence = fm[1][0];
      const buf = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}\\${fence}{3,}`).test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${escHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    if (!line.trim()) { flushPara(para); i++; continue; }

    if (RE.hr.test(line)) { flushPara(para); out.push('<hr>'); i++; continue; }

    const hm = line.match(RE.heading);
    if (hm) {
      flushPara(para);
      const lv = hm[1].length;
      out.push(`<h${lv}>${inline(hm[2])}</h${lv}>`);
      i++;
      continue;
    }

    // 引用
    if (RE.quote.test(line)) {
      flushPara(para);
      const buf = [];
      while (i < lines.length && (RE.quote.test(lines[i]) || (lines[i].trim() && !isBlockStart(lines[i])))) {
        const q = lines[i].match(RE.quote);
        buf.push(q ? q[1] : lines[i]);
        i++;
      }
      out.push(`<blockquote>${renderMarkdown(buf.join('\n'))}</blockquote>`);
      continue;
    }

    // 表格
    if (line.includes('|') && i + 1 < lines.length && RE.tableSep.test(lines[i + 1])) {
      flushPara(para);
      const head = splitRow(line);
      i += 2;
      const body = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) body.push(splitRow(lines[i++]));
      out.push(
        '<table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        body.map((r) => '<tr>' + head.map((_, ci) => `<td>${inline(r[ci] ?? '')}</td>`).join('') + '</tr>').join('') +
        '</tbody></table>'
      );
      continue;
    }

    // 列表
    if (RE.list.test(line)) {
      flushPara(para);
      const [html, next] = parseList(lines, i);
      out.push(html);
      i = next;
      continue;
    }

    para.push(line.trim());
    i++;
  }
  flushPara(para);
  return out.join('\n');
}

function isBlockStart(line) {
  return RE.heading.test(line) || RE.hr.test(line) || RE.quote.test(line) || RE.list.test(line) || RE.fence.test(line);
}

/** 解析以 lines[start] 开始的列表，返回 [html, 下一行索引] */
function parseList(lines, start) {
  const first = lines[start].match(RE.list);
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items = [];
  let i = start;

  while (i < lines.length) {
    const m = lines[i].match(RE.list);
    if (!m) {
      // 允许列表项内的续行
      if (items.length && lines[i].trim() && !isBlockStart(lines[i])) {
        items[items.length - 1].lines.push(lines[i].trim());
        i++;
        continue;
      }
      if (lines[i].trim() === '' && lines[i + 1] && RE.list.test(lines[i + 1])) { i++; continue; }
      break;
    }
    const indent = m[1].length;
    if (indent < baseIndent) break;
    if (indent > baseIndent) {
      // 嵌套列表
      const [sub, next] = parseList(lines, i);
      if (items.length) items[items.length - 1].lines.push({ sub });
      else items.push({ lines: [{ sub }] });
      i = next;
      continue;
    }
    items.push({ lines: [m[3]], start: i });
    i++;
  }

  const body = items.map((it) => renderItem(it, baseIndent, lines)).join('');
  const tag = ordered ? 'ol' : 'ul';
  return [`<${tag}>${body}</${tag}>`, i];
}

function renderItem(it, baseIndent, lines) {
  let text = it.lines.map((l) => (typeof l === 'string' ? l : '')).join(' ').trim();
  let sub = it.lines.filter((l) => typeof l !== 'string');
  let cls = '';
  let box = '';

  const task = text.match(/^\[([ xX])\]\s+(.*)$/);
  if (task) {
    cls = ' class="task"';
    const done = task[1].toLowerCase() === 'x';
    box = `<span class="cb${done ? ' on' : ''}" data-md-task="1">${done ? '✓' : ''}</span>`;
    text = task[2];
  }

  let inner = inline(text);
  if (sub.length) {
    inner += sub.map((s) => s.sub).join('');
    // 缩进的子列表单独输出
    const subHtml = sub.map((s) => s.sub).join('');
    return `<li${cls}>${box}<span>${inner}</span>${subHtml}</li>`;
  }
  return `<li${cls}>${box}<span>${inner}</span></li>`;
}

/** 只渲染行内文本（用于列表标题、笔记摘要预览等） */
export function renderInline(text) {
  return inline(String(text ?? ''));
}