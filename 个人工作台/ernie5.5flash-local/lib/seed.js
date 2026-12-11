'use strict';

/**
 * 首次启动时写入的示例数据。
 * 所有日期都相对于「今天」生成，保证打开就是一份有内容、可直接上手的清单。
 */

function pad(n) {
  return String(n).padStart(2, '0');
}

function dateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dayOffset(offset) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return dateKey(d);
}

function uid(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function buildSeed() {
  const now = new Date().toISOString();
  const today = dayOffset(0);

  const projects = [
    { id: 'prj_website', name: '官网改版', color: '#d4552f', archived: false, createdAt: now },
    { id: 'prj_growth', name: '个人成长', color: '#2f6b57', archived: false, createdAt: now },
    { id: 'prj_side', name: '副业探索', color: '#4f5bd5', archived: false, createdAt: now },
  ];

  const tasks = [
    {
      id: uid('tsk'),
      title: '整理官网改版的信息架构',
      notes: '把现有页面梳理成一张结构图，标出需要合并与新增的页面。\n产出：一版可评审的 sitemap。',
      projectId: 'prj_website',
      status: 'doing',
      priority: 3,
      due: today,
      tags: ['设计', '改版'],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    {
      id: uid('tsk'),
      title: '给新版首页写三版首屏文案',
      notes: '要求：一句话说清产品价值，不超过 20 字。',
      projectId: 'prj_website',
      status: 'todo',
      priority: 2,
      due: today,
      tags: ['文案'],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    {
      id: uid('tsk'),
      title: '回复合作方的报价邮件',
      notes: '',
      projectId: 'prj_side',
      status: 'todo',
      priority: 3,
      due: dayOffset(-1),
      tags: ['沟通'],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    {
      id: uid('tsk'),
      title: '读完《深度工作》第三章并做摘录',
      notes: '',
      projectId: 'prj_growth',
      status: 'todo',
      priority: 1,
      due: dayOffset(1),
      tags: ['阅读'],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    {
      id: uid('tsk'),
      title: '把周会结论同步到项目文档',
      notes: '',
      projectId: 'prj_website',
      status: 'todo',
      priority: 2,
      due: dayOffset(2),
      tags: ['协作'],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    {
      id: uid('tsk'),
      title: '确定副业 MVP 的第一个功能',
      notes: '只做一个能跑通闭环的功能，其余全部砍掉。',
      projectId: 'prj_side',
      status: 'todo',
      priority: 2,
      due: dayOffset(4),
      tags: ['决策'],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    {
      id: uid('tsk'),
      title: '预约体检',
      notes: '',
      projectId: 'prj_growth',
      status: 'todo',
      priority: 1,
      due: null,
      tags: ['健康'],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    {
      id: uid('tsk'),
      title: '清理浏览器里积压的标签页',
      notes: '',
      projectId: null,
      status: 'done',
      priority: 1,
      due: dayOffset(-1),
      tags: [],
      createdAt: now,
      updatedAt: now,
      completedAt: now,
    },
  ];

  const habits = [
    {
      id: uid('hbt'),
      name: '早起',
      icon: 'sunrise',
      color: '#d4552f',
      target: 1,
      unit: '次',
      log: { [dayOffset(-1)]: 1, [dayOffset(-2)]: 1, [dayOffset(-3)]: 1, [dayOffset(-4)]: 1 },
      archived: false,
      createdAt: now,
    },
    {
      id: uid('hbt'),
      name: '阅读 30 分钟',
      icon: 'book',
      color: '#2f6b57',
      target: 1,
      unit: '次',
      log: { [dayOffset(-1)]: 1, [dayOffset(-2)]: 1, [dayOffset(-5)]: 1 },
      archived: false,
      createdAt: now,
    },
    {
      id: uid('hbt'),
      name: '运动',
      icon: 'activity',
      color: '#4f5bd5',
      target: 1,
      unit: '次',
      log: { [dayOffset(-2)]: 1, [dayOffset(-4)]: 1 },
      archived: false,
      createdAt: now,
    },
    {
      id: uid('hbt'),
      name: '喝水',
      icon: 'droplet',
      color: '#2b7fa8',
      target: 8,
      unit: '杯',
      log: { [dayOffset(0)]: 3, [dayOffset(-1)]: 8, [dayOffset(-2)]: 6 },
      archived: false,
      createdAt: now,
    },
  ];

  const todos = [
    { id: uid('tdo'), text: '把今天的待办列出来', done: true, date: today, createdAt: now },
    { id: uid('tdo'), text: '上午处理最重要的那件事（不看消息）', done: false, date: today, createdAt: now },
    { id: uid('tdo'), text: '下午留 30 分钟回消息', done: false, date: today, createdAt: now },
    { id: uid('tdo'), text: '睡前写三行日记', done: false, date: today, createdAt: now },
  ];

  const notes = [
    {
      id: uid('nte'),
      title: '本周的三个重点',
      body: `# 本周的三个重点

1. **官网改版**信息架构定稿，周三前给出可评审的版本。
2. 副业 MVP 只做一条闭环，不铺功能。
3. 每天留出 90 分钟不被打断的深度工作时间。

> 判断标准：周五下班前，这三件事是否有可见的进展。

## 备注

- 周会结论记得同步到文档
- 体检预约不要拖到下周`,
      tags: ['周计划'],
      pinned: true,
      color: '',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: uid('nte'),
      title: '深度工作 · 第三章摘录',
      body: `## 核心观点

注意力残留（attention residue）会让切换任务后的效率显著下降。

## 我的做法

- 上午 9:00–11:00 只做一件事，关闭所有通知
- 任务切换前写下「下一步动作」，减少重新进入的成本
- 每完成一个深度时段，记录在 \`focus\` 里

## 待验证

把「写下一步动作」坚持一周，看是否真的减少启动阻力。`,
      tags: ['阅读', '摘录'],
      pinned: false,
      color: '',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: uid('nte'),
      title: '副业 MVP 的边界',
      body: `## 一句话

帮「想开始但不知道从哪下手的人」，在 10 分钟内产出第一版可执行计划。

## 不做什么

- 不做社区
- 不做模板市场
- 不做移动端

## 成功信号

10 个真实用户里，有 3 个愿意再来一次。`,
      tags: ['副业'],
      pinned: false,
      color: '',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    version: 1,
    settings: {
      name: '',
      theme: 'auto',
      weekStart: 1,
      focusMinutes: 25,
    },
    projects,
    tasks,
    habits,
    todos,
    notes,
    focus: [],
    meta: { createdAt: now, updatedAt: now },
  };
}

module.exports = { buildSeed, dateKey, dayOffset };