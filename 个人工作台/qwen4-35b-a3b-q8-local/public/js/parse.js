/**
 * 快速输入的轻量语法解析
 *
 *  #标签            → 标签（可多个）
 *  @项目            → 所属项目
 *  !高 / !2 / !!!   → 优先级
 *  due:明天 / 截止:12-30 / ~周五 → 截止日期
 *  每天|工作日|每周|每月        → 重复待办规则
 *  2026-01-05 / 1-5            → 日期
 *  今天 明天 后天 周五 下周一 周末 → 独立出现的相对日期自动识别为截止日
 */
import { today, addDays, parseYmd, ymd } from './util.js';

const PRI = { '1': 1, '2': 2, '3': 3, '低': 1, '中': 2, '高': 3, '紧急': 3, 'low': 1, 'mid': 2, 'high': 3 };

const WEEK = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

const RE_REPEAT = /(?:^|\s)(重复|循环|repeat)\s*[:：]?\s*(每天|每日|工作日|每周|每月|daily|weekdays|weekly|monthly)(?=\s|$|[，,。])/i;
const RE_REPEAT_BARE = /(?:^|\s)(每天|每日|工作日|每周|每月|daily|weekdays|weekly|monthly)(?=\s|$)/i;
const RE_DUE_KV = /(?:^|\s)(due|deadline|截止|到期|截?止)\s*[:：]\s*(\S+)(?=\s|$|[，,。])/i;
const RE_TILDE = /(?:^|\s)~\s*(\S+)(?=\s|$)/;
const RE_ISO = /(?:^|\s)(\d{4})-(\d{1,2})-(\d{1,2})(?=\s|$)/;
const RE_MD_DATE = /(?:^|\s)(\d{1,2})[\/\-](\d{1,2})(?=\s|$)/;
const RE_REL = /(?:^|\s)(大后天|后天|明[天日]|今[天日]|下?周[一二三四五六日天]|下?星期[一二三四五六日天]|下?周末)(?=\s|$|[，,。！？])/;
const RE_PRIO = /(?:^|\s)!(高|中|低|紧急|[123]|low|mid|high|!+)(?=\s|$)/i;
const RE_TAG = /(?:^|\s)#([^\s#，,。]+)/g;
const RE_PROJ = /(?:^|\s)@([^\s@，,。]+)/g;

/** 把相对/绝对描述解析成 YYYY-MM-DD */
export function resolveDate(text, base = today()) {
  const s = String(text || '').trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return ymd(new Date(+m[1], +m[2] - 1, +m[3]));

  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})日?$/);
  if (m) {
    const y = parseYmd(base).getFullYear();
    let d = new Date(y, +m[1] - 1, +m[2]);
    if (ymd(d) < base) d = new Date(y + 1, +m[1] - 1, +m[2]);
    return ymd(d);
  }

  const now = parseYmd(base);
  const bump = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return ymd(d); };
  const curDow = now.getDay();                 // 0=周日
  const toSaturday = (6 - curDow + 7) % 7;

  switch (s) {
    case '今天': case '今日': case 'today': return base;
    case '明天': case '明日': case '明早': case '明天早上': case 'tomorrow': return bump(1);
    case '后天': return bump(2);
    case '大后天': return bump(3);
    case '本周末': case '周末': case '这周末': return bump(toSaturday);
    case '下周': case '下星期': return bump(((8 - curDow) % 7) || 7);
    case '下月': case '下个月': { const d = new Date(now); d.setMonth(d.getMonth() + 1); return ymd(d); }
    default: break;
  }

  m = s.match(/^(下)?(?:周|星期)([一二三四五六日天])$/);
  if (m) {
    const target = WEEK[m[2]];
    if (m[1]) {
      // 下周：先算到下个周一的天数，再加上目标星期相对周一的偏移
      const toNextMonday = ((8 - curDow) % 7) || 7;
      const offset = target === 0 ? 6 : target - 1;
      return bump(toNextMonday + offset);
    }
    return bump((target - curDow + 7) % 7);
  }

  m = s.match(/^(\d+)天[后内]$/);
  if (m) return bump(+m[1]);

  return null;
}

function repeatRule(word) {
  const w = String(word || '').toLowerCase();
  if (/^(每天|每日|daily)$/.test(w)) return 'daily';
  if (/^(工作日|weekdays)$/.test(w)) return 'weekdays';
  if (/^(每周|weekly)$/.test(w)) return 'weekly';
  if (/^(每月|monthly)$/.test(w)) return 'monthly';
  return '';
}

/**
 * @returns {{title:string, tags:string[], project:string, priority:number,
 *            due:string|null, todo_date:string|null, repeat:string, tokens:Object}}
 */
export function parseQuick(raw, opts = {}) {
  const base = opts.base || today();
  let text = String(raw || '').replace(/\s+/g, ' ').trim();
  const res = {
    title: '', tags: [], project: '', priority: 0,
    due: null, todo_date: null, repeat: '',
    matched: { prio: false, due: false, repeat: false },
  };

  // 标签
  const tags = [];
  text = text.replace(RE_TAG, (_, t) => { tags.push(t); return ' '; });
  res.tags = tags;

  // 项目
  const projs = [];
  text = text.replace(RE_PROJ, (_, p) => { projs.push(p); return ' '; });
  res.project = projs[0] || '';

  // 优先级
  text = text.replace(RE_PRIO, (full, v) => {
    const key = String(v).toLowerCase();
    res.priority = PRI[key] ?? (String(v).match(/!+/) ? Math.min(3, v.length) : 0);
    res.matched.prio = true;
    return ' ';
  });

  // 重复（显式 "重复:每天" 或裸词 "每天"）
  const takeRepeat = (_, rule) => {
    res.repeat = repeatRule(rule);
    res.matched.repeat = !!res.repeat;
    return ' ';
  };
  text = text.replace(RE_REPEAT, takeRepeat);
  if (!res.repeat) text = text.replace(RE_REPEAT_BARE, takeRepeat);

  // 显式截止
  let dueTxt = null;
  text = text.replace(RE_DUE_KV, (_, __, v) => { dueTxt = v; return ' '; });
  if (!dueTxt) text = text.replace(RE_TILDE, (_, v) => { dueTxt = v; return ' '; });

  if (dueTxt) {
    const asRepeat = repeatRule(dueTxt);
    if (asRepeat) {
      res.repeat = asRepeat;
      res.matched.repeat = true;
    } else {
      const d = resolveDate(dueTxt, base);
      if (d) { res.due = d; res.matched.due = true; }
      else text += ' ' + dueTxt;   // 无法识别则保留在标题里
    }
  }

  // 裸日期：ISO / 月日 → 截止
  text = text.replace(RE_ISO, (_, y, m, d) => {
    res.due = ymd(new Date(+y, +m - 1, +d)); res.matched.due = true; return ' ';
  });
  text = text.replace(RE_MD_DATE, (_, m, d) => {
    const y = parseYmd(base).getFullYear();
    let dt = new Date(y, +m - 1, +d);
    if (ymd(dt) < base) dt = new Date(y + 1, +m - 1, +d);
    res.due = ymd(dt); res.matched.due = true; return ' ';
  });

  // 相对词
  text = text.replace(RE_REL, (full, word) => {
    const d = resolveDate(word, base);
    if (d) { res.due = d; res.matched.due = true; return ' '; }
    return full;
  });

  res.title = text.replace(/\s{2,}/g, ' ').trim();
  return res;
}

/** 供 UI 展示的语法提示 */
export const QUICK_HELP = [
  ['写周报 #工作 @项目A !高 due:周五', '任务：标签 + 项目 + 优先级 + 截止'],
  ['交水电费 明天', '相对日期自动识别为截止日'],
  ['晨会 ~工作日', '重复待办：每天 / 工作日 / 每周 / 每月'],
  ['#标签 记一笔', '标签可用于所有类型'],
];