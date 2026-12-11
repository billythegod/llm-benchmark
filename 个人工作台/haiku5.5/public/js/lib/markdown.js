// A small Markdown renderer for notes.
// Every piece of user text is HTML-escaped before markup is added, so the result can be inserted as HTML.
// Links are limited to http, https and mailto.

const FENCE_OPEN_RE = /^\s*```\s*([\w+.#-]*)\s*$/;
const FENCE_CLOSE_RE = /^\s*```\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE_RE = /^\s{0,3}>\s?/;
const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)*\s*\|?\s*$/;
const SLOT_RE = /\u0001(\d+)\u0002/g;
const HAS_SLOT_RE = /\u0001\d+\u0002/;

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderMarkdown(source) {
  const text = String(source ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0002]/g, '');
  return renderBlocks(text.split('\n'));
}

function indentOf(line) {
  const match = /^[ \t]*/.exec(line);
  return match ? match[0].replace(/\t/g, '    ').length : 0;
}

function splitRow(line) {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  return row.split('|').map((cell) => cell.trim());
}

function isTableStart(lines, index) {
  const header = lines[index];
  const separator = lines[index + 1];
  if (header === undefined || separator === undefined) return false;
  return (
    header.includes('|') &&
    separator.includes('|') &&
    TABLE_SEPARATOR_RE.test(separator) &&
    splitRow(header).length === splitRow(separator).length
  );
}

function startsBlock(lines, index) {
  const line = lines[index];
  return (
    FENCE_OPEN_RE.test(line) ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    QUOTE_RE.test(line) ||
    LIST_RE.test(line) ||
    isTableStart(lines, index)
  );
}

function renderBlocks(lines) {
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const fence = line.match(FENCE_OPEN_RE);
    if (fence) {
      const code = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_RE.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1; // skip the closing fence, or the end of input
      const lang = fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : '';
      out.push(`<pre><code${lang}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = line.match(HEADING_RE);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoted = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        quoted.push(lines[i].replace(QUOTE_RE, ''));
        i += 1;
      }
      out.push(`<blockquote>${renderBlocks(quoted)}</blockquote>`);
      continue;
    }

    if (isTableStart(lines, i)) {
      const table = renderTable(lines, i);
      out.push(table.html);
      i = table.next;
      continue;
    }

    if (LIST_RE.test(line)) {
      const list = renderList(lines, i);
      out.push(list.html);
      i = list.next;
      continue;
    }

    const paragraph = [];
    while (i < lines.length && lines[i].trim() !== '' && !startsBlock(lines, i)) {
      paragraph.push(lines[i]);
      i += 1;
    }
    if (paragraph.length === 0) {
      // Safety net: a line that matched nothing above is kept as text so the loop always advances.
      paragraph.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
  }

  return out.join('');
}

function renderTable(lines, start) {
  const headers = splitRow(lines[start]);
  const aligns = splitRow(lines[start + 1]).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return '';
  });

  const rows = [];
  let i = start + 2;
  while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
    rows.push(splitRow(lines[i]));
    i += 1;
  }

  const cell = (tag, value, index) => {
    const align = aligns[index] ? ` class="align-${aligns[index]}"` : '';
    return `<${tag}${align}>${inline(value)}</${tag}>`;
  };
  const head = `<thead><tr>${headers.map((value, index) => cell('th', value, index)).join('')}</tr></thead>`;
  const body = rows
    .map((row) => `<tr>${headers.map((_, index) => cell('td', row[index] ?? '', index)).join('')}</tr>`)
    .join('');
  return { html: `<div class="md-table"><table>${head}<tbody>${body}</tbody></table></div>`, next: i };
}

function renderList(lines, start) {
  const first = lines[start].match(LIST_RE);
  const baseIndent = first[1].length;
  const ordered = /^\d/.test(first[2]);
  const items = [];
  let i = start;

  while (i < lines.length) {
    const match = lines[i].match(LIST_RE);
    if (!match || match[1].length !== baseIndent || /^\d/.test(match[2]) !== ordered) break;

    let content = match[3];
    let checked = null;
    const task = content.match(/^\[([ xX])\]\s+(.*)$/);
    if (task) {
      checked = task[1].toLowerCase() === 'x';
      content = task[2];
    }
    i += 1;

    // Lines indented deeper than this item belong to it, including nested lists.
    const nested = [];
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim() === '') {
        let next = i + 1;
        while (next < lines.length && lines[next].trim() === '') next += 1;
        if (next < lines.length && indentOf(lines[next]) > baseIndent) {
          nested.push('');
          i += 1;
          continue;
        }
        break;
      }
      if (indentOf(line) <= baseIndent) break;
      nested.push(line);
      i += 1;
    }

    const shallowest = nested.filter((line) => line.trim() !== '').reduce(
      (min, line) => Math.min(min, indentOf(line)),
      Infinity,
    );
    const dedented = nested.map((line) => line.slice(Math.min(indentOf(line), Number.isFinite(shallowest) ? shallowest : 0)));
    const body = inline(content) + (dedented.length ? renderBlocks(dedented) : '');
    items.push({ checked, body });
  }

  const tag = ordered ? 'ol' : 'ul';
  const isTaskList = items.some((item) => item.checked !== null);
  const classAttr = isTaskList ? ' class="task-list"' : '';
  const listItems = items
    .map((item) => {
      if (item.checked === null) return `<li>${item.body}</li>`;
      const checkbox = `<input type="checkbox" disabled${item.checked ? ' checked' : ''}>`;
      return `<li class="task-item">${checkbox} ${item.body}</li>`;
    })
    .join('');
  return { html: `<${tag}${classAttr}>${listItems}</${tag}>`, next: i };
}

function isSafeUrl(url) {
  return /^(https?:\/\/|mailto:)\S+$/i.test(url);
}

function emphasis(text) {
  return text
    .replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)([^_\n]*?\S)__/g, '<strong>$1</strong>')
    .replace(/~~(?=\S)([^~\n]*?\S)~~/g, '<del>$1</del>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?![_\w])/g, '$1<em>$2</em>');
}

function inline(text) {
  // Parts that must not be formatted again (code, links) are stored in slots and put back at the end.
  const slots = [];
  const keep = (html) => {
    slots.push(html);
    return `\u0001${slots.length - 1}\u0002`;
  };

  let out = escapeHtml(text);

  out = out.replace(/`([^`]+)`/g, (_, code) => keep(`<code>${code}</code>`));

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    if (!isSafeUrl(url)) return match;
    return keep(`<a href="${url}" target="_blank" rel="noopener noreferrer">${emphasis(label)}</a>`);
  });

  // Only URL-safe ASCII counts as part of a bare URL, so Chinese text right after a link stays outside it.
  out = out.replace(/https?:\/\/[A-Za-z0-9\-._~:/?#@!$&'()*+,;=%[\]]+/g, (match) => {
    const url = match.replace(/[.,;:!?)\]]+$/, '');
    const tail = match.slice(url.length);
    return keep(`<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`) + tail;
  });

  out = emphasis(out);

  while (HAS_SLOT_RE.test(out)) {
    out = out.replace(SLOT_RE, (_, index) => slots[Number(index)]);
  }
  return out;
}
