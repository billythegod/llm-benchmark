(function () {
  /* 极简 Markdown 渲染：够笔记日常使用，且全程转义，不执行任何 HTML。
   * 支持：标题、段落、无序/有序/任务列表、围栏代码、行内代码、粗斜体、
   * 链接、图片、引用、分隔线、表格。 */

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  /** Only http/https/mailto/# — blocks javascript: and data: URIs. */
  function safeUrl(url) {
    const raw = String(url ?? "").trim();
    if (/^(https?:|mailto:|#|\/)/i.test(raw)) return raw;
    return "";
  }

  function inline(text) {
    let out = esc(text);
    // code first so its contents are not further formatted
    const codeSpans = [];
    out = out.replace(/`([^`\n]+)`/g, (_, c) => {
      codeSpans.push(c);
      return `\u0000CODE${codeSpans.length - 1}\u0000`;
    });
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, src) => {
      const url = safeUrl(src);
      return url ? `<img src="${url}" alt="${alt}" loading="lazy">` : `![${alt}](${src})`;
    });
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, label, href) => {
      const url = safeUrl(href);
      if (!url) return `[${label}](${href})`;
      const external = /^https?:/i.test(url);
      return `<a href="${url}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${label}</a>`;
    });
    out = out.replace(/ {2,}$/gm, "<br>");
    out = out.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    out = out.replace(/(^|[^_\w])_([^_\n]+)_/g, "$1<em>$2</em>");
    out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    out = out.replace(/==([^=]+)==/g, "<mark>$1</mark>");
    out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => `<code>${codeSpans[Number(i)]}</code>`);
    return out;
  }

  function splitRow(line) {
    return line
      .replace(/^\s*\|/, "")
      .replace(/\|\s*$/, "")
      .split("|")
      .map((c) => c.trim());
  }

  function renderMarkdown(src) {
    const lines = String(src ?? "").replace(/\r\n?/g, "\n").split("\n");
    const html = [];
    let i = 0;

    const closeList = (state) => {
      if (state.list) html.push(`</${state.list}>`);
      state.list = null;
    };
    const state = { list: null };

    while (i < lines.length) {
      const line = lines[i];

      /* fenced code */
      const fence = /^\s*(```|~~~)\s*([\w+#-]*)/.exec(line);
      if (fence) {
        closeList(state);
        const marker = fence[1];
        const lang = fence[2];
        const buf = [];
        i++;
        while (i < lines.length && !new RegExp(`^\\s*${marker}`).test(lines[i])) buf.push(lines[i++]);
        i++; // closing fence (or EOF)
        html.push(
          `<pre><code${lang ? ` class="lang-${esc(lang)}"` : ""}>${esc(buf.join("\n"))}</code></pre>`
        );
        continue;
      }

      /* heading */
      const head = /^(#{1,6})\s+(.*)$/.exec(line);
      if (head) {
        closeList(state);
        const level = head[1].length;
        html.push(`<h${level}>${inline(head[2])}</h${level}>`);
        i++;
        continue;
      }

      /* horizontal rule */
      if (/^\s*([-*_])\s*(?:\1\s*){2,}$/.test(line)) {
        closeList(state);
        html.push("<hr>");
        i++;
        continue;
      }

      /* table: header row followed by |---|---| */
      if (line.includes("|") && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "") && lines[i + 1]?.includes("-")) {
        closeList(state);
        const aligns = splitRow(lines[i + 1]).map((cell) =>
          cell.endsWith("-") && !cell.startsWith("-") ? "right" : cell.startsWith(":") && cell.endsWith(":") ? "center" : "left"
        );
        const headCells = splitRow(line);
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]));
        html.push(
          `<table><thead><tr>${headCells
            .map((c, n) => `<th style="text-align:${aligns[n] ?? "left"}">${inline(c)}</th>`)
            .join("")}</tr></thead><tbody>${rows
            .map(
              (r) =>
                `<tr>${r
                  .map((c, n) => `<td style="text-align:${aligns[n] ?? "left"}">${inline(c)}</td>`)
                  .join("")}</tr>`
            )
            .join("")}</tbody></table>`
        );
        continue;
      }

      /* blockquote */
      if (/^\s*>\s?/.test(line)) {
        closeList(state);
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
        html.push(`<blockquote>${renderMarkdown(buf.join("\n"))}</blockquote>`);
        continue;
      }

      /* task list item */
      const task = /^\s*[-*+]\s+\[(([ xX])?)\]\s+(.*)$/.exec(line);
      if (task) {
        if (state.list !== "ul") {
          closeList(state);
          html.push("<ul>");
          state.list = "ul";
        }
        const checked = /[xX]/.test(task[2]);
        html.push(
          `<li class="md-task"><span class="md-box${checked ? " on" : ""}" aria-hidden="true">${checked ? "✓" : ""}</span><span${
            checked ? ' class="md-done"' : ""
          }>${inline(task[3])}</span></li>`
        );
        i++;
        continue;
      }

      /* unordered list */
      const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
      if (ul) {
        if (state.list !== "ul") {
          closeList(state);
          html.push("<ul>");
          state.list = "ul";
        }
        html.push(`<li>${inline(ul[1])}</li>`);
        i++;
        continue;
      }

      /* ordered list */
      const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (ol) {
        if (state.list !== "ol") {
          closeList(state);
          html.push("<ol>");
          state.list = "ol";
        }
        html.push(`<li>${inline(ol[1])}</li>`);
        i++;
        continue;
      }

      /* blank line */
      if (!line.trim()) {
        closeList(state);
        i++;
        continue;
      }

      /* paragraph: merge soft-wrapped lines */
      closeList(state);
      const buf = [line];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\s*([-*+]|\d+[.)|>#]|\d+\s*\|)/.test(lines[i]) &&
        !/^(#{1,6})\s/.test(lines[i]) &&
        !/^\s*(```|~~~)/.test(lines[i])
      ) {
        buf.push(lines[i++]);
      }
      html.push(`<p>${inline(buf.join("\n"))}</p>`);
    }

    closeList(state);
    return html.join("\n");
  }

  function plainText(src) {
    return String(src ?? "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_`~]|\[|\]\([^)]*\)/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  window.Markdown = { render: renderMarkdown, text: plainText, escape: esc };

})();
