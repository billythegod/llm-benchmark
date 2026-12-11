// 快速录入语法：把一行输入拆成「标题 + 属性」。
//   #标签                 标签（也支持 #话题# 的写法）
//   !高 / !中 / !低        优先级（也可写 !1 / !2 / !3）
//   ^今天 ^明天 ^周五 ^下周三 ^3天后 ^月底 ^12-25   到期日
//   @14:30                到期时间
//   /项目名               放进某个项目（全名或唯一前缀）
// 其余文字作为标题。用 parseQuick() 解析，用 describeParts() 生成预览标签。
import {
  addDays, diffDays, endOfMonth, fromKey, isValidKey, relDate, startOfWeek, toKey, weekday as weekdayOf,
} from './dates.js';

// 标记后面必须紧跟空白、结尾或标点，避免把"太棒了!高兴"里的"!高"误认成优先级
const AFTER = '(?=$|[\\s，。！？、；：,.!?;:)）\\]】])';

const WD = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7 };
const PRIORITY = { 高: 'high', 1: 'high', 中: 'medium', 2: 'medium', 低: 'low', 3: 'low' };
const PRIORITY_CN = { high: '高', medium: '中', low: '低' };

/** 解析一个日期词，返回 'YYYY-MM-DD'；认不出来返回 null */
export function parseNaturalDate(word, today = toKey()) {
  const text = String(word ?? '').trim();
  if (!text) return null;

  if (text === '今天' || text === '今日' || text === 'today') return today;
  if (text === '明天' || text === '明日' || text === 'tomorrow') return addDays(today, 1);
  if (text === '后天') return addDays(today, 2);
  if (text === '大后天') return addDays(today, 3);
  if (text === '昨天') return addDays(today, -1);
  if (text === '月底' || text === '本月末' || text === '本月月底') return endOfMonth(today);
  if (text === '下月初' || text === '下月1号' || text === '下月一号') {
    const date = fromKey(today);
    return toKey(new Date(date.getFullYear(), date.getMonth() + 1, 1));
  }
  if (text === '周末') {
    const saturday = addDays(startOfWeek(today, 1), 5);
    return saturday >= today ? saturday : addDays(saturday, 7);
  }

  let match = /^(\d+)\s*(?:天|日)[后後]$/.exec(text);
  if (match) return addDays(today, Number(match[1]));
  match = /^(\d+)\s*(?:个?星期|周)[后後]$/.exec(text);
  if (match) return addDays(today, Number(match[1]) * 7);

  // 本周三 / 下周一 / 周五 / 星期天
  match = /^(下下|下|本|这)?(?:周|星期|礼拜)([一二三四五六日天1-7])$/.exec(text);
  if (match) {
    const target = WD[match[2]];
    const prefix = match[1];
    if (!target) return null;
    if (prefix === '下') return addDays(startOfWeek(addDays(today, 7), 1), target - 1);
    if (prefix === '下下') return addDays(startOfWeek(addDays(today, 14), 1), target - 1);
    const thisWeek = addDays(startOfWeek(today, 1), target - 1);
    if (prefix === '本' || prefix === '这') return thisWeek >= today ? thisWeek : addDays(thisWeek, 7);
    // 不带前缀：未来 7 天内最近的一天（含今天）
    return addDays(today, (target - weekdayOf(today) + 7) % 7);
  }

  const resolve = (year, month, day) => {
    const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!isValidKey(key)) return null;
    return key;
  };
  const thisYear = () => fromKey(today).getFullYear();

  match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(text);
  if (match) return resolve(Number(match[1]), Number(match[2]), Number(match[3]));

  match = /^(\d{1,2})(?:月|[-/.])(\d{1,2})[日号]?$/.exec(text);
  if (match) {
    const key = resolve(thisYear(), Number(match[1]), Number(match[2]));
    // 已经过去大半年以上的日期，理解为明年
    if (key && diffDays(key, today) < -180) {
      return resolve(thisYear() + 1, Number(match[1]), Number(match[2]));
    }
    return key;
  }

  return null;
}

function matchProject(name, projects) {
  const needle = String(name ?? '').trim().toLowerCase();
  if (!needle) return null;
  const exact = projects.find((project) => project.name.toLowerCase() === needle);
  if (exact) return exact;
  const partial = projects.filter((project) => project.name.toLowerCase().startsWith(needle));
  return partial.length === 1 ? partial[0] : null;
}

/**
 * 解析一行快速录入。
 * ctx: { projects: [{ id, name }], today?: 'YYYY-MM-DD' }
 * 返回 { title, tags, priority, due, dueTime, projectId, parts }
 */
export function parseQuick(raw, ctx = {}) {
  const today = ctx.today || toKey();
  const projects = ctx.projects || [];
  const parts = [];
  const tags = [];
  let priority = 'none';
  let due = null;
  let dueTime = null;
  let projectId = null;
  let rest = String(raw ?? '');

  rest = rest.replace(/#([^\s#，。！？、；：,.!?;:)）\]】]+)#?/g, (whole, name) => {
    if (!tags.includes(name)) tags.push(name);
    parts.push({ type: 'tag', value: name, raw: whole });
    return '';
  });

  rest = rest.replace(new RegExp(`!(高|中|低|[123])${AFTER}`, 'g'), (whole, word) => {
    priority = PRIORITY[word];
    parts.push({ type: 'priority', value: priority, raw: whole });
    return '';
  });

  rest = rest.replace(/\^([^\s^，。！？、；：,.!?;:)）\]】]+)/g, (whole, word) => {
    const key = parseNaturalDate(word, today);
    if (!key) return whole;
    due = key;
    parts.push({ type: 'due', value: key, raw: whole });
    return '';
  });

  rest = rest.replace(/(^|\s)\/([^\s/，。！？、；：,.!?;:)）\]】]+)/g, (whole, lead, word) => {
    const project = matchProject(word, projects);
    if (!project) return whole;
    projectId = project.id;
    parts.push({ type: 'project', value: project.id, raw: whole.trim() });
    return lead;
  });

  rest = rest.replace(/(^|\s)@(\d{1,2}:\d{2})(?=$|\s)/g, (whole, lead, word) => {
    dueTime = word;
    parts.push({ type: 'time', value: word, raw: whole.trim() });
    return lead;
  });

  return {
    title: rest.replace(/\s+/g, ' ').trim(),
    tags,
    priority,
    due,
    dueTime,
    projectId,
    parts,
  };
}

/** 把解析结果变成适合展示的预览标签：[{ type, label, tone }] */
export function describeParts(parsed, projects = []) {
  const out = [];
  for (const part of parsed.parts ?? []) {
    if (part.type === 'priority') out.push({ type: 'priority', label: `${PRIORITY_CN[part.value]}优先级`, tone: part.value });
    else if (part.type === 'due') out.push({ type: 'due', label: `到期 ${relDate(part.value)}`, tone: 'accent' });
    else if (part.type === 'time') out.push({ type: 'time', label: part.value, tone: '' });
    else if (part.type === 'project') {
      const project = projects.find((item) => item.id === part.value);
      out.push({ type: 'project', label: project?.name ?? '项目', tone: '' });
    } else if (part.type === 'tag') out.push({ type: 'tag', label: `#${part.value}`, tone: '' });
  }
  return out;
}

export { PRIORITY_CN };
