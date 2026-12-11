// 前端核心里与环境无关的部分：日期、快速录入语法、工具函数、状态筛选。
// 这些模块不碰 DOM，可以在 Node 里直接跑。
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addDays, diffDays, dueInfo, fmtDuration, relTime, startOfWeek, toKey, weekday, weekdayChar,
} from '../public/assets/js/core/dates.js';
import { parseNaturalDate, parseQuick, describeParts } from '../public/assets/js/core/parse.js';
import { htmlToText, esc, normalizeTags, sortBy, debounce } from '../public/assets/js/core/util.js';
import { mergeSettings, sel } from '../public/assets/js/core/store.js';

const TODAY = '2026-11-23'; // 周一
const PROJECTS = [
  { id: 'p1', name: '产品迭代' },
  { id: 'p2', name: '内容创作' },
];

test('日期键与 Date 互转（本地时区）', () => {
  assert.equal(toKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(toKey(new Date(2026, 11, 31)), '2026-12-31');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(diffDays('2026-11-30', '2026-11-23'), 7);
  assert.equal(diffDays('2026-11-20', '2026-11-23'), -3);
});

test('星期与周起始', () => {
  assert.equal(weekday('2026-11-23'), 1);
  assert.equal(weekday('2026-11-29'), 7);
  assert.equal(startOfWeek('2026-11-29', 1), '2026-11-23');
  assert.equal(startOfWeek('2026-11-23', 1), '2026-11-23');
  assert.equal(startOfWeek('2026-11-28', 0), '2026-11-22');
  assert.equal(startOfWeek('2026-11-22', 0), '2026-11-22');
});

test('到期日的文字和语气', () => {
  assert.deepEqual(dueInfo(null, TODAY), { text: '', tone: 'none', days: null });
  assert.equal(dueInfo('2026-11-20', TODAY).text, '逾期 3 天');
  assert.equal(dueInfo('2026-11-20', TODAY).tone, 'overdue');
  assert.equal(dueInfo(TODAY, TODAY).text, '今天');
  assert.equal(dueInfo('2026-11-24', TODAY).text, '明天');
  assert.equal(dueInfo('2026-11-27', TODAY).text, '周五');
  assert.equal(dueInfo('2026-11-29', TODAY).text, '周日');
  assert.equal(dueInfo('2026-12-25', TODAY).text, '12月25日');
  // 星期名不能整体错一天：2026-11-23 是周一
  assert.equal(weekdayChar('2026-11-23'), '一');
  assert.equal(weekdayChar('2026-11-29'), '日');
  assert.equal(weekdayChar(new Date(2026, 10, 28)), '六');
});

test('时长与相对时间', () => {
  assert.equal(fmtDuration(0), '00:00');
  assert.equal(fmtDuration(25 * 60000), '25:00');
  assert.equal(fmtDuration(3725000), '1:02:05');
  const now = new Date(2026, 10, 23, 15, 0).getTime();
  assert.equal(relTime(new Date(2026, 10, 23, 14, 58).toISOString(), now), '2 分钟前');
  assert.equal(relTime(new Date(2026, 10, 23, 12, 0).toISOString(), now), '3 小时前');
  assert.equal(relTime(new Date(2026, 10, 22, 9, 30).toISOString(), now), '昨天 09:30');
  assert.equal(relTime(new Date(2026, 10, 1, 9, 30).toISOString(), now), '2026年11月1日 09:30');
});

test('自然日期：相对说法', () => {
  assert.equal(parseNaturalDate('今天', TODAY), TODAY);
  assert.equal(parseNaturalDate('明天', TODAY), '2026-11-24');
  assert.equal(parseNaturalDate('后天', TODAY), '2026-11-25');
  assert.equal(parseNaturalDate('大后天', TODAY), '2026-11-26');
  assert.equal(parseNaturalDate('昨天', TODAY), '2026-11-22');
  assert.equal(parseNaturalDate('3天后', TODAY), '2026-11-26');
  assert.equal(parseNaturalDate('两周后', TODAY), null);
  assert.equal(parseNaturalDate('2周后', TODAY), '2026-12-07');
  assert.equal(parseNaturalDate('月底', TODAY), '2026-11-30');
  assert.equal(parseNaturalDate('下月初', TODAY), '2026-12-01');
});

test('自然日期：星期', () => {
  assert.equal(parseNaturalDate('周一', TODAY), TODAY);
  assert.equal(parseNaturalDate('星期五', TODAY), '2026-11-27');
  assert.equal(parseNaturalDate('周日', TODAY), '2026-11-29');
  // 当天就是周三时，"周三"指今天
  assert.equal(parseNaturalDate('周三', '2026-11-25'), '2026-11-25');
  assert.equal(parseNaturalDate('本周三', TODAY), '2026-11-25');
  assert.equal(parseNaturalDate('下周一', TODAY), '2026-11-30');
  assert.equal(parseNaturalDate('下周日', TODAY), '2026-12-06');
  assert.equal(parseNaturalDate('下下周五', TODAY), '2026-12-11');
  assert.equal(parseNaturalDate('周末', TODAY), '2026-11-28');
  assert.equal(parseNaturalDate('周末', '2026-11-28'), '2026-11-28');
  assert.equal(parseNaturalDate('周末', '2026-11-29'), '2026-12-05');
});

test('自然日期：具体日期', () => {
  assert.equal(parseNaturalDate('12-25', TODAY), '2026-12-25');
  assert.equal(parseNaturalDate('12/25', TODAY), '2026-12-25');
  assert.equal(parseNaturalDate('1月5日', TODAY), '2027-01-05');
  assert.equal(parseNaturalDate('11月20日', TODAY), '2026-11-20');
  assert.equal(parseNaturalDate('2027-01-05', TODAY), '2027-01-05');
  assert.equal(parseNaturalDate('2026/1/5', TODAY), '2026-01-05');
  assert.equal(parseNaturalDate('2月30日', TODAY), null);
  assert.equal(parseNaturalDate('13-01', TODAY), null);
  assert.equal(parseNaturalDate('', TODAY), null);
  assert.equal(parseNaturalDate('随便', TODAY), null);
});

test('快速录入：全部语法', () => {
  const parsed = parseQuick('交周报 #工作 #重要 !高 ^明天 @14:30 /产品', { projects: PROJECTS, today: TODAY });
  assert.equal(parsed.title, '交周报');
  assert.deepEqual(parsed.tags, ['工作', '重要']);
  assert.equal(parsed.priority, 'high');
  assert.equal(parsed.due, '2026-11-24');
  assert.equal(parsed.dueTime, '14:30');
  assert.equal(parsed.projectId, 'p1');
  const labels = describeParts(parsed, PROJECTS).map((part) => part.label);
  assert.deepEqual(labels, ['#工作', '#重要', '高优先级', '到期 明天', '产品迭代', '14:30']);
});

test('快速录入：中文不加空格也能识别标签', () => {
  const a = parseQuick('写周报#工作', { today: TODAY });
  assert.equal(a.title, '写周报');
  assert.deepEqual(a.tags, ['工作']);
  const b = parseQuick('写周报#工作# 明天再说', { today: TODAY });
  assert.equal(b.title, '写周报 明天再说');
  assert.deepEqual(b.tags, ['工作']);
});

test('快速录入：不误伤普通文字', () => {
  for (const raw of ['太棒了!高兴', '加油!', 'C# 笔记', 'A/B 测试 11/23', '写一封 email 给同事']) {
    const parsed = parseQuick(raw, { projects: PROJECTS, today: TODAY });
    assert.equal(parsed.title, raw, raw);
    assert.equal(parsed.priority, 'none', raw);
    assert.equal(parsed.due, null, raw);
    assert.deepEqual(parsed.tags, [], raw);
  }
});

test('快速录入：项目按全名或唯一前缀匹配，匹配不上保留原文', () => {
  assert.equal(parseQuick('写点东西 /内容', { projects: PROJECTS, today: TODAY }).projectId, 'p2');
  assert.equal(parseQuick('写点东西 /不存在的', { projects: PROJECTS, today: TODAY }).projectId, null);
  assert.equal(parseQuick('写点东西 /不存在的', { projects: PROJECTS, today: TODAY }).title, '写点东西 /不存在的');
  // 两个项目都匹配不了前缀时也不猜
  assert.equal(parseQuick('x /产', { projects: [{ id: 'a', name: '产品' }, { id: 'b', name: '产研' }], today: TODAY }).projectId, null);
});

test('快速录入：优先级数字写法与后面的优先', () => {
  assert.equal(parseQuick('a !1', { today: TODAY }).priority, 'high');
  assert.equal(parseQuick('a !2', { today: TODAY }).priority, 'medium');
  assert.equal(parseQuick('a !3', { today: TODAY }).priority, 'low');
  assert.equal(parseQuick('a !高 !低', { today: TODAY }).priority, 'low');
  assert.equal(parseQuick('a !高', { today: TODAY }).title, 'a');
});

test('工具函数', () => {
  assert.equal(esc('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  assert.equal(htmlToText('<p>a &lt; b</p><br>c&quot;d&#39;e&amp;'), 'a < b\n\nc"d\'e&');
  assert.equal(htmlToText('<p>a</p><p>b</p>'), 'a\nb');
  assert.deepEqual(normalizeTags(['#工作', ' 工作 ', '', '生活']), ['工作', '生活']);
  assert.deepEqual(
    sortBy([{ a: 2 }, { a: undefined }, { a: 1 }], (x) => x.a).map((x) => x.a),
    [1, 2, undefined],
  );
});

test('防抖只执行最后一次', async () => {
  let calls = 0;
  const fn = debounce(() => (calls += 1), 20);
  fn();
  fn();
  fn();
  assert.equal(calls, 0);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(calls, 1);
  fn();
  fn.cancel();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(calls, 1);
});

test('设置与默认值合并', () => {
  const merged = mergeSettings({ theme: 'dark', focus: { work: 50 } });
  assert.equal(merged.theme, 'dark');
  assert.equal(merged.accent, 'indigo');
  assert.deepEqual(merged.focus, { work: 50, shortBreak: 5, longBreak: 15, longBreakEvery: 4, autoStartBreaks: false, autoStartFocus: false, sound: true });
  assert.deepEqual(mergeSettings(null).todo, { carryOver: 'ask' });
});

test('标签统计与本周完成数', () => {
  const state = {
    tasks: [{ id: '1', tags: ['工作', '生活'] }, { id: '2', tags: ['工作'], deletedAt: '2026-11-01T00:00:00Z' }],
    notes: [{ id: 'n', tags: ['工作'] }, { id: 'n2', tags: [] }],
    routines: [],
    events: [
      { kind: 'task', at: new Date(2026, 10, 23, 10).toISOString() },
      { kind: 'todo', at: new Date(2026, 10, 22, 10).toISOString() },
      { kind: 'subtask', at: new Date(2026, 10, 22, 11).toISOString() },
      { kind: 'task', at: new Date(2026, 10, 16, 10).toISOString() },
      { kind: 'task', at: new Date(2026, 9, 30, 10).toISOString() },
    ],
  };
  // 已删除的任务不计数
  assert.deepEqual(sel.tagCounts(state), [{ name: '工作', count: 2 }, { name: '生活', count: 1 }]);
  const week = sel.weeklyDone(state, TODAY);
  assert.equal(week.length, 7);
  // 最近 7 天 = 11-17 … 11-23；11-16 的那次已经出了窗口
  assert.deepEqual(week.map((day) => day.count), [0, 0, 0, 0, 0, 1, 1]);
  assert.equal(week[6].key, TODAY);
});
