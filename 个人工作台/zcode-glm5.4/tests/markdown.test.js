// Markdown 渲染器：语法、中文标点、歧义用例、安全、纯文本辅助函数、鲁棒性。
import test from 'node:test';
import assert from 'node:assert/strict';

import { excerpt, highlight, renderMarkdown, stripMarkdown, toc } from '../public/assets/js/features/notes/markdown.js';

const md = (src, options) => renderMarkdown(src, options);
// 只看结构时关掉高亮
const plain = (src) => renderMarkdown(src, { highlight: false });

test('标题', () => {
  assert.equal(md('# 一级'), '<h1>一级</h1>');
  assert.equal(md('###### 六级'), '<h6>六级</h6>');
  assert.equal(md('## 标题 ##'), '<h2>标题</h2>');
  assert.equal(md('## 标题##'), '<h2>标题##</h2>');
  assert.equal(md('   ### 前面有空格'), '<h3>前面有空格</h3>');
  // 中文常不加空格
  assert.equal(md('##本周计划'), '<h2>本周计划</h2>');
  // 井号后面紧跟英文不算标题
  assert.equal(md('#hashtag 不是标题'), '<p>#hashtag 不是标题</p>');
  assert.equal(md('####### 七个井号'), '<p>####### 七个井号</p>');
  assert.equal(md('#'), '<h1></h1>');
  assert.equal(md('# C# 笔记'), '<h1>C# 笔记</h1>');
});

test('段落与换行', () => {
  assert.equal(md('第一段'), '<p>第一段</p>');
  assert.equal(md('第一行\n第二行'), '<p>第一行 第二行</p>');
  assert.equal(md('第一行  \n第二行'), '<p>第一行<br>第二行</p>');
  assert.equal(md('第一行\\\n第二行'), '<p>第一行<br>第二行</p>');
  assert.equal(md('第一段\n\n第二段'), '<p>第一段</p>\n<p>第二段</p>');
  assert.equal(md('第一段\n\n\n\n   \n第二段'), '<p>第一段</p>\n<p>第二段</p>');
  assert.equal(md('a\n\n> 引用'), '<p>a</p>\n<blockquote>\n<p>引用</p>\n</blockquote>');
});

test('行内格式', () => {
  assert.equal(md('**粗体**'), '<p><strong>粗体</strong></p>');
  assert.equal(md('__粗体__'), '<p><strong>粗体</strong></p>');
  assert.equal(md('*斜体*'), '<p><em>斜体</em></p>');
  assert.equal(md('_斜体_'), '<p><em>斜体</em></p>');
  assert.equal(md('***粗斜体***'), '<p><em><strong>粗斜体</strong></em></p>');
  assert.equal(md('~~删除线~~'), '<p><del>删除线</del></p>');
  assert.equal(md('**粗体里有*斜体*文本**'), '<p><strong>粗体里有<em>斜体</em>文本</strong></p>');
  assert.equal(md('*斜体里有**粗体**文本*'), '<p><em>斜体里有<strong>粗体</strong>文本</em></p>');
  assert.equal(md('**a*b*c**'), '<p><strong>a<em>b</em>c</strong></p>');
  assert.equal(md('*a*b*c*'), '<p><em>a</em>b<em>c</em></p>');
  // 单词中间的下划线不是强调
  assert.equal(md('snake_case_word'), '<p>snake_case_word</p>');
  assert.equal(md('a_b_c'), '<p>a_b_c</p>');
  // 星号可以夹在单词中间
  assert.equal(md('a*b*c'), '<p>a<em>b</em>c</p>');
  // 没配对的原样保留
  assert.equal(md('一个 * 星号'), '<p>一个 * 星号</p>');
  assert.equal(md('2 * 3 * 4'), '<p>2 * 3 * 4</p>');
  assert.equal(md('*没闭合'), '<p>*没闭合</p>');
  assert.equal(md('~~只有一只波浪~~更多~~'), '<p><del>只有一只波浪</del>更多~~</p>');
});

test('中文标点旁边的强调', () => {
  assert.equal(md('**加粗**，后面是逗号'), '<p><strong>加粗</strong>，后面是逗号</p>');
  assert.equal(md('前面是中文（*斜体*）后面'), '<p>前面是中文（<em>斜体</em>）后面</p>');
  assert.equal(md('标题：**「重点」**。'), '<p>标题：<strong>「重点」</strong>。</p>');
  assert.equal(md('这是_下划线_吗？'), '<p>这是<em>下划线</em>吗？</p>');
  assert.equal(md('「**注意**」「**这里**」'), '<p>「<strong>注意</strong>」「<strong>这里</strong>」</p>');
});

test('行内代码', () => {
  assert.equal(md('用 `console.log()` 输出'), '<p>用 <code>console.log()</code> 输出</p>');
  assert.equal(md('`` 代码里有 ` 反引号 ``'), '<p><code>代码里有 ` 反引号</code></p>');
  assert.equal(md('`<script>alert(1)</script>`'), '<p><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></p>');
  assert.equal(md('`*不会被解析*`'), '<p><code>*不会被解析*</code></p>');
  assert.equal(md('代码里有 **粗体** 标记'), '<p>代码里有 <strong>粗体</strong> 标记</p>');
  assert.equal(md('`a<b` 和 `c>d`'), '<p><code>a&lt;b</code> 和 <code>c&gt;d</code></p>');
  // 没闭合的反引号当普通字符
  assert.equal(md('一个 ` 反引号'), '<p>一个 ` 反引号</p>');
});

test('链接与图片', () => {
  assert.equal(
    md('[案头](https://example.com "标题")'),
    '<p><a href="https://example.com" title="标题" target="_blank" rel="noopener noreferrer">案头</a></p>',
  );
  assert.equal(
    md('![替代文字](https://example.com/a.png)'),
    '<p><img src="https://example.com/a.png" alt="替代文字"></p>',
  );
  assert.equal(
    md('<https://example.com>'),
    '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a></p>',
  );
  assert.equal(
    md('<me@example.com>'),
    '<p><a href="mailto:me@example.com" target="_blank" rel="noopener noreferrer">me@example.com</a></p>',
  );
  assert.equal(
    md('看这里 https://example.com/path?q=1。'),
    '<p>看这里 <a href="https://example.com/path?q=1" target="_blank" rel="noopener noreferrer">https://example.com/path?q=1</a>。</p>',
  );
  assert.equal(
    md('(https://example.com)'),
    '<p>(<a href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a>)</p>',
  );
  assert.equal(md('[带 **格式** 的链接](/relative/path)'), '<p><a href="/relative/path" target="_blank" rel="noopener noreferrer">带 <strong>格式</strong> 的链接</a></p>');
  assert.equal(md('[链接](https://example.com/a_(b))'), '<p><a href="https://example.com/a_(b)" target="_blank" rel="noopener noreferrer">链接</a></p>');
  assert.equal(md('相对路径 ../images/a.png 不成链接'), '<p>相对路径 ../images/a.png 不成链接</p>');
  // 没闭合的方括号、括号
  assert.equal(md('[没闭合的链接'), '<p>[没闭合的链接</p>');
  assert.equal(md('[文字](没有括号'), '<p>[文字](没有括号</p>');
  assert.equal(md('[文字](带 空格 的地址)'), '<p>[文字](带 空格 的地址)</p>');
  assert.equal(md('链接里的 [嵌套] 文字'), '<p>链接里的 [嵌套] 文字</p>');
});

test('无序列表', () => {
  assert.equal(md('- 甲\n- 乙'), '<ul>\n<li>甲</li>\n<li>乙</li>\n</ul>');
  assert.equal(md('* 甲\n* 乙'), '<ul>\n<li>甲</li>\n<li>乙</li>\n</ul>');
  assert.equal(md('+ 甲'), '<ul>\n<li>甲</li>\n</ul>');
  // 紧凑 / 松散
  assert.equal(md('- 甲\n\n- 乙'), '<ul>\n<li>\n<p>甲</p>\n</li>\n<li>\n<p>乙</p>\n</li>\n</ul>');
  // 嵌套
  assert.equal(md('- 甲\n  - 甲一\n  - 甲二\n- 乙'), '<ul>\n<li>甲\n<ul>\n<li>甲一</li>\n<li>甲二</li>\n</ul>\n</li>\n<li>乙</li>\n</ul>');
  assert.equal(md('- 甲\n    - 缩进四格的子项'), '<ul>\n<li>甲\n<ul>\n<li>缩进四格的子项</li>\n</ul>\n</li>\n</ul>');
  // 多行条目
  assert.equal(md('- 第一行\n  第二行'), '<ul>\n<li>第一行 第二行</li>\n</ul>');
  assert.equal(md('- 第一行\n没有缩进的第二行'), '<ul>\n<li>第一行 没有缩进的第二行</li>\n</ul>');
  // 不同的项目符号是两个列表
  assert.equal(md('- 甲\n* 乙'), '<ul>\n<li>甲</li>\n</ul>\n<ul>\n<li>乙</li>\n</ul>');
  assert.equal(md('-\n'), '<ul>\n<li></li>\n</ul>');
});

test('有序列表', () => {
  assert.equal(md('1. 甲\n2. 乙'), '<ol>\n<li>甲</li>\n<li>乙</li>\n</ol>');
  assert.equal(md('1) 甲'), '<ol>\n<li>甲</li>\n</ol>');
  assert.equal(md('3. 丙\n4. 丁'), '<ol start="3">\n<li>丙</li>\n<li>丁</li>\n</ol>');
  // 列表项里带代码块和段落
  assert.equal(
    plain('1. 步骤一\n\n   ```js\n   a()\n   ```\n2. 步骤二').replace(/<span class="tok-\w+">/g, '').replace(/<\/span>/g, ''),
    '<ol>\n<li>\n<p>步骤一</p>\n<div class="md-code" data-lang="js"><pre><code class="language-js">a()</code></pre></div>\n</li>\n<li>\n<p>步骤二</p>\n</li>\n</ol>',
  );
});

test('任务列表', () => {
  assert.equal(md('- [ ] 待办'), '<ul>\n<li class="md-task" data-checked="false"><input type="checkbox" disabled> 待办</li>\n</ul>');
  assert.equal(md('- [x] 已完成'), '<ul>\n<li class="md-task md-task-done" data-checked="true"><input type="checkbox" disabled checked> 已完成</li>\n</ul>');
  assert.equal(md('- [X] 大写也算'), '<ul>\n<li class="md-task md-task-done" data-checked="true"><input type="checkbox" disabled checked> 大写也算</li>\n</ul>');
  assert.equal(md('- [不是任务] 普通条目'), '<ul>\n<li>[不是任务] 普通条目</li>\n</ul>');
});

test('引用', () => {
  assert.equal(md('> 引用'), '<blockquote>\n<p>引用</p>\n</blockquote>');
  assert.equal(md('> 第一行\n> 第二行'), '<blockquote>\n<p>第一行 第二行</p>\n</blockquote>');
  assert.equal(md('> 第一段\n>\n> 第二段'), '<blockquote>\n<p>第一段</p>\n<p>第二段</p>\n</blockquote>');
  assert.equal(md('> 外层\n> > 内层'), '<blockquote>\n<p>外层</p>\n<blockquote>\n<p>内层</p>\n</blockquote>\n</blockquote>');
  assert.equal(md('> 没写尖括号的延续行'), '<blockquote>\n<p>没写尖括号的延续行</p>\n</blockquote>');
  assert.equal(md('> 第一行\n延续行\n\n后面'), '<blockquote>\n<p>第一行 延续行</p>\n</blockquote>\n<p>后面</p>');
  assert.equal(md('> 引用里的 **格式**'), '<blockquote>\n<p>引用里的 <strong>格式</strong></p>\n</blockquote>');
});

test('代码块', () => {
  assert.equal(
    plain('```js\nconst a = 1;\n```'),
    '<div class="md-code" data-lang="js"><pre><code class="language-js">const a = 1;</code></pre></div>',
  );
  // 默认带高亮
  assert.equal(
    md('```js\nconst a = 1;\n```'),
    '<div class="md-code" data-lang="js"><pre><code class="language-js"><span class="tok-kw">const</span> a = <span class="tok-num">1</span>;</code></pre></div>',
  );
  assert.equal(
    plain('```\n plain \n```'),
    '<div class="md-code" data-lang=""><pre><code> plain </code></pre></div>',
  );
  assert.equal(
    plain('~~~python\nprint("hi")\n~~~'),
    '<div class="md-code" data-lang="python"><pre><code class="language-python">print(&quot;hi&quot;)</code></pre></div>',
  );
  assert.equal(/data-lang="js"/.test(plain('```js title="a.js"\nx\n```')), true);
  // 没闭合的围栏：一直吃到底
  assert.equal(plain('```\na < b\n```` ``'), '<div class="md-code" data-lang=""><pre><code>a &lt; b\n```` ``</code></pre></div>');
  assert.equal(plain('```html\n<script>alert(1)</script>\n```'), '<div class="md-code" data-lang="html"><pre><code class="language-html">&lt;script&gt;alert(1)&lt;/script&gt;</code></pre></div>');
});

test('表格', () => {
  assert.equal(
    md('| 名称 | 数量 |\n| --- | ---: |\n| 甲 | 1 |\n| 乙 | 2 |'),
    '<div class="md-table"><table>\n<thead>\n<tr><th>名称</th><th style="text-align:right">数量</th></tr>\n</thead>\n<tbody>\n<tr><td>甲</td><td style="text-align:right">1</td></tr>\n<tr><td>乙</td><td style="text-align:right">2</td></tr>\n</tbody>\n</table></div>',
  );
  assert.equal(
    md('名称 | 数量\n:---: | ---\n甲 | **1**'),
    '<div class="md-table"><table>\n<thead>\n<tr><th style="text-align:center">名称</th><th>数量</th></tr>\n</thead>\n<tbody>\n<tr><td style="text-align:center">甲</td><td><strong>1</strong></td></tr>\n</tbody>\n</table></div>',
  );
  // 单元格里转义的竖线
  assert.equal(md('| a | b |\n| --- | --- |\n| x \\| y | z |').includes('<td>x | y</td><td>z</td>'), true);
  assert.equal(md('| a\\|b |\n| --- |\n| c |').includes('<th>a|b</th>'), true);
  // 列数不够的补齐、多出的丢弃
  assert.equal(md('| a | b |\n| --- | --- |\n| 1 |').includes('<tr><td>1</td><td></td></tr>'), true);
  // 表头与分隔行列数不一致：不是表格
  assert.equal(md('| a | b |\n| --- |\n| 1 | 2 |').includes('<table>'), false);
  // 分隔行里没有竖线：不是表格
  assert.equal(md('标题\n---'), '<p>标题</p>\n<hr>');
  // 段落后面紧跟的表格
  assert.equal(md('说明文字\n\n| a |\n| --- |\n| 1 |').includes('<table>'), true);
  assert.equal(md('| a |\n| --- |\n第一行\n\n第二段').includes('<td>第一行</td>'), true);
});

test('分隔线与歧义', () => {
  assert.equal(md('---'), '<hr>');
  assert.equal(md('***'), '<hr>');
  assert.equal(md('___'), '<hr>');
  assert.equal(md('- - -'), '<hr>');
  assert.equal(md(' * * * '), '<hr>');
  assert.equal(md('--'), '<p>--</p>');
  assert.equal(md('- -'), '<ul>\n<li>-</li>\n</ul>');
  // 看着像分隔线，其实是列表项以粗体开头
  assert.equal(md('* **粗体** 文字'), '<ul>\n<li><strong>粗体</strong> 文字</li>\n</ul>');
});

test('转义', () => {
  assert.equal(md('\\* 不是斜体 \\*'), '<p>* 不是斜体 *</p>');
  assert.equal(md('\\# 不是标题'), '<p># 不是标题</p>');
  assert.equal(md('a \\& b'), '<p>a &amp; b</p>');
  assert.equal(md('\\<不是自动链接>'), '<p>&lt;不是自动链接&gt;</p>');
});

test('安全：原始 HTML 一律转义', () => {
  assert.equal(md('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(md('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(md('<b>粗</b>'), '<p>&lt;b&gt;粗&lt;/b&gt;</p>');
  assert.equal(md('a &lt;script&gt; b'), '<p>a &amp;lt;script&amp;gt; b</p>');
  assert.equal(md('# <i>标题</i>'), '<h1>&lt;i&gt;标题&lt;/i&gt;</h1>');
  assert.equal(md('> <iframe src="x"></iframe>'), '<blockquote>\n<p>&lt;iframe src=&quot;x&quot;&gt;&lt;/iframe&gt;</p>\n</blockquote>');
});

test('安全：危险地址一律去掉', () => {
  assert.equal(md('[点我](javascript:alert(1))'), '<p>点我</p>');
  assert.equal(md('[点我](JaVaScRiPt:alert(1))'), '<p>点我</p>');
  assert.equal(md('[点我](java\nscript:alert(1))').includes('<a'), false);
  assert.equal(md('[点我](vbscript:msgbox(1))'), '<p>点我</p>');
  assert.equal(md('[点我](data:text/html;base64,PHNjcmlwdD4=)'), '<p>点我</p>');
  assert.equal(md('![图](javascript:alert(1))'), '<p><img alt="图"></p>');
  assert.equal(md('![图](data:text/html;base64,xxx)'), '<p><img alt="图"></p>');
  assert.equal(md('![图](data:image/png;base64,iVBORw0KGgo=)'), '<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="图"></p>');
  // 带实体的协议头：输出时实体符号会被再转义，不会还原成 javascript:
  assert.equal(md('[x](java&#115;cript:alert(1))').includes('href="java'), false);
});

test('安全：属性注入', () => {
  assert.equal(
    md(String.raw`[a](https://e.com "x\" onmouseover=\"alert(1)")`),
    '<p><a href="https://e.com" title="x&quot; onmouseover=&quot;alert(1)" target="_blank" rel="noopener noreferrer">a</a></p>',
  );
  // 标题里出现没转义的引号：地址不合法，就不生成链接，也不能漏出事件属性
  const broken = md('[a](https://e.com "x" onmouseover="alert(1)")');
  assert.equal(/<a[^>]*\son\w+=/.test(broken), false);
  assert.equal(md('![x" onerror="alert(1)](https://e.com/a.png)'), '<p><img src="https://e.com/a.png" alt="x&quot; onerror=&quot;alert(1)"></p>');
  assert.equal(md('[a](https://e.com/"><script>)'), '<p><a href="https://e.com/&quot;&gt;&lt;script&gt;" target="_blank" rel="noopener noreferrer">a</a></p>');
});

test('stripMarkdown', () => {
  assert.equal(stripMarkdown('# 标题\n\n**加粗** 和 *斜体*'), '标题\n\n加粗 和 斜体');
  assert.equal(stripMarkdown('- [x] 做完了\n- [ ] 还没做'), '[x] 做完了\n[ ] 还没做');
  assert.equal(stripMarkdown('[链接](https://e.com)'), '链接');
  assert.equal(stripMarkdown('`代码` 和\n\n```js\nvar a\n```'), '代码 和\n\nvar a');
  // 行首的 ``` 是围栏：段落里剩下的反引号配不上对，按原样保留
  assert.equal(stripMarkdown('`代码` 和 ```js\nvar a\n```'), '代码 和 ```js var a');
  assert.equal(stripMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |'), 'a | b\n1 | 2');
  assert.equal(stripMarkdown('> 引用'), '引用');
});

test('excerpt', () => {
  assert.equal(excerpt('# 标题\n\n这是正文的内容。'), '这是正文的内容。');
  assert.equal(excerpt('# 只有标题'), '只有标题');
  assert.equal(excerpt(''), '');
  assert.equal(excerpt(null), '');
  assert.equal(excerpt('短'), '短');
  const long = '字'.repeat(100);
  assert.equal(excerpt(long, 10), '字'.repeat(10) + '…');
  // 代码块不当摘要
  assert.equal(excerpt('```\ncode\n```\n\n真正的正文'), '真正的正文');
  assert.equal(excerpt('```\n只有代码\n```'), '只有代码');
});

test('toc', () => {
  assert.deepEqual(toc('# 一\n\n## 二 **粗**\n\n### 三\n\n正文\n\n## 四'), [
    { level: 1, text: '一' },
    { level: 2, text: '二 粗' },
    { level: 3, text: '三' },
    { level: 2, text: '四' },
  ]);
  assert.deepEqual(toc('没有标题'), []);
});

test('highlight', () => {
  assert.equal(highlight('const a = 1;', 'js'), '<span class="tok-kw">const</span> a = <span class="tok-num">1</span>;');
  assert.equal(highlight('const a = 1;', 'javascript'), highlight('const a = 1;', 'js'));
  assert.equal(highlight('const a = 1;', 'ts'), highlight('const a = 1;', 'js'));
  assert.equal(highlight('x();', 'js'), '<span class="tok-fn">x</span>();');
  assert.equal(highlight('a1 b2', 'js'), 'a1 b2');
  assert.equal(highlight('getValue()', 'js'), '<span class="tok-fn">getValue</span>()');
  assert.equal(highlight('// 注释\nlet s = "x";', 'js'), '<span class="tok-com">// 注释</span>\n<span class="tok-kw">let</span> s = <span class="tok-str">&quot;x&quot;</span>;');
  assert.equal(highlight('{"a": 1, "b": true}', 'json'), '{<span class="tok-attr">&quot;a&quot;</span>: <span class="tok-num">1</span>, <span class="tok-attr">&quot;b&quot;</span>: <span class="tok-kw">true</span>}');
  assert.equal(highlight('def f(x):\n    return None', 'python'), '<span class="tok-kw">def</span> <span class="tok-fn">f</span>(x):\n    <span class="tok-kw">return</span> <span class="tok-kw">None</span>');
  assert.equal(highlight('SELECT * FROM t', 'sql'), '<span class="tok-kw">SELECT</span> * <span class="tok-kw">FROM</span> t');
  assert.equal(highlight('.a { color: #fff; }', 'css'), '.a { <span class="tok-attr">color</span>: <span class="tok-num">#fff</span>; }');
  assert.equal(highlight('<a href="x">hi</a>', 'html'), '<span class="tok-tag">&lt;a</span> <span class="tok-attr">href</span>=<span class="tok-str">&quot;x&quot;</span><span class="tok-tag">&gt;</span>hi<span class="tok-tag">&lt;/a</span><span class="tok-tag">&gt;</span>');
  assert.equal(highlight('echo "$HOME" # 说明', 'bash'), '<span class="tok-fn">echo</span> <span class="tok-str">&quot;$HOME&quot;</span> <span class="tok-com"># 说明</span>');
  assert.equal(highlight('x < y', 'unknown-lang'), null);
  assert.equal(highlight('x', ''), null);
  // 高亮结果本身必须是转义过的
  assert.equal(highlight('a < b && c > d', 'js').includes('<span'), false);
  assert.equal(highlight('"</span><script>"', 'js'), '<span class="tok-str">&quot;&lt;/span&gt;&lt;script&gt;&quot;</span>');
});

test('鲁棒性：空输入、未闭合语法、深嵌套', () => {
  assert.equal(md(''), '');
  assert.equal(md(null), '');
  assert.equal(md(undefined), '');
  assert.equal(md('\n\n\n'), '');
  assert.equal(md('   '), '');
  assert.doesNotThrow(() => md('*'.repeat(50)));
  assert.doesNotThrow(() => md('['.repeat(50) + ']'.repeat(50)));
  assert.doesNotThrow(() => md('['.repeat(60) + '](x)'));
  assert.doesNotThrow(() => md('> '.repeat(40) + '深'));
  assert.doesNotThrow(() => md('- '.repeat(40) + '深'));
  assert.doesNotThrow(() => md('[a](<'.repeat(30)));
  assert.doesNotThrow(() => md('`'.repeat(7)));
  assert.doesNotThrow(() => md('|'.repeat(40) + '\n| --- |'));
  // 只有空白的行算空行；制表符展开成空格
  assert.equal(md('中文\n   \n混合\tTab'), '<p>中文</p>\n<p>混合    Tab</p>');
});

test('性能：100KB 文本要在几十毫秒内', () => {
  const src = ('这是一段普通的中文段落，包含 **粗体**、*斜体* 和 [链接](https://example.com)。\n\n- 列表项 `code`\n- 另一项\n\n').repeat(1400);
  assert.ok(src.length > 100000);
  const started = performance.now();
  const html = renderMarkdown(src);
  const elapsed = performance.now() - started;
  assert.ok(html.length > src.length);
  assert.ok(elapsed < 400, `耗时 ${elapsed.toFixed(0)}ms`);
});

test('选项', () => {
  assert.equal(renderMarkdown('```js\nconst a = 1;\n```', { highlight: false }).includes('tok-'), false);
  assert.equal(renderMarkdown('```js\nconst a = 1;\n```').includes('tok-kw'), true);
  assert.equal(renderMarkdown('[a](https://e.com)', { linkTarget: null }), '<p><a href="https://e.com">a</a></p>');
});
