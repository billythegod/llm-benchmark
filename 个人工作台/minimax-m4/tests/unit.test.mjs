// 纯逻辑单元测试：日期计算与快速添加的自然语言解析。
// 通过 rolldown 把 TypeScript 源码打成一个临时 ESM 包再导入，不需要额外的测试运行器。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { rolldown } from 'rolldown';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let outDir;
let date;
let nlp;

before(async () => {
  outDir = mkdtempSync(path.join(tmpdir(), 'workbench-unit-'));
  const bundle = await rolldown({
    input: { date: path.join(ROOT, 'src/lib/date.ts'), nlp: path.join(ROOT, 'src/lib/nlp.ts') },
    logLevel: 'silent',
  });
  await bundle.write({ dir: outDir, format: 'esm', entryFileNames: '[name].mjs' });
  await bundle.close();
  date = await import(pathToFileURL(path.join(outDir, 'date.mjs')).href);
  nlp = await import(pathToFileURL(path.join(outDir, 'nlp.mjs')).href);
});

after(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

// 2026-12-04 是星期五
const TODAY = '2026-12-04';

test('日期加减', () => {
  assert.equal(date.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(date.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(date.addDays('2024-03-01', -1), '2024-02-29', '闰年');
  assert.equal(date.addMonths('2026-01-31', 1), '2026-02-28', '月底不会溢出到下个月');
  assert.equal(date.addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(date.addMonths('2026-12-15', -12), '2025-12-15');
  assert.equal(date.diffDays('2026-12-10', '2026-12-04'), 6);
  assert.equal(date.diffDays('2026-12-04', '2026-12-10'), -6);
  assert.equal(date.endOfMonth('2026-02-10'), '2026-02-28');
  assert.equal(date.isWeekend('2026-12-05'), true);
  assert.equal(date.isWeekend('2026-12-04'), false);
});

test('周与月视图', () => {
  assert.equal(date.startOfWeek('2026-12-04', 1), '2026-11-30');
  assert.equal(date.startOfWeek('2026-12-04', 0), '2026-11-29');
  assert.equal(date.endOfWeek('2026-12-04', 1), '2026-12-06');
  assert.equal(date.weekdayShort('2026-12-04'), '周五');
  assert.equal(date.weekdayFull('2026-12-04'), '星期五');
  const grid = date.monthGrid(2026, 11, 1);
  assert.equal(grid.length, 42);
  assert.equal(grid[0].date, '2026-11-30');
  assert.equal(grid[0].inMonth, false);
  assert.equal(grid[1].date, '2026-12-01');
  assert.equal(grid[1].inMonth, true);
  assert.equal(grid[41].date, '2027-01-10');
  assert.deepEqual(date.weekdayHeaders(1), ['一', '二', '三', '四', '五', '六', '日']);
});

test('日期标签与语气', () => {
  assert.deepEqual(date.dueInfo('2026-12-01', TODAY), { label: '逾期 3 天', tone: 'overdue' });
  assert.deepEqual(date.dueInfo('2026-12-03', TODAY), { label: '昨天', tone: 'overdue' });
  assert.deepEqual(date.dueInfo(TODAY, TODAY), { label: '今天', tone: 'today' });
  assert.deepEqual(date.dueInfo('2026-12-05', TODAY), { label: '明天', tone: 'soon' });
  assert.deepEqual(date.dueInfo('2026-12-06', TODAY), { label: '后天', tone: 'soon' });
  assert.deepEqual(date.dueInfo('2026-12-09', TODAY), { label: '周三', tone: 'future' });
  assert.deepEqual(date.dueInfo('2026-12-20', TODAY), { label: '12月20日', tone: 'future' });
  assert.deepEqual(date.dueInfo('2027-01-05', TODAY), { label: '2027/1/5', tone: 'future' });
  assert.deepEqual(date.dueInfo(null, TODAY), { label: '', tone: 'none' });
});

test('今天需要处理的任务', () => {
  const open = { status: 'todo', scheduledDate: null, dueDate: null };
  assert.equal(date.isDueToday({ ...open, scheduledDate: TODAY }, TODAY), true);
  assert.equal(date.isDueToday({ ...open, dueDate: TODAY }, TODAY), true);
  assert.equal(date.isDueToday({ ...open, dueDate: '2026-12-01' }, TODAY), true, '逾期');
  assert.equal(date.isDueToday({ ...open, dueDate: '2026-12-01', scheduledDate: '2026-12-10' }, TODAY), false, '已改期到未来');
  assert.equal(date.isDueToday({ ...open, scheduledDate: '2026-12-01' }, TODAY), true, '原计划在更早的日子');
  assert.equal(date.isDueToday({ ...open, scheduledDate: '2026-12-10' }, TODAY), false);
  assert.equal(date.isDueToday({ status: 'done', scheduledDate: TODAY, dueDate: null }, TODAY), false);
});

test('重复任务的下一次', () => {
  assert.equal(date.nextOccurrence('2026-12-04', 'daily', TODAY), '2026-12-05');
  assert.equal(date.nextOccurrence('2026-12-04', 'weekly', TODAY), '2026-12-11');
  assert.equal(date.nextOccurrence('2026-12-04', 'monthly', TODAY), '2027-01-04');
  assert.equal(date.nextOccurrence('2026-12-04', 'yearly', TODAY), '2027-12-04');
  assert.equal(date.nextOccurrence('2026-12-04', 'weekdays', TODAY), '2026-12-07', '周五的下个工作日是周一');
  assert.equal(date.nextOccurrence('2026-12-05', 'weekdays', TODAY), '2026-12-07', '周六顺延到周一');
  assert.equal(date.nextOccurrence('2026-11-20', 'daily', TODAY), '2026-12-05', '逾期任务从今天往后推');
  assert.equal(date.nextOccurrence('2026-11-20', 'weekly', TODAY), '2026-12-11');
});

test('时间与时长格式化', () => {
  assert.equal(date.timeToMinutes('09:30'), 570);
  assert.equal(date.minutesToTime(570), '09:30');
  assert.equal(date.minutesToTime(24 * 60 + 5), '23:59');
  assert.equal(date.formatClock(1500), '25:00');
  assert.equal(date.formatClock(-3), '00:00');
  assert.equal(date.formatDuration(45), '45 分钟');
  assert.equal(date.formatDuration(90), '1 小时 30 分');
  assert.equal(date.formatDurationShort(90), '1h30m');
  assert.equal(date.formatFullDate(TODAY), '12月4日 星期五');
});

const parse = (text) => nlp.parseTaskInput(text, TODAY);
const labels = (text) => parse(text).tokens.map((t) => t.label);

test('解析：标题与各类标记', () => {
  const result = parse('写周报 明天 下午3点 45分钟 !高 #汇报 @工作');
  assert.equal(result.title, '写周报');
  assert.equal(result.date, '2026-12-05');
  assert.equal(result.startTime, '15:00');
  assert.equal(result.estimateMinutes, 45);
  assert.equal(result.priority, 3);
  assert.deepEqual(result.tagNames, ['汇报']);
  assert.equal(result.projectName, '工作');
  assert.deepEqual(labels('写周报 明天 下午3点 45分钟 !高 #汇报 @工作'), [
    '明天',
    '15:00',
    '45 分钟',
    '高优先级',
    '汇报',
    '工作',
  ]);
});

test('解析：相对日期', () => {
  assert.equal(parse('今天 写').date, TODAY);
  assert.equal(parse('明天 写').date, '2026-12-05');
  assert.equal(parse('后天 写').date, '2026-12-06');
  assert.equal(parse('大后天 写').date, '2026-12-07');
  assert.equal(parse('下周一 写').date, '2026-12-07');
  assert.equal(parse('周三 写').date, '2026-12-09');
  assert.equal(parse('本周日 写').date, '2026-12-06');
  assert.equal(parse('3天后 写').date, '2026-12-07');
  assert.equal(parse('2周后 写').date, '2026-12-18');
  assert.equal(parse('月底 写').date, '2026-12-31');
  assert.equal(parse('下个月 写').date, '2027-01-04');
  assert.equal(parse('周末 写').date, '2026-12-05');
  assert.equal(parse('12/20 体检').date, '2026-12-20');
  assert.equal(parse('1/5 体检').date, '2027-01-05', '已过去的月日顺延到明年');
  assert.equal(parse('2026-12-31 体检').date, '2026-12-31');
  assert.equal(parse('2026年12月31日 体检').date, '2026-12-31');
  assert.equal(parse('12月20日 体检').date, '2026-12-20');
});

test('解析：无效日期不会被吞掉', () => {
  const result = parse('2026-02-30 开会');
  assert.equal(result.date, null);
  assert.equal(result.title, '2026-02-30 开会');
  assert.equal(parse('13/40 开会').date, null);
});

test('解析：时间', () => {
  assert.equal(parse('9:00 站会').startTime, '09:00');
  assert.equal(parse('14:30 站会').startTime, '14:30');
  assert.equal(parse('下午3点 站会').startTime, '15:00');
  assert.equal(parse('晚上8点30 站会').startTime, '20:30');
  assert.equal(parse('9点半 站会').startTime, '09:30');
  assert.equal(parse('中午12点 吃饭').startTime, '12:00');
  assert.equal(parse('凌晨12点 睡觉').startTime, '00:00');
  assert.equal(parse('25:00 站会').startTime, null);
  assert.equal(parse('25:00 站会').title, '25:00 站会');
  assert.equal(parse('第3章 读书').startTime, null, '没有时间分隔符不应被当作时间');
});

test('解析：时长', () => {
  assert.equal(parse('整理 45分钟').estimateMinutes, 45);
  assert.equal(parse('整理 1.5h').estimateMinutes, 90);
  assert.equal(parse('整理 1小时30分').estimateMinutes, 90);
  assert.equal(parse('整理 ~30m').estimateMinutes, 30);
  assert.equal(parse('整理 2小时').estimateMinutes, 120);
});

test('解析：优先级、标签、项目、重复', () => {
  assert.equal(parse('!高 修复').priority, 3);
  assert.equal(parse('!中 修复').priority, 2);
  assert.equal(parse('!低 修复').priority, 1);
  assert.equal(parse('!! 修复').priority, 3);
  assert.equal(parse('！高 修复').priority, 3, '全角感叹号');
  assert.equal(parse('修复').priority, null);
  assert.deepEqual(parse('#前端 #紧急 修复').tagNames, ['前端', '紧急']);
  assert.equal(parse('@工作 修复').projectName, '工作');
  assert.equal(parse('每天 背单词').recurrence, 'daily');
  assert.equal(parse('每周 复盘').recurrence, 'weekly');
  assert.equal(parse('每月 报销').recurrence, 'monthly');
  assert.equal(parse('每年 体检').recurrence, 'yearly');
  assert.equal(parse('工作日 打卡').recurrence, 'weekdays');
  assert.equal(parse('工作日安排').recurrence, null, '不是独立的词不应被识别为重复');
  assert.equal(parse('  多余   空格  ').title, '多余 空格');
});

test('解析：同一类型只取第一个', () => {
  const result = parse('明天 后天 开会');
  assert.equal(result.date, '2026-12-05');
  assert.equal(result.title, '开会', '多余的日期词不会残留在标题里');
  assert.deepEqual(result.tokens.map((t) => t.label), ['明天']);
});
