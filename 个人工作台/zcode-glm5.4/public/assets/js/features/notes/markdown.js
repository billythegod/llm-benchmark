// Markdown 渲染器（零依赖、与环境无关），笔记预览和任务描述预览共用。
//
//   renderMarkdown(src, { highlight, linkTarget })  → 安全的 HTML 字符串（不含外层容器）
//   stripMarkdown(src)                              → 纯文本（搜索、摘要用）
//   excerpt(src, maxLen)                            → 正文摘要
//   toc(src)                                        → [{ level, text }] 标题大纲
//   highlight(code, lang)                           → 代码高亮片段；不认识的语言返回 null
//
// 支持常用 Markdown 加 GFM 的一个够用子集：标题、段落、硬换行、行内格式、链接图片、
// 列表（含任务列表）、引用、围栏代码块、表格、分隔线。原始 HTML 一律当纯文本转义。
import { esc } from '../../core/util.js';

/* ============================================================
   一、行内
   ============================================================ */

const ASCII_PUNCT = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
const AUTOLINK_RE = /<(?:([a-z][a-z0-9+.-]{1,31}:[^\s<>]*)|([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+))>/iy;
// 裸链接到空白、中文、全角符号、括号为止，免得把句号、"（"这类吞进地址
const URL_RE = /https?:\/\/[^\s\u3000-\u30ff\u3400-\u9fff\uff00-\uffef()<>\[\]{}\\]+/iy;

const isPunct = (ch) => ch !== undefined && ch !== '' && /^[\p{P}\p{S}]$/u.test(ch);
const isSpace = (ch) => ch === undefined || ch === ' ' || ch === '\t' || ch === '\n';
// 中日韩文字：算"字母"，但在中文句子里它前后没有空格，不该按"夹在单词中间"处理
const isCjk = (ch) => ch !== undefined && /^[\u3005\u3400-\u9fff\uf900-\ufaff\uff66-\uff9f]/u.test(ch);

function runLength(src, start) {
  const ch = src[start];
  let end = start;
  while (src[end] === ch) end += 1;
  return end - start;
}

/** 左右侧判定：决定一串 * _ ~ 能不能当强调的开始 / 结束（中日韩标点也算标点） */
function flanking(src, start, len, ch) {
  const before = src[start - 1];
  const after = src[start + len];
  const beforeSpace = isSpace(before);
  const afterSpace = isSpace(after);
  const beforePunct = isPunct(before);
  const afterPunct = isPunct(after);
  const left = !afterSpace && (!afterPunct || beforeSpace || beforePunct);
  const right = !beforeSpace && (!beforePunct || afterSpace || afterPunct);
  // 下划线不能夹在单词中间：snake_case 不该变成斜体（汉字不算单词字符）
  if (ch === '_') {
    return { canOpen: left && (!right || beforePunct || isCjk(before)), canClose: right && (!left || afterPunct || isCjk(after)) };
  }
  return { canOpen: left, canClose: right };
}

const textNode = (text) => ({ kind: 'text', text });

/** 链接地址：去掉转义反斜杠；带空格又没用尖括号包起来的是坏链接 */
function parseDestination(raw) {
  const text = raw.trim();
  const titled = /^(?:<([^<>\n]*)>|((?:\\.|[^ \t\n])+))[ \t]+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|\(((?:\\.|[^)\\])*)\))$/.exec(text);
  if (titled) {
    const href = titled[1] ?? titled[2];
    return { href: href.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1'), title: (titled[3] ?? titled[4] ?? titled[5] ?? '').replace(/\\(.)/g, '$1') };
  }
  if (/[ \t\n]/.test(text)) return { href: null, title: '' };
  return { href: text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1'), title: '' };
}

/** 只放行安全的地址：http(s)、mailto、相对路径；图片额外允许 data:image */
function safeUrl(url, image = false) {
  const clean = String(url ?? '').replace(/[\u0000-\u0020\u007f]/g, '');
  // 协议头里夹着实体的（java&#115;cript:）一律当成危险地址
  if (/^[a-z][a-z0-9+.-]*(?:&#?\w+;?|&[a-z]+;)+[a-z0-9+.-]*:/i.test(clean)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(clean);
  if (!scheme) return clean;
  const name = scheme[1].toLowerCase();
  if (name === 'http' || name === 'https' || name === 'mailto') return clean;
  if (image && /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);/i.test(clean)) return clean;
  return null;
}

/** 从 '[' 处解析 [文字](地址 "标题") 或 ![替代文字](地址)；不成对的方括号返回 null */
function parseLink(src, start, image) {
  let depth = 0;
  let end = start;
  for (; end < src.length; end += 1) {
    const ch = src[end];
    if (ch === '\\') {
      end += 1;
    } else if (ch === '`') {
      const n = runLength(src, end);
      const close = src.indexOf('`'.repeat(n), end + n);
      if (close >= 0) end = close + n - 1;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  if (end >= src.length || src[end + 1] !== '(') return null;
  let paren = 1;
  let close = end + 2;
  for (; close < src.length; close += 1) {
    const ch = src[close];
    if (ch === '\\') {
      close += 1;
    } else if (ch === '(') {
      paren += 1;
    } else if (ch === ')') {
      paren -= 1;
      if (paren === 0) break;
    }
  }
  if (close >= src.length) return null;
  const { href, title } = parseDestination(src.slice(end + 2, close));
  if (href === null) return null;
  const label = src.slice(start + 1, end);
  return {
    kind: image ? 'image' : 'link',
    href,
    title,
    children: image ? [textNode(label)] : parseInline(label, { links: false }),
    end: close + 1,
  };
}

/** 裸链接结尾的标点不属于地址 */
function trimUrl(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?\'"*_~'.includes(url[end - 1])) end -= 1;
  return url.slice(0, end);
}

/** 把一行行内文本切成记号：文字、代码、换行、链接、图片、强调分隔符 */
function tokenize(src, links) {
  const tokens = [];
  let buffer = '';
  const flush = () => {
    if (buffer) {
      tokens.push(textNode(buffer));
      buffer = '';
    }
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') {
      // 行尾两个以上空格 = 硬换行；否则是软换行，留一个空格
      const hard = / {2,}$/.test(buffer);
      buffer = buffer.replace(/[ \t]+$/, '');
      flush();
      tokens.push(hard ? { kind: 'br' } : textNode(' '));
      i += 1;
    } else if (ch === '\\') {
      const next = src[i + 1];
      if (next === '\n') {
        flush();
        tokens.push({ kind: 'br' });
        i += 2;
      } else if (next !== undefined && ASCII_PUNCT.includes(next)) {
        buffer += next;
        i += 2;
      } else {
        buffer += '\\';
        i += 1;
      }
    } else if (ch === '`') {
      const n = runLength(src, i);
      const fence = '`'.repeat(n);
      const close = src.indexOf(fence, i + n);
      if (close >= 0 && src[close + n] !== '`') {
        let code = src.slice(i + n, close);
        // 两侧各一个空格是为了容纳首尾的反引号或空格，渲染时去掉
        if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
        flush();
        tokens.push({ kind: 'code', text: code.replace(/\n/g, ' ') });
        i = close + n;
      } else {
        buffer += fence;
        i += n;
      }
    } else if (ch === '<') {
      AUTOLINK_RE.lastIndex = i;
      const auto = AUTOLINK_RE.exec(src);
      if (auto) {
        flush();
        const url = auto[1] ?? auto[2];
        tokens.push({ kind: 'link', href: auto[1] ? auto[1] : `mailto:${auto[2]}`, title: '', children: [textNode(url)] });
        i += auto[0].length;
      } else {
        buffer += '<';
        i += 1;
      }
    } else if (ch === 'h' && (src.startsWith('http://', i) || src.startsWith('https://', i))) {
      URL_RE.lastIndex = i;
      const found = URL_RE.exec(src);
      const url = found ? trimUrl(found[0]) : '';
      // 前面紧挨着字母、数字或路径符号的不算链接（比如 xxhttps://）
      if (url && !/[A-Za-z0-9_/.-]/.test(src[i - 1] ?? '')) {
        flush();
        tokens.push({ kind: 'link', href: url, title: '', children: [textNode(url)] });
        i += url.length;
      } else {
        buffer += ch;
        i += 1;
      }
    } else if (ch === '!' && src[i + 1] === '[') {
      const node = parseLink(src, i + 1, true);
      if (node) {
        flush();
        tokens.push(node);
        i = node.end;
      } else {
        buffer += '!';
        i += 1;
      }
    } else if (ch === '[' && links) {
      const node = parseLink(src, i, false);
      if (node) {
        flush();
        tokens.push(node);
        i = node.end;
      } else {
        buffer += '[';
        i += 1;
      }
    } else if (ch === '*' || ch === '_' || ch === '~') {
      const n = runLength(src, i);
      flush();
      tokens.push({ kind: 'delim', ch, len: n, ...flanking(src, i, n, ch) });
      i += n;
    } else {
      buffer += ch;
      i += 1;
    }
  }
  flush();
  return tokens;
}

/** 把强调分隔符配对，变成 em / strong / del 节点；没配上对的退回成普通文字 */
function resolveEmphasis(tokens) {
  const out = [];
  const openers = [];
  const target = () => (openers.length ? openers[openers.length - 1].children : out);
  const flattenTop = () => {
    const stale = openers.pop();
    target().push(textNode(stale.ch.repeat(stale.len)), ...stale.children);
  };
  for (const token of tokens) {
    if (token.kind !== 'delim') {
      target().push(token);
      continue;
    }
    let remaining = token.len;
    if (token.canClose) {
      for (let j = openers.length - 1; j >= 0 && remaining > 0; j -= 1) {
        const opener = openers[j];
        if (opener.ch !== token.ch || !opener.canOpen) continue;
        // "3 的倍数"规则：其中一侧既能开又能闭时，两边长度之和是 3 的倍数就不配对
        // （否则 **粗体里有*斜体*文本** 里的第一个 * 会错配给开头的 **）
        if (token.ch !== '~' && (token.canOpen || opener.canClose)) {
          const sum = opener.len + remaining;
          if (sum % 3 === 0 && !(opener.len % 3 === 0 && remaining % 3 === 0)) continue;
        }
        // 中间没闭合的开启符降级成文字，它们包住的内容并进这次匹配
        while (openers.length - 1 > j) flattenTop();
        const use = Math.max(1, Math.min(2, opener.len, remaining));
        const node = { kind: token.ch === '~' ? 'del' : use === 2 ? 'strong' : 'em', children: opener.children.splice(0) };
        opener.len -= use;
        remaining -= use;
        if (opener.len === 0) openers.pop();
        target().push(node);
        // 往前继续找剩下的闭合符时，下标要跟着栈的变化走
        j = openers.length;
      }
    }
    if (remaining > 0) {
      if (token.canOpen) openers.push({ ch: token.ch, len: remaining, canOpen: true, canClose: token.canClose, children: [] });
      else target().push(textNode(token.ch.repeat(remaining)));
    }
  }
  while (openers.length) flattenTop();
  return out;
}

function nodesText(nodes) {
  let out = '';
  for (const node of nodes) {
    if (node.kind === 'text' || node.kind === 'code') out += node.text;
    else if (node.kind === 'br') out += ' ';
    else if (node.children) out += nodesText(node.children);
  }
  return out;
}

function renderNodes(nodes, linkTarget) {
  let out = '';
  for (const node of nodes) {
    switch (node.kind) {
      case 'text':
        out += esc(node.text);
        break;
      case 'code':
        out += `<code>${esc(node.text)}</code>`;
        break;
      case 'br':
        out += '<br>';
        break;
      case 'em':
      case 'strong':
      case 'del':
        out += `<${node.kind}>${renderNodes(node.children, linkTarget)}</${node.kind}>`;
        break;
      case 'image': {
        const src = safeUrl(node.href, true);
        out += `<img${src ? ` src="${esc(src)}"` : ''} alt="${esc(nodesText(node.children))}">`;
        break;
      }
      case 'link': {
        const href = safeUrl(node.href);
        // 不安全的地址不生成链接，只留文字
        if (!href) out += renderNodes(node.children, linkTarget);
        else out += `<a href="${esc(href)}"${node.title ? ` title="${esc(node.title)}"` : ''}${linkTarget ? ` target="${esc(linkTarget)}" rel="noopener noreferrer"` : ''}>${renderNodes(node.children, linkTarget)}</a>`;
        break;
      }
      default:
        break;
    }
  }
  return out;
}

function parseInline(text, { links = true } = {}) {
  return resolveEmphasis(tokenize(text, links));
}

/* ============================================================
   二、块级
   ============================================================ */

const RE = {
  fence: /^ {0,3}(`{3,}|~{3,})(.*)$/,
  fenceClose: /^ {0,3}(`{3,}|~{3,})[ \t]*$/,
  hr: /^ {0,3}([*_+-])(?:[ \t]*\1){2,}[ \t]*$/,
  quote: /^ {0,3}>/,
  bullet: /^ {0,3}([*+-])(?:[ \t]+(.*))?$/,
  bulletFull: /^( {0,3})([*+-])([ \t]+)(.*)$/,
  bulletBare: /^( {0,3})([*+-])$/,
  ordered: /^ {0,3}(\d{1,9}[.)])(?:[ \t]+(.*))?$/,
  orderedFull: /^( {0,3})(\d{1,9}[.)])([ \t]+)(.*)$/,
  orderedBare: /^( {0,3})(\d{1,9}[.)])$/,
  task: /^\[([ xX])\](?:[ \t]+|$)/,
  heading: /^ {0,3}(#{1,6})(.*)$/,
};

const leadingSpaces = (line) => /^ */.exec(line)[0].length;

function matchHeading(line) {
  const m = RE.heading.exec(line);
  if (!m) return null;
  const rest = m[2];
  // '#' 后面要有空格；中文标题经常不加空格（##标题），所以后面紧跟汉字也算
  if (rest && !/^[ \t]/.test(rest) && !/^[\u3400-\u9fff\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/.test(rest)) return null;
  const text = rest.trim().replace(/[ \t]+#+[ \t]*$/, '');
  return { type: 'heading', level: m[1].length, text };
}

function matchItem(line) {
  if (RE.hr.test(line)) return null;
  // 缩进最多 3 格；标记后的空格算出内容起始列（缩进到这一列的后续行属于本条目）
  let m = RE.bulletFull.exec(line);
  let item = m && { ordered: false, marker: m[2], number: 1, lead: m[1].length, spaces: Math.min(m[3].length, 4), rest: m[4] };
  if (!item) {
    m = RE.bulletBare.exec(line);
    if (m) item = { ordered: false, marker: m[2], number: 1, lead: m[1].length, spaces: 1, rest: '' };
  }
  if (item) return item;
  m = RE.orderedFull.exec(line);
  item = m && { ordered: true, marker: m[2], number: Number(m[2].slice(0, -1)), lead: m[1].length, spaces: Math.min(m[3].length, 4), rest: m[4] };
  if (item) return item;
  m = RE.orderedBare.exec(line);
  return m ? { ordered: true, marker: m[2], number: Number(m[2].slice(0, -1)), lead: m[1].length, spaces: 1, rest: '' } : null;
}

/** 这一行能不能打断前面的段落（成为一个新块的开始） */
function canInterrupt(line) {
  if (!line.trim()) return false;
  if (RE.fence.test(line) || RE.quote.test(line) || RE.hr.test(line) || matchHeading(line)) return true;
  const item = matchItem(line);
  return Boolean(item && item.rest.trim() && (!item.ordered || item.number === 1));
}

function splitRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells = [];
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\' && text[i + 1] === '|') {
      current += '\\|';
      i += 1;
    } else if (text[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += text[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

/** 分隔行 → 每列的对齐方式；不是分隔行返回 null（至少要有一根竖线，免得把 --- 当成表格） */
function splitSeparator(line) {
  if (!line.includes('|')) return null;
  const cells = splitRow(line);
  const align = [];
  for (const cell of cells) {
    const m = /^(:?)-+(:?)$/.exec(cell);
    if (!m) return null;
    align.push(m[1] && m[2] ? 'center' : m[2] ? 'right' : 'left');
  }
  return align;
}

const isHeaderFor = (header, separator) => {
  const align = splitSeparator(separator);
  return Boolean(align) && splitRow(header).length === align.length;
};

function parseRange(lines, start, end, nested = false) {
  const blocks = [];
  let i = start;
  while (i < end) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 围栏代码块
    const fence = RE.fence.exec(line);
    if (fence) {
      const body = [];
      const info = fence[2].trim();
      i += 1;
      for (; i < end; i += 1) {
        const close = RE.fenceClose.exec(lines[i]);
        if (close && close[1][0] === fence[1][0] && close[1].length >= fence[1].length) {
          i += 1;
          break;
        }
        body.push(lines[i]);
      }
      blocks.push({ type: 'code', lang: info.split(/\s+/)[0], code: body.join('\n') });
      continue;
    }

    const heading = matchHeading(line);
    if (heading) {
      blocks.push(heading);
      i += 1;
      continue;
    }

    if (RE.hr.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // 引用
    if (RE.quote.test(line)) {
      const inner = [];
      while (i < end) {
        const current = lines[i];
        const prefix = /^ {0,3}>[ \t]?/.exec(current);
        if (prefix) {
          inner.push(current.slice(prefix[0].length));
          i += 1;
        } else if (!current.trim()) {
          // 空行之后还是引用才接着收，否则引用到此为止
          let next = i;
          while (next < end && !lines[next].trim()) next += 1;
          if (next < end && RE.quote.test(lines[next])) {
            for (let blank = i; blank < next; blank += 1) inner.push('');
            i = next;
          } else break;
        } else if (inner.length && inner[inner.length - 1].trim() && !canInterrupt(current)) {
          inner.push(current); // 懒惰延续：没写 > 的一行仍属于上一段
          i += 1;
        } else break;
      }
      blocks.push({ type: 'quote', children: parseRange(inner, 0, inner.length) });
      continue;
    }

    // 表格
    if (i + 1 < end && isHeaderFor(line, lines[i + 1])) {
      const align = splitSeparator(lines[i + 1]);
      const header = splitRow(line);
      const rows = [];
      i += 2;
      for (; i < end; i += 1) {
        const current = lines[i];
        if (!current.trim() || RE.fence.test(current) || RE.quote.test(current) || matchHeading(current)) break;
        rows.push(splitRow(current));
      }
      blocks.push({ type: 'table', align, header, rows });
      continue;
    }

    // 列表。嵌套在条目里的光杆符号（"- -" 里的第二个）按文字处理
    const first = matchItem(line);
    if (first && !(nested && first.rest === '')) {
      const items = [];
      let loose = false;
      let gap = false; // 上一项后面是否跟着空行：只有列表接着往下走才算"松散"
      while (i < end) {
        const item = matchItem(lines[i]);
        if (!item || item.ordered !== first.ordered || (!item.ordered && item.marker !== first.marker)) break;
        if (gap) loose = true;
        const contentIndent = item.lead + item.marker.length + item.spaces;
        const itemLines = [item.rest];
        i += 1;
        let blanks = 0;
        while (i < end) {
          const current = lines[i];
          if (!current.trim()) {
            blanks += 1;
            i += 1;
          } else {
            const indent = leadingSpaces(current);
            if (indent >= contentIndent) {
              // 缩进够：属于这一项（嵌套内容），补回中间的空行
              if (blanks) loose = true;
              for (; blanks > 0; blanks -= 1) itemLines.push('');
              itemLines.push(' '.repeat(indent - contentIndent) + current.trimStart());
              i += 1;
            } else if (!blanks && !canInterrupt(current) && !matchItem(current)) {
              itemLines.push(current); // 懒惰延续
              i += 1;
            } else break;
          }
        }
        gap = blanks > 0;
        const task = RE.task.exec(itemLines[0]);
        if (task) itemLines[0] = itemLines[0].slice(task[0].length);
        items.push({ checked: task ? task[1] !== ' ' : null, children: parseRange(itemLines, 0, itemLines.length, true) });
      }
      blocks.push({ type: 'list', ordered: first.ordered, start: first.ordered ? first.number : 1, loose, items });
      continue;
    }

    // 段落
    const paragraph = [line];
    i += 1;
    while (i < end && lines[i].trim() && !canInterrupt(lines[i]) && !(i + 1 < end && isHeaderFor(lines[i], lines[i + 1]))) {
      paragraph.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paragraph.join('\n') });
  }
  return blocks;
}

function normalize(src) {
  return String(src ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/^\n+/, '');
}

const parse = (src) => {
  const lines = normalize(src).split('\n');
  return parseRange(lines, 0, lines.length);
};

function renderBlock(block, options) {
  switch (block.type) {
    case 'heading':
      return `<h${block.level}>${renderNodes(parseInline(block.text), options.linkTarget)}</h${block.level}>`;
    case 'paragraph':
      return `<p>${renderNodes(parseInline(block.text), options.linkTarget)}</p>`;
    case 'hr':
      return '<hr>';
    case 'quote':
      return `<blockquote>\n${renderBlocks(block.children, options)}\n</blockquote>`;
    case 'code': {
      const html = options.highlight === false ? null : highlight(block.code, block.lang);
      const code = html ?? esc(block.code);
      const lang = esc(block.lang);
      return `<div class="md-code" data-lang="${lang}"><pre><code${block.lang ? ` class="language-${lang}"` : ''}>${code}</code></pre></div>`;
    }
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : '';
      const items = block.items.map((item) => {
        const content = renderBlocks(item.children, options, !block.loose);
        if (item.checked !== null) {
          return `<li class="md-task${item.checked ? ' md-task-done' : ''}" data-checked="${item.checked}"><input type="checkbox" disabled${item.checked ? ' checked' : ''}> ${content}</li>`;
        }
        if (block.loose) return `<li>\n${content}\n</li>`;
        return content.includes('\n') ? `<li>${content}\n</li>` : `<li>${content}</li>`;
      });
      return `<${tag}${start}>\n${items.join('\n')}\n</${tag}>`;
    }
    case 'table': {
      const width = block.header.length;
      const cell = (tag, text, align, index) => {
        const style = align === 'center' || align === 'right' ? ` style="text-align:${align}"` : '';
        return `<${tag}${style}>${renderNodes(parseInline(text ?? ''), options.linkTarget)}</${tag}>`;
      };
      const head = `<thead>\n<tr>${block.header.map((text, index) => cell('th', text, block.align[index], index)).join('')}</tr>\n</thead>`;
      const body = block.rows.map((row) => `<tr>${Array.from({ length: width }, (_, index) => cell('td', row[index], block.align[index], index)).join('')}</tr>`);
      return `<div class="md-table"><table>\n${head}\n<tbody>\n${body.join('\n')}\n</tbody>\n</table></div>`;
    }
    default:
      return '';
  }
}

/** tight：紧凑列表里段落不包 <p> */
function renderBlocks(blocks, options, tight = false) {
  return blocks
    .map((block) => (tight && block.type === 'paragraph' ? renderNodes(parseInline(block.text), options.linkTarget) : renderBlock(block, options)))
    .join('\n');
}

/* ============================================================
   三、对外接口
   ============================================================ */

export function renderMarkdown(src, { highlight: withHighlight = true, linkTarget = '_blank' } = {}) {
  const blocks = parse(src);
  if (!blocks.length) return '';
  return renderBlocks(blocks, { highlight: withHighlight, linkTarget });
}

function blockText(block) {
  switch (block.type) {
    case 'heading':
      return nodesText(parseInline(block.text));
    case 'paragraph':
      return nodesText(parseInline(block.text)).replace(/\s+/g, ' ').trim();
    case 'code':
      return block.code;
    case 'quote':
      return block.children.map(blockText).filter(Boolean).join('\n');
    case 'list':
      return block.items.map((item) => `${item.checked === null ? '-' : item.checked ? '[x]' : '[ ]'} ${item.children.map(blockText).filter(Boolean).join(' ')}`).join('\n');
    case 'table':
      return [block.header, ...block.rows].map((row) => row.map((cell) => nodesText(parseInline(cell ?? ''))).join(' | ')).join('\n');
    default:
      return '';
  }
}

export function stripMarkdown(src) {
  return parse(src)
    .map(blockText)
    .filter(Boolean)
    .join('\n\n');
}

/** 取正文前若干字：优先用第一段正文，只有标题时退而用标题，最后才轮到代码块 */
export function excerpt(src, maxLen = 80) {
  const parts = parse(src)
    .map((block) => ({
      kind: block.type === 'code' ? 'code' : block.type === 'heading' ? 'heading' : 'text',
      text: blockText(block).replace(/\s+/g, ' ').trim(),
    }))
    .filter((part) => part.text);
  const picked = parts.find((part) => part.kind === 'text') ?? parts.find((part) => part.kind === 'heading') ?? parts[0];
  if (!picked) return '';
  return picked.text.length > maxLen ? `${picked.text.slice(0, maxLen).trimEnd()}…` : picked.text;
}

export function toc(src) {
  return parse(src)
    .filter((block) => block.type === 'heading')
    .map((block) => ({ level: block.level, text: nodesText(parseInline(block.text)) }));
}

/* ============================================================
   四、代码高亮：按语言给一小套有序的正则规则，够看清结构即可
   ============================================================ */

const rule = (pattern, cls) => ({ re: new RegExp(pattern.source, `y${pattern.flags.replace('g', '')}`), cls });

const JS_KEYWORDS = 'const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|export|from|default|try|catch|finally|throw|async|await|typeof|instanceof|in|of|this|super|null|undefined|true|false|yield|delete|void|static';
const PY_KEYWORDS = 'def|class|return|if|elif|else|for|while|in|not|and|or|import|from|as|with|try|except|finally|raise|pass|break|continue|lambda|yield|True|False|None|global|nonlocal|assert|del|is|async|await';
const SH_KEYWORDS = 'if|then|else|elif|fi|for|while|do|done|case|esac|function|in|select|until|return|local|export|source|alias|set|unset';
const SQL_KEYWORDS = 'select|from|where|insert|into|values|update|set|delete|create|table|drop|alter|add|column|join|left|right|inner|outer|full|cross|on|group|by|order|having|limit|offset|and|or|not|null|as|distinct|primary|key|index|union|all|exists|between|like|in|is|case|when|then|else|end|returning|default|unique|with';

const CODE_RULES = {
  js: [
    rule(/\/\*[\s\S]*?(?:\*\/|$)/, 'tok-com'),
    rule(/\/\/[^\n]*/, 'tok-com'),
    rule(/'(?:\\.|[^'\\\n])*(?:'|$)/, 'tok-str'),
    rule(/"(?:\\.|[^"\\\n])*(?:"|$)/, 'tok-str'),
    rule(/`(?:\\.|[^`\\])*(?:`|$)/, 'tok-str'),
    rule(/\b(?:0x[\da-fA-F]+n?|\d+(?:\.\d+)?(?:e[+-]?\d+)?n?)/, 'tok-num'),
    rule(new RegExp(`\\b(?:${JS_KEYWORDS})\\b`), 'tok-kw'),
    rule(/(?<![\w$])[A-Za-z_$][\w$]*(?=\s*\()/, 'tok-fn'),
  ],
  json: [
    rule(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/, 'tok-com'),
    rule(/"(?:\\.|[^"\\])*"(?=\s*:)/, 'tok-attr'),
    rule(/"(?:\\.|[^"\\])*"/, 'tok-str'),
    rule(/-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'tok-num'),
    rule(/\b(?:true|false|null)\b/, 'tok-kw'),
  ],
  python: [
    rule(/(?:[rbfRbUu]{0,2})(?:'''[\s\S]*?(?:'''|$)|"""[\s\S]*?(?:"""|$)|'(?:\\.|[^'\\\n])*(?:'|$)|"(?:\\.|[^"\\\n])*(?:"|$))/, 'tok-str'),
    rule(/#.*/, 'tok-com'),
    rule(/@[\w.]+/, 'tok-fn'),
    rule(new RegExp(`\\b(?:${PY_KEYWORDS})\\b`), 'tok-kw'),
    rule(/(?<![\w])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'tok-num'),
    rule(/(?<![\w])[A-Za-z_]\w*(?=\s*\()/, 'tok-fn'),
  ],
  css: [
    rule(/\/\*[\s\S]*?(?:\*\/|$)/, 'tok-com'),
    rule(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/, 'tok-str'),
    rule(/@[\w-]+/, 'tok-kw'),
    rule(/!important\b/, 'tok-kw'),
    rule(/(?<![\w-])[a-z-]+(?=\s*:)/i, 'tok-attr'),
    rule(/#[\da-fA-F]{3,8}\b/, 'tok-num'),
    rule(/(?<![\w-])-?(?:\d+\.?\d*|\.\d+)(?:px|em|rem|%|vh|vw|vmin|vmax|s|ms|deg|fr|ch)?/, 'tok-num'),
  ],
  html: [
    rule(/<!--[\s\S]*?(?:-->|$)/, 'tok-com'),
    rule(/<\/?[A-Za-z][\w:.-]*|\/?>/, 'tok-tag'),
    rule(/"[^"]*"|'[^']*'/, 'tok-str'),
    rule(/(?<![\w"'=-])[A-Za-z_:][\w:.-]*(?=\s*=)/, 'tok-attr'),
  ],
  bash: [
    rule(/"(?:\\.|[^"\\])*"|'[^']*'/, 'tok-str'),
    rule(/#.*/, 'tok-com'),
    rule(/\$\{[^}]*\}|\$[\w@#?!*$-]+/, 'tok-num'),
    rule(new RegExp(`\\b(?:${SH_KEYWORDS})\\b`), 'tok-kw'),
    rule(/(?<![\w-])[a-z][\w-]*(?=\s|$)/, 'tok-fn'),
  ],
  sql: [
    rule(/--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/, 'tok-com'),
    rule(/'(?:''|[^'\n])*'/, 'tok-str'),
    rule(/\b\d+(?:\.\d+)?\b/, 'tok-num'),
    rule(new RegExp(`\\b(?:${SQL_KEYWORDS})\\b`, 'i'), 'tok-kw'),
  ],
};

const LANG_ALIAS = {
  js: 'js', javascript: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', typescript: 'js', tsx: 'js',
  json: 'json', py: 'python', python: 'python', css: 'css', scss: 'css', less: 'css',
  html: 'html', xml: 'html', svg: 'html', vue: 'html', sh: 'bash', bash: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', sql: 'sql',
};

export function highlight(code, lang) {
  const rules = CODE_RULES[LANG_ALIAS[String(lang ?? '').toLowerCase()] ?? ''];
  if (!rules) return null;
  const text = String(code ?? '');
  let out = '';
  let i = 0;
  // 从一个位置起依次试每条规则；都不中就原样输出一个字符
  while (i < text.length) {
    let matched = false;
    for (const { re, cls } of rules) {
      re.lastIndex = i;
      const m = re.exec(text);
      if (m && m[0].length) {
        out += `<span class="${cls}">${esc(m[0])}</span>`;
        i += m[0].length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      out += esc(text[i]);
      i += 1;
    }
  }
  return out;
}
