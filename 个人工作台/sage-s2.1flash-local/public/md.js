'use strict';

/**
 * 极简 Markdown 渲染（安全：先整体转义 HTML，再做行内/块级替换）。
 * 支持：标题、粗体、斜体、行内代码、代码块、无序/有序列表、引用、分隔线、链接。
 */

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function renderMarkdown(src) {
  let text = String(src || '').replace(/\r\n?/g, '\n').replace(/[\u0000\u0001]/g, '');
  text = escHtml(text);

  // 代码块 ```...```（先摘出，避免内部被二次处理）
  const blocks = [];
  text = text.replace(/```[^\n]*\n?([\s\S]*?)```/g, (m, code) => {
    blocks.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });

  // 行内代码
  const codes = [];
  text = text.replace(/`([^`\n]+)`/g, (m, c) => {
    codes.push(`<code>${c}</code>`);
    return `\u0001${codes.length - 1}\u0001`;
  });

  // 行内样式
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  const lines = text.split('\n');
  let html = '';
  let list = null; // 'ul' | 'ol' | 'blockquote'
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };

  for (const raw of lines) {
    const t = raw.trim();
    let m;
    if (!t) { closeList(); continue; }
    if ((m = t.match(/^(#{1,3})\s+(.+)$/))) {
      closeList();
      const lv = m[1].length;
      html += `<h${lv}>${m[2]}</h${lv}>`;
    } else if (/^(-{3,}|\*{3,})$/.test(t)) {
      closeList();
      html += '<hr>';
    } else if ((m = t.match(/^&gt;\s?(.*)$/))) {
      if (list !== 'blockquote') { closeList(); html += '<blockquote>'; list = 'blockquote'; }
      html += `<p>${m[1]}</p>`;
    } else if ((m = t.match(/^[-*]\s+(.+)$/))) {
      if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; }
      html += `<li>${m[1]}</li>`;
    } else if ((m = t.match(/^\d+\.\s+(.+)$/))) {
      if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; }
      html += `<li>${m[1]}</li>`;
    } else {
      closeList();
      html += `<p>${t}</p>`;
    }
  }
  closeList();

  html = html
    .replace(/\u0000(\d+)\u0000/g, (m, i) => blocks[+i] || '')
    .replace(/\u0001(\d+)\u0001/g, (m, i) => codes[+i] || '');
  return html;
}