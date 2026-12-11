// 示例数据：全部是相对传入时间计算的通用中文内容，不含任何真实个人信息。
// 只负责"造数据"，不落盘；由接口在空库时调用。
import crypto from 'node:crypto';
import { DB_VERSION, mergeSettings, addDays, localDateKey, weekdayOf } from './store.js';

const uid = () => crypto.randomUUID();

// 用反引号拼出代码块围栏，避免在模板字符串里直接写三个反引号
const fence = (lang = '') => `\`\`\`${lang}`;

export function buildSeed(now = new Date()) {
  const base = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const today = localDateKey(base);
  // dayOffset 天前的 local h:m；minutesAgo 表示"几分钟前"（今天的数据用它，避免出现未来时间）
  const at = (dayOffset, h, m) => {
    const d = new Date(base);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const ago = (minutes) => new Date(base.getTime() - minutes * 60000).toISOString();
  const stamp = (iso) => ({ createdAt: iso, updatedAt: iso });

  // ---------------------------------------------------------------- 项目
  const born = at(-12, 9, 0);
  const [pProduct, pContent, pGrowth] = [
    { name: '产品迭代', color: 'indigo', emoji: '🚀', desc: '版本规划、需求梳理与发布节奏' },
    { name: '内容创作', color: 'orange', emoji: '✍️', desc: '选题、脚本、排版与发布' },
    { name: '个人成长', color: 'green', emoji: '🌱', desc: '阅读、锻炼与习惯养成' },
  ].map((p, order) => ({ id: uid(), ...p, archived: false, order, ...stamp(born) }));
  const projects = [pProduct, pContent, pGrowth];

  // ---------------------------------------------------------------- 事件（完成记录）
  const events = [];
  const event = (kind, refId, title, time) => {
    events.push({ id: uid(), kind, refId, title, at: time, ...stamp(time) });
  };

  // ---------------------------------------------------------------- 任务
  const tasks = [];
  const task = (o) => {
    const createdAt = at(o.created, 9, 30);
    const completedAt = o.completed ? at(o.completed, o.doneHour ?? 17, o.doneMinute ?? 0) : null;
    const item = {
      id: uid(),
      title: o.title,
      desc: o.desc || '',
      projectId: o.project || null,
      tags: o.tags || [],
      priority: o.priority || 'none',
      status: o.completed ? 'done' : (o.status || 'todo'),
      due: o.due === undefined || o.due === null ? null : addDays(today, o.due),
      dueTime: o.dueTime || null,
      subtasks: [],
      order: tasks.length,
      createdAt,
      updatedAt: completedAt || createdAt,
      completedAt,
      deletedAt: null,
    };
    for (const [title, doneAt] of o.subtasks || []) {
      item.subtasks.push({ id: uid(), title, done: Boolean(doneAt) });
      if (doneAt) event('subtask', item.id, title, doneAt);
    }
    if (item.status === 'done') event('task', item.id, item.title, completedAt);
    tasks.push(item);
    return item;
  };

  // 产品迭代
  const tRequirements = task({
    title: '梳理下一版本的需求清单', project: pProduct.id, tags: ['需求', '产品'], priority: 'high', status: 'doing',
    due: 0, dueTime: '18:00', created: -6,
    subtasks: [['收集近期反馈', at(-1, 10, 20)], ['按影响面和频次排序', null], ['与设计、研发过一遍范围', null]],
    desc: `## 背景
下一版本聚焦"降低上手成本"，优先解决新用户第一次打开时的迷茫感。

## 要点
- [x] 汇总最近两周的反馈入口
- [ ] 按影响面 × 出现频次排序
- [ ] 和设计、研发过一遍范围

> 排序时先看"卡住无法继续"的问题，其次才是体验瑕疵。
`,
  });
  task({
    title: '修复列表滚动到底部时的闪烁', project: pProduct.id, tags: ['缺陷', '前端'], priority: 'high', status: 'doing',
    due: -2, created: -5,
    desc: `## 现象
任务列表滚动到底部时，最后一项偶发闪烁并短暂重复。

## 复现步骤
1. 进入「今天」视图
2. 快速滚动到底部
3. 下拉刷新

## 初步判断
${fence('js')}
// 疑似 key 不稳定导致整行被重建
items.map((it) => <Row key={it.updatedAt} data={it} />)
${fence()}
`,
  });
  task({
    title: '输出首屏加载优化方案', project: pProduct.id, tags: ['性能'], priority: 'medium', due: 1, created: -4,
    desc: `## 目标
首屏可交互时间从 2.4s 降到 1s 以内。

## 方案
1. 路由懒加载，首屏只保留「今天」视图
2. 任务列表改虚拟滚动
3. 笔记正文按需加载

## 风险
- 虚拟滚动会影响搜索定位，需要额外处理
`,
  });
  task({
    title: '整理本月用户反馈', project: pProduct.id, tags: ['反馈'], priority: 'medium', due: -3, created: -9,
    completed: -3, doneHour: 16, doneMinute: 40,
    subtasks: [
      ['导出反馈表格', at(-3, 14, 10)],
      ['按主题打标', at(-3, 15, 5)],
      ['写出高频问题清单', at(-3, 16, 20)],
    ],
  });
  task({
    title: '撰写版本发布说明', project: pProduct.id, priority: 'low', due: -5, created: -8,
    completed: -5, doneHour: 11, doneMinute: 30,
  });

  // 内容创作
  const tVideo = task({
    title: '起草下一期视频脚本', project: pContent.id, tags: ['脚本', '视频'], priority: 'medium', status: 'doing',
    due: 3, created: -3,
    subtasks: [['确定选题', null], ['写出分节大纲', at(-2, 20, 40)], ['完成初稿', null]],
    desc: `## 结构
1. 开头 15 秒：抛出一个大家都有的困扰
2. 中段：三个可以立刻上手的方法
3. 结尾：给观众一个明确的行动指令

## 素材
- [ ] 找两段实景空镜
- [ ] 录口播

> 时长控制在 6 分钟以内，超过就拆成两期。
`,
  });
  task({ title: '整理灵感清单', project: pContent.id, tags: ['灵感'], due: 0, created: -2 });
  const tPublish = task({
    title: '发布图文笔记：本周小结', project: pContent.id, tags: ['发布'], priority: 'medium', due: -1, created: -4,
    completed: -1, doneHour: 17, doneMinute: 15,
  });
  task({ title: '回复评论并整理高频问题', project: pContent.id, priority: 'low', due: 1, created: -1 });

  // 个人成长
  task({ title: '读完当前这本书的第四章', project: pGrowth.id, tags: ['阅读'], priority: 'medium', status: 'doing', due: 4, created: -2 });
  task({ title: '制定下个月的锻炼计划', project: pGrowth.id, created: -1 });
  const tReadingNotes = task({
    title: '整理读书笔记', project: pGrowth.id, tags: ['阅读', '笔记'], created: -10,
    completed: -6, doneHour: 21, doneMinute: 5,
  });
  task({ title: '每周跑步三次打卡', project: pGrowth.id, tags: ['健康', '习惯'], priority: 'low', due: -1, created: -7 });

  // 未归类
  const tDesk = task({
    title: '整理电脑桌面与下载目录', priority: 'medium', status: 'doing', due: 14, created: -4,
    subtasks: [['桌面文件', at(-4, 20, 30)], ['下载目录', ago(95)], ['旧项目归档', null]],
  });

  // ---------------------------------------------------------------- 日常规则（创建于今天，历史日期不会补生成）
  const routineBorn = ago(360);
  const [rDaily, rWeekdays, rWeekly] = [
    { title: '晨间复盘：写下今天最重要的三件事', rule: { type: 'daily' }, project: pGrowth.id, tags: ['习惯'] },
    { title: '清理收件箱', rule: { type: 'weekdays' }, project: null, tags: [] },
    { title: '制定本周计划', rule: { type: 'weekly', days: [1] }, project: pProduct.id, tags: ['计划'] },
  ].map((r, order) => ({
    id: uid(), ...r, startDate: null, endDate: null, archived: false, order, ...stamp(routineBorn),
  }));

  // ---------------------------------------------------------------- 待办
  const todos = [];
  const todo = (o) => {
    const item = {
      id: uid(),
      title: o.title,
      date: o.date,
      done: Boolean(o.doneAt),
      routineId: o.routineId || null,
      taskId: null,
      order: todos.length,
      createdAt: o.createdAt,
      updatedAt: o.doneAt || o.createdAt,
      doneAt: o.doneAt || null,
      deletedAt: null,
    };
    todos.push(item);
    if (item.done) event('todo', item.id, item.title, item.doneAt);
    return item;
  };

  // 今天的 5 条：规则生成的放前面，其余用手动待办补足；其中 2 条已完成
  const weekday = weekdayOf(today);
  const routineTodos = [{ routineId: rDaily.id, title: rDaily.title, doneAt: ago(210) }];
  if (weekday <= 5) routineTodos.push({ routineId: rWeekdays.id, title: rWeekdays.title, doneAt: null });
  if (weekday === 1) routineTodos.push({ routineId: rWeekly.id, title: rWeekly.title, doneAt: null });
  const manualTodos = [
    { title: '整理本周待办清单', doneAt: ago(140) },
    { title: '回复积压的三条消息', doneAt: null },
    { title: '给绿植浇水', doneAt: null },
    { title: '打印下个月的日历页', doneAt: null },
  ].slice(0, 5 - routineTodos.length);
  for (const t of [...routineTodos, ...manualTodos]) {
    todo({ ...t, date: today, createdAt: ago(260) });
  }

  // 昨天 3 条（1 条未完成，用来演示"顺延"）；前天 2 条已完成
  todo({ title: '整理笔记归档', date: addDays(today, -1), doneAt: at(-1, 16, 0), createdAt: at(-1, 8, 0) });
  todo({ title: '散步 30 分钟', date: addDays(today, -1), doneAt: at(-1, 19, 30), createdAt: at(-1, 8, 0) });
  todo({ title: '把收件箱清到零', date: addDays(today, -1), doneAt: null, createdAt: at(-1, 8, 0) });
  todo({ title: '备份电脑文件', date: addDays(today, -2), doneAt: at(-2, 10, 15), createdAt: at(-2, 8, 0) });
  todo({ title: '读完一章书', date: addDays(today, -2), doneAt: at(-2, 21, 0), createdAt: at(-2, 8, 0) });

  // ---------------------------------------------------------------- 笔记本与笔记
  const [nbWork, nbLife] = [
    { name: '工作笔记', emoji: '📒' },
    { name: '生活随笔', emoji: '🌿' },
  ].map((n, order) => ({ id: uid(), ...n, order, ...stamp(born) }));

  const notes = [];
  const note = (o) => {
    const item = {
      id: uid(),
      title: o.title,
      body: o.body,
      notebookId: o.notebookId || null,
      tags: o.tags || [],
      pinned: Boolean(o.pinned),
      order: notes.length,
      ...stamp(o.created),
      deletedAt: null,
    };
    notes.push(item);
    return item;
  };

  note({
    title: '产品评审会议记录', notebookId: nbWork.id, tags: ['会议'], created: at(-1, 11, 0),
    body: `# 产品评审会议记录

- **时间**：周一 10:00 – 10:45
- **参与**：产品、设计、前端、后端
- **主持**：产品

## 议题

1. 下一版本范围
2. 首屏加载优化
3. 高频反馈跟进

## 结论

| 议题 | 结论 | 负责人 | 截止 |
| --- | --- | --- | --- |
| 版本范围 | 只做上手引导与列表性能 | 产品 | 周三 |
| 首屏优化 | 先上路由懒加载和虚拟列表 | 前端 | 下周一 |
| 高频反馈 | 按"卡住无法继续"优先排序 | 产品 | 周五 |

## 行动项

- [ ] 产品：更新需求文档（周三前）
- [x] 设计：输出引导流程初稿
- [ ] 前端：给出首屏耗时基线

> 范围之外的想法统一记到「灵感清单」，会上不展开。
`,
  });

  note({
    title: '读书笔记：如何练好专注力', notebookId: nbWork.id, tags: ['阅读', '笔记'], created: at(-6, 21, 30),
    body: `# 读书笔记：如何练好专注力

## 核心观点

- 专注力像肌肉，靠**有节奏地使用**而不是硬撑
- 分心往往来自"没写下来的待办"，先清空再开始
- 环境设计比意志力可靠

## 摘录

> 把"我要专注"换成"我在什么时间、什么地点、做什么"，执行率会明显提高。

## 可以立刻做的事

- [x] 工作时段把消息提醒设成免打扰
- [ ] 每天开场先写三件最重要的事
- [ ] 手机放到视线之外

## 疑问

- 25 分钟的番茄钟对写作类任务是否偏短？下周试试 50 / 10。
`,
  });

  note({
    title: '下一版本需求梳理', notebookId: nbWork.id, tags: ['需求', '产品'], created: at(-2, 15, 20),
    body: `# 下一版本需求梳理

## 目标

降低新用户第一次打开时的迷茫感，让"写下第一件事"发生在 1 分钟以内。

## 需求列表

| 编号 | 需求 | 优先级 | 预估 | 状态 |
| --- | --- | --- | --- | --- |
| R1 | 首次打开的引导流程 | 高 | 3 天 | 进行中 |
| R2 | 空状态给出示例任务 | 高 | 1 天 | 待开始 |
| R3 | 列表虚拟滚动 | 中 | 2 天 | 待开始 |
| R4 | 主题色可切换 | 低 | 1 天 | 已完成 |

## 验收标准

- [ ] R1：三步之内完成第一条任务的创建
- [ ] R2：点击示例可直接生成任务
- [ ] R3：一万条任务滚动不掉帧

## 接口约定示例

${fence('json')}
{
  "ok": true,
  "data": { "id": "task-id", "title": "示例任务", "status": "todo" }
}
${fence()}
`,
  });

  note({
    title: '灵感清单', notebookId: null, tags: ['灵感'], created: at(-3, 22, 10),
    body: `# 灵感清单

随手记下的点子，先不评判可行性。

## 产品

- 任务支持"稍后处理"，自动挪到明天下午
- 周报自动生成：把本周完成的事件聚合成摘要
- 番茄钟结束时给一句轻量的鼓励语

## 内容

- 写一篇「我是怎么用日常待办对抗拖延」的短文
- 录一期 5 分钟的桌面整理视频

## 参考

- [示例文档](https://example.com/doc)
- 书：《清单革命》
`,
  });

  note({
    title: '常用命令备忘', notebookId: nbWork.id, tags: ['工具'], created: at(-8, 10, 0),
    body: `# 常用命令备忘

## 启动与测试

${fence('bash')}
npm start        # 启动本地服务
npm test         # 运行测试
${fence()}

## 导出数据

${fence('bash')}
curl -o export.json http://127.0.0.1:4310/api/export
${fence()}

> 服务运行时不要手动编辑数据文件，需要改动请先导出备份。
`,
  });

  note({
    title: '今天的日记', notebookId: nbLife.id, tags: ['日记'], pinned: true, created: ago(60),
    body: `# 今天的日记

## 三件小事

1. 早上把桌面清干净了，思路也跟着清爽
2. 下午的评审会比预期提前十分钟结束
3. 散步时听完了半期播客

## 想记住的一句话

> 慢一点没关系，别停。

## 明天想做的

- [ ] 七点前起床
- [ ] 写 200 字
- [ ] 跑步 3 公里

## 心情

平稳，偏向上扬。
`,
  });

  note({
    title: '周末出行计划', notebookId: nbLife.id, tags: ['计划'], created: at(-4, 19, 0),
    body: `# 周末出行计划

## 行程

| 时间 | 安排 | 备注 |
| --- | --- | --- |
| 周六 08:30 | 出发 | 避开高峰 |
| 周六 10:00 | 城郊步道 | 记得带水 |
| 周六 18:00 | 周末市集 | 备点现金 |

## 行前清单

- [x] 充电宝
- [x] 防晒
- [ ] 相机存储卡

## 预算

- 交通 120
- 餐饮 200
- 门票 80
`,
  });

  note({
    title: '菜谱：番茄鸡蛋面', notebookId: nbLife.id, tags: ['烹饪'], created: at(-7, 18, 40),
    body: `# 菜谱：番茄鸡蛋面

## 食材（一人份）

- 番茄 2 个
- 鸡蛋 2 个
- 面条 1 把
- 葱花、盐、糖、生抽

## 步骤

1. 番茄划十字烫皮，切块
2. 鸡蛋打散，热油炒至凝固后盛出
3. 番茄炒出汁，加半碗水煮开
4. 下面条煮熟，倒回鸡蛋
5. 盐、糖、生抽调味，撒葱花

> 番茄炒出沙是汤浓的关键，别急着加水。
`,
  });

  // ---------------------------------------------------------------- 专注记录
  const sessions = [
    { taskId: tPublish.id, title: tPublish.title, start: at(-1, 14, 30), end: at(-1, 14, 55), minutes: 25, kind: 'focus' },
    { taskId: tRequirements.id, title: tRequirements.title, start: ago(150), end: ago(125), minutes: 25, kind: 'focus' },
  ].map((s) => ({ id: uid(), ...s, ...stamp(s.end) }));

  // ---------------------------------------------------------------- 组装
  return {
    meta: { version: DB_VERSION, createdAt: born, updatedAt: base.toISOString() },
    settings: mergeSettings(),
    projects,
    tasks,
    routines: [rDaily, rWeekdays, rWeekly],
    todos,
    notebooks: [nbWork, nbLife],
    notes,
    sessions,
    events: events.sort((a, b) => a.at.localeCompare(b.at)),
  };
}
