// 快速添加的自然语言解析：在标题里识别日期、时间、时长、优先级、标签、项目和重复规则。
import type { Priority, Recurrence } from '../types';
import { addDays, addMonths, dayOfWeek, dueInfo, endOfMonth, pad, parseDate, startOfWeek, todayStr } from './date';

export type TokenKind = 'date' | 'time' | 'duration' | 'priority' | 'tag' | 'project' | 'repeat';

export interface ParsedToken {
  kind: TokenKind;
  value: string;
  raw: string;
  label: string;
}

export interface ParsedInput {
  title: string;
  date: string | null;
  startTime: string | null;
  estimateMinutes: number | null;
  priority: Priority | null;
  tagNames: string[];
  projectName: string | null;
  recurrence: Recurrence | null;
  tokens: ParsedToken[];
}

const WEEKDAY_INDEX: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

function isRealDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function toDateStr(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** 周一为一周起点时，某一周的指定星期几 */
function weekdayOfWeek(today: string, target: number, weekOffset = 0): string {
  const start = startOfWeek(today, 1);
  const offset = target === 0 ? 6 : target - 1;
  return addDays(start, offset + weekOffset * 7);
}

function upcomingWeekday(today: string, target: number): string {
  const delta = (target - dayOfWeek(today) + 7) % 7;
  return addDays(today, delta);
}

type Groups = string[];

function extract(text: string, re: RegExp, onMatch: (m: Groups) => string | void): string {
  return text.replace(re, (...args: unknown[]) => {
    const groups = args.slice(0, -2) as Groups;
    const replacement = onMatch(groups);
    return replacement === undefined ? ' ' : replacement;
  });
}

export function parseTaskInput(input: string, today = todayStr()): ParsedInput {
  const result: ParsedInput = {
    title: '',
    date: null,
    startTime: null,
    estimateMinutes: null,
    priority: null,
    tagNames: [],
    projectName: null,
    recurrence: null,
    tokens: [],
  };
  let text = input;
  const token = (kind: TokenKind, value: string, raw: string, label: string) => {
    result.tokens.push({ kind, value, raw: raw.trim(), label });
  };

  // #标签
  text = extract(text, /(^|\s)#([^\s#@]+)/g, (m) => {
    const name = m[2];
    if (name && !result.tagNames.includes(name)) {
      result.tagNames.push(name);
      token('tag', name, m[0], name);
    }
    return `${m[1]} `;
  });

  // @项目
  text = extract(text, /(^|\s)@([^\s#@]+)/g, (m) => {
    if (m[2] && !result.projectName) {
      result.projectName = m[2];
      token('project', m[2], m[0], m[2]);
    }
    return `${m[1]} `;
  });

  // !高 / !中 / !低 / !1 / !2 / !3
  text = extract(text, /(^|\s)[!！](高|中|低|urgent|high|medium|med|low|[123])(?=\s|$)/gi, (m) => {
    const key = m[2].toLowerCase();
    const priority: Priority = key === '高' || key === 'urgent' || key === 'high' || key === '1' ? 3 : key === '中' || key === 'medium' || key === 'med' || key === '2' ? 2 : 1;
    if (result.priority === null) {
      result.priority = priority;
      token('priority', String(priority), m[0], priority === 3 ? '高优先级' : priority === 2 ? '中优先级' : '低优先级');
    }
    return `${m[1]} `;
  });
  // !!
  text = extract(text, /(^|\s)[!！]{2,}(?=\s|$)/g, (m) => {
    if (result.priority === null) {
      result.priority = 3;
      token('priority', '3', m[0], '高优先级');
    }
    return `${m[1]} `;
  });

  // 重复
  text = extract(text, /(^|\s)(每天|每日|每周|每月|每年|每个工作日|工作日)(?=\s|$)/g, (m) => {
    if (!result.recurrence) {
      const word = m[2];
      const recurrence: Recurrence = word === '每天' || word === '每日' ? 'daily' : word === '每周' ? 'weekly' : word === '每月' ? 'monthly' : word === '每年' ? 'yearly' : 'weekdays';
      result.recurrence = recurrence;
      const label = word === '每日' ? '每天' : word === '工作日' ? '每个工作日' : word;
      token('repeat', recurrence, m[0], label);
    }
    return `${m[1]} `;
  });

  // 2026-12-20 / 2026/12/20 / 2026年12月20日
  text = extract(text, /(^|\s)(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?=\s|$)/g, (m) => {
    const y = Number(m[2]);
    const mo = Number(m[3]);
    const d = Number(m[4]);
    if (!isRealDate(y, mo, d)) return m[0];
    if (!result.date) {
      result.date = toDateStr(y, mo, d);
      token('date', result.date, m[0], dueInfo(result.date, today).label);
    }
    return `${m[1]} `;
  });

  // 9:00 / 14:30 / 下午3点 / 9点半 / 9点30
  text = extract(
    text,
    /(^|\s)(上午|早上|中午|下午|晚上|凌晨)?\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})|点\s*(半|(\d{1,2})\s*分?)?)(?=\s|$)/g,
    (m) => {
      const period = m[2];
      let hour = Number(m[3]);
      let minute = m[4] !== undefined ? Number(m[4]) : m[5] === '半' ? 30 : m[6] !== undefined ? Number(m[6]) : 0;
      if ((period === '下午' || period === '晚上') && hour < 12) hour += 12;
      if (period === '凌晨' && hour === 12) hour = 0;
      if (hour > 23 || minute > 59) return m[0];
      if (!result.startTime) {
        result.startTime = `${pad(hour)}:${pad(minute)}`;
        token('time', result.startTime, m[0], result.startTime);
      }
      return `${m[1]} `;
    },
  );

  // 1.5小时 / 1h30m / 45分钟 / 30m
  text = extract(text, /(^|\s)(\d+(?:\.\d+)?)\s*(?:小时|钟头|h|hr|hours?)\s*(?:(\d+)\s*(?:分钟|分|m|min))?(?=\s|$)/gi, (m) => {
    const minutes = Math.round(Number(m[2]) * 60 + (m[3] ? Number(m[3]) : 0));
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) return m[0];
    if (result.estimateMinutes === null) {
      result.estimateMinutes = minutes;
      token('duration', String(minutes), m[0], `${minutes} 分钟`);
    }
    return `${m[1]} `;
  });
  text = extract(text, /(^|\s)[~约]?\s*(\d+)\s*(?:分钟|分|m|min)(?=\s|$)/gi, (m) => {
    const minutes = Number(m[2]);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) return m[0];
    if (result.estimateMinutes === null) {
      result.estimateMinutes = minutes;
      token('duration', String(minutes), m[0], `${minutes} 分钟`);
    }
    return `${m[1]} `;
  });

  // 12月20日
  text = extract(text, /(^|\s)(\d{1,2})月(\d{1,2})[日号]?(?=\s|$)/g, (m) => {
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (!isRealDate(2000, mo, d)) return m[0];
    if (!result.date) {
      const year = parseDate(today).getFullYear();
      let date = toDateStr(year, mo, d);
      if (date < today) date = toDateStr(year + 1, mo, d);
      result.date = date;
      token('date', date, m[0], dueInfo(date, today).label);
    }
    return `${m[1]} `;
  });

  // 12/20 / 12-20
  text = extract(text, /(^|\s)(\d{1,2})[/-](\d{1,2})(?=\s|$)/g, (m) => {
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (!isRealDate(2000, mo, d)) return m[0];
    if (!result.date) {
      const year = parseDate(today).getFullYear();
      let date = toDateStr(year, mo, d);
      if (date < today) date = toDateStr(year + 1, mo, d);
      result.date = date;
      token('date', date, m[0], dueInfo(date, today).label);
    }
    return `${m[1]} `;
  });

  // 相对日期
  text = extract(
    text,
    /(^|\s)(大后天|后天|明天|明日|明早|今天|今日|今晚|昨天|下周[一二三四五六日天]|本周[一二三四五六日天]|这周[一二三四五六日天]|周[一二三四五六日天]|星期[一二三四五六日天]|礼拜[一二三四五六日天]|下个?周|下个?月|月底|周末|本周|这周|\d+\s*(?:天|日)后|\d+\s*周后)(?=\s|$)/g,
    (m) => {
      const word = m[2];
      let date: string | null = null;
      if (word === '今天' || word === '今日' || word === '今晚') date = today;
      else if (word === '明天' || word === '明日' || word === '明早') date = addDays(today, 1);
      else if (word === '后天') date = addDays(today, 2);
      else if (word === '大后天') date = addDays(today, 3);
      else if (word === '昨天') date = addDays(today, -1);
      else if (word === '月底') date = endOfMonth(today);
      else if (word === '周末') date = weekdayOfWeek(today, 6);
      else if (word === '本周' || word === '这周') date = weekdayOfWeek(today, 1);
      else if (/^下个?周$/.test(word)) date = weekdayOfWeek(today, 1, 1);
      else if (/^下个?月$/.test(word)) date = addMonths(today, 1);
      else if (/^\d+\s*(?:天|日)后$/.test(word)) date = addDays(today, Number(word.match(/\d+/)?.[0] ?? 0));
      else if (/^\d+\s*周后$/.test(word)) date = addDays(today, Number(word.match(/\d+/)?.[0] ?? 0) * 7);
      else {
        const prefix = word.slice(0, 2);
        const target = WEEKDAY_INDEX[word.slice(-1)];
        if (target !== undefined) {
          if (prefix === '下周') date = weekdayOfWeek(today, target, 1);
          else if (prefix === '本周' || prefix === '这周') date = weekdayOfWeek(today, target);
          else date = upcomingWeekday(today, target);
        }
      }
      if (!date) return m[0];
      if (!result.date) {
        result.date = date;
        token('date', date, m[0], dueInfo(date, today).label);
      }
      return `${m[1]} `;
    },
  );

  result.title = text.replace(/\s+/g, ' ').trim();
  // 标记按其在输入中出现的先后展示，而不是按解析顺序
  result.tokens.sort((a, b) => input.indexOf(a.raw) - input.indexOf(b.raw));
  return result;
}

export const QUICK_ADD_HINTS = ['明天', '下午3点', '45分钟', '!高', '#标签', '@项目', '每天'];
