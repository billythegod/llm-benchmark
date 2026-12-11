import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../public/js/lib/markdown.js';
import { addDays, dayLabel, diffDays, dueInfo, relativeTime, weekdayName } from '../public/js/lib/dates.js';
import {
  attentionTasks,
  carryOverTodos,
  compareTasks,
  projectSummary,
  tagSummary,
  todosForDay,
} from '../public/js/lib/domain.js';
import { matchesTerms, parseTerms, snippet, stripMarkdown } from '../public/js/lib/text.js';

describe('Markdown 渲染', () => {
  test('转义 HTML，避免脚本注入', () => {
    const html = renderMarkdown('<script>alert("x")</script> & <b>bold</b>');
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;bold&lt;/b&gt;'));
  });

  test('代码块内容原样转义，不做格式化', () => {
    const html = renderMarkdown('```js\nconst a = "*x*" < 1;\n```');
    assert.equal(html, '<pre><code class="language-js">const a = &quot;*x*&quot; &lt; 1;</code></pre>');
  });

  test('行内代码内的标记不会被再次格式化', () => {
    const html = renderMarkdown('use `**not bold**` here and **bold**');
    assert.ok(html.includes('<code>**not bold**</code>'));
    assert.ok(html.includes('<strong>bold</strong>'));
  });

  test('标题、强调、删除线与分隔线', () => {
    assert.equal(renderMarkdown('## 标题 ##'), '<h2>标题</h2>');
    assert.equal(renderMarkdown('*斜体* ~~删除~~'), '<p><em>斜体</em> <del>删除</del></p>');
    assert.equal(renderMarkdown('---'), '<hr>');
  });

  test('只允许 http、https、mailto 链接', () => {
    const safe = renderMarkdown('[官网](https://example.com/a?b=1&c=2)');
    assert.ok(safe.includes('href="https://example.com/a?b=1&amp;c=2"'));
    assert.ok(safe.includes('rel="noopener noreferrer"'));

    const unsafe = renderMarkdown('[点我](javascript:alert(1))');
    assert.ok(!unsafe.includes('href'));
    assert.ok(unsafe.includes('[点我](javascript:alert(1))'));
  });

  test('裸链接自动识别并保留末尾标点', () => {
    const html = renderMarkdown('见 https://example.com/page。');
    assert.ok(html.includes('<a href="https://example.com/page"'));
    assert.ok(html.endsWith('。</p>'));
  });

  test('无序、有序、任务列表与嵌套', () => {
    const html = renderMarkdown('- 第一项\n  - 子项 A\n  - 子项 B\n- 第二项\n\n1. 步骤一\n2. 步骤二');
    assert.ok(html.startsWith('<ul><li>第一项<ul><li>子项 A</li><li>子项 B</li></ul></li><li>第二项</li></ul>'));
    assert.ok(html.includes('<ol><li>步骤一</li><li>步骤二</li></ol>'));

    const tasks = renderMarkdown('- [x] 已完成\n- [ ] 未完成');
    assert.ok(tasks.includes('class="task-list"'));
    assert.ok(tasks.includes('<input type="checkbox" disabled checked> 已完成'));
    assert.ok(tasks.includes('<input type="checkbox" disabled> 未完成'));
  });

  test('表格与对齐', () => {
    const html = renderMarkdown('| 名称 | 数量 |\n| :--- | ---: |\n| 苹果 | 3 |');
    assert.ok(html.includes('<th class="align-left">名称</th>'));
    assert.ok(html.includes('<th class="align-right">数量</th>'));
    assert.ok(html.includes('<td class="align-left">苹果</td>'));
  });

  test('引用与段落换行', () => {
    assert.equal(renderMarkdown('> 引用文字'), '<blockquote><p>引用文字</p></blockquote>');
    assert.equal(renderMarkdown('第一行\n第二行'), '<p>第一行<br>第二行</p>');
  });

  test('空输入与非字符串输入不会报错', () => {
    assert.equal(renderMarkdown(''), '');
    assert.equal(renderMarkdown(null), '');
    assert.doesNotThrow(() => renderMarkdown('```\n未闭合的代码块'));
  });
});

describe('日期工具', () => {
  test('日期加减与差值按日历天计算', () => {
    assert.equal(addDays('2026-02-27', 2), '2026-03-01');
    assert.equal(diffDays('2026-03-01', '2026-02-27'), -2);
    assert.equal(weekdayName('2026-01-05'), '周一');
  });

  test('相对日期标签', () => {
    assert.equal(dayLabel('2026-06-11', '2026-06-11'), '今天');
    assert.equal(dayLabel('2026-06-12', '2026-06-11'), '明天');
    assert.equal(dayLabel('2026-06-10', '2026-06-11'), '昨天');
    assert.equal(dayLabel('2026-06-15', '2026-06-11'), '6月15日 周一');
  });

  test('到期提示的语气', () => {
    assert.deepEqual(dueInfo('2026-06-09', '2026-06-11'), { label: '逾期 2 天', tone: 'overdue' });
    assert.deepEqual(dueInfo('2026-06-11', '2026-06-11'), { label: '今天到期', tone: 'today' });
    assert.equal(dueInfo('2026-06-12', '2026-06-11').tone, 'soon');
    assert.equal(dueInfo('2026-08-01', '2026-06-11').tone, 'later');
  });

  test('相对时间', () => {
    const now = new Date(2026, 5, 11, 15, 0, 0);
    assert.equal(relativeTime(new Date(2026, 5, 11, 14, 59, 30).toISOString(), now), '刚刚');
    assert.equal(relativeTime(new Date(2026, 5, 11, 14, 40, 0).toISOString(), now), '20 分钟前');
    assert.equal(relativeTime(new Date(2026, 5, 11, 9, 0, 0).toISOString(), now), '6 小时前');
    assert.equal(relativeTime(new Date(2026, 5, 10, 9, 5, 0).toISOString(), now), '昨天 09:05');
  });
});

describe('任务与待办规则', () => {
  const task = (overrides) => ({
    id: overrides.id,
    title: overrides.id,
    status: 'todo',
    priority: 'none',
    project: '',
    tags: [],
    dueDate: null,
    position: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    items: [],
    ...overrides,
  });

  test('列表排序：优先级、截止日期、手动顺序', () => {
    const list = [
      task({ id: 'low-soon', priority: 'low', dueDate: '2026-06-12' }),
      task({ id: 'high-late', priority: 'high', dueDate: '2026-07-01' }),
      task({ id: 'high-soon', priority: 'high', dueDate: '2026-06-12' }),
      task({ id: 'none-nodate', priority: 'none' }),
    ];
    const ids = [...list].sort(compareTasks).map((t) => t.id);
    assert.deepEqual(ids, ['high-soon', 'high-late', 'low-soon', 'none-nodate']);
  });

  test('需要关注的任务：逾期优先，已完成的不列出', () => {
    const today = '2026-06-11';
    const list = [
      task({ id: 'done-overdue', status: 'done', dueDate: '2026-06-01' }),
      task({ id: 'today', dueDate: today }),
      task({ id: 'overdue', dueDate: '2026-06-05' }),
      task({ id: 'doing', status: 'doing' }),
      task({ id: 'future', dueDate: '2026-09-01' }),
    ];
    assert.deepEqual(
      attentionTasks(list, today).map((t) => t.id),
      ['overdue', 'today', 'doing'],
    );
  });

  test('待办：当天未完成在前，已完成在后', () => {
    const todos = [
      { id: 'b', date: '2026-06-11', done: true, position: 0, createdAt: '2026-01-02' },
      { id: 'a', date: '2026-06-11', done: false, position: 1, createdAt: '2026-01-01' },
      { id: 'c', date: '2026-06-11', done: false, position: 0, createdAt: '2026-01-03' },
      { id: 'other', date: '2026-06-10', done: false, position: 0, createdAt: '2026-01-01' },
    ];
    assert.deepEqual(todosForDay(todos, '2026-06-11').map((t) => t.id), ['c', 'a', 'b']);
  });

  test('结转候选：只包含之前日期的未完成待办', () => {
    const todos = [
      { id: 'old-done', date: '2026-06-09', done: true, position: 0 },
      { id: 'old-open', date: '2026-06-10', done: false, position: 0 },
      { id: 'older-open', date: '2026-06-08', done: false, position: 0 },
      { id: 'today-open', date: '2026-06-11', done: false, position: 0 },
    ];
    assert.deepEqual(carryOverTodos(todos, '2026-06-11').map((t) => t.id), ['older-open', 'old-open']);
  });

  test('项目与标签汇总', () => {
    const tasks = [
      task({ id: 'p1', project: '产品', tags: ['Design', '紧急'] }),
      task({ id: 'p2', project: '产品', status: 'done', tags: ['design'] }),
      task({ id: 'p3', project: '', tags: [] }),
    ];
    const notes = [{ project: '产品', tags: ['design'] }];
    const projects = projectSummary(tasks, notes);
    assert.deepEqual(projects, [{ name: '产品', openTasks: 1, notes: 1 }]);
    const tags = tagSummary([...tasks, ...notes]);
    assert.equal(tags[0].count, 3);
    assert.equal(tags[0].name, 'Design');
  });
});

describe('文本与搜索', () => {
  test('去除 Markdown 语法生成预览', () => {
    assert.equal(stripMarkdown('# 标题\n- **重点** [链接](https://a.b)'), '标题 重点 链接');
    assert.equal(snippet('x'.repeat(100), 10), 'xxxxxxxxxx…');
  });

  test('多词搜索要求每个词都出现', () => {
    const terms = parseTerms('  周报  复盘 ');
    assert.deepEqual(terms, ['周报', '复盘']);
    assert.equal(matchesTerms(terms, ['本周周报', '包含复盘内容']), true);
    assert.equal(matchesTerms(terms, ['本周周报']), false);
    assert.equal(matchesTerms([], ['anything']), true);
  });
});
