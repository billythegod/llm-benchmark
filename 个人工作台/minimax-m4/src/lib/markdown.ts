// Markdown 渲染：marked 解析 + highlight.js 代码高亮 + DOMPurify 清洗。
// 预览中的任务清单复选框可以直接点击，并回写到源码。
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdownLang from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('go', go);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('python', python);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('shell', shell);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);
hljs.registerAliases(['js', 'jsx', 'mjs'], { languageName: 'javascript' });
hljs.registerAliases(['ts', 'tsx'], { languageName: 'typescript' });
hljs.registerAliases(['py'], { languageName: 'python' });
hljs.registerAliases(['sh', 'zsh'], { languageName: 'bash' });
hljs.registerAliases(['html', 'svg'], { languageName: 'xml' });
hljs.registerAliases(['yml'], { languageName: 'yaml' });
hljs.registerAliases(['md'], { languageName: 'markdown' });
hljs.registerAliases(['golang'], { languageName: 'go' });
hljs.registerAliases(['rs'], { languageName: 'rust' });

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const marked = new Marked({ gfm: true, breaks: true });
marked.use({
  renderer: {
    code({ text, lang }) {
      const info = (lang || '').trim().split(/\s+/)[0].toLowerCase();
      const language = info && hljs.getLanguage(info) ? info : null;
      const html = language ? hljs.highlight(text, { language }).value : escapeHtml(text);
      const badge = language ? `<span class="code-lang">${escapeHtml(info)}</span>` : '';
      return `<div class="code-block">${badge}<pre><code class="hljs${language ? ` language-${language}` : ''}">${html}</code></pre></div>`;
    },
  },
});

const SANITIZE_OPTIONS = {
  ADD_TAGS: ['input'],
  ADD_ATTR: ['target', 'rel', 'data-task-index', 'checked', 'disabled', 'type'],
};

export function renderMarkdown(source: string): string {
  const raw = marked.parse(source) as string;
  const clean = DOMPurify.sanitize(raw, SANITIZE_OPTIONS);
  if (typeof DOMParser === 'undefined') return clean;
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  doc.querySelectorAll('input[type="checkbox"]').forEach((box, index) => {
    box.removeAttribute('disabled');
    box.setAttribute('data-task-index', String(index));
  });
  doc.querySelectorAll('a[href]').forEach((a) => {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });
  return doc.body.innerHTML;
}

/** 源码中第 index 个任务清单项所在的行号（跳过代码块） */
export function taskItemLines(source: string): number[] {
  const lines = source.split('\n');
  const out: number[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const char = fenceMatch[1][0];
      if (fence === char) fence = null;
      else if (!fence) fence = char;
      continue;
    }
    if (fence) continue;
    if (/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/.test(line)) out.push(i);
  }
  return out;
}

export function toggleTaskAt(source: string, index: number): string {
  const lines = source.split('\n');
  const lineIndex = taskItemLines(source)[index];
  if (lineIndex === undefined) return source;
  lines[lineIndex] = lines[lineIndex].replace(/\[([ xX])\]/, (_match, state: string) => (state === ' ' ? '[x]' : '[ ]'));
  return lines.join('\n');
}
