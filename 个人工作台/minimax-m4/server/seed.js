// 首次启动时写入少量引导数据。只在数据库完全为空时执行一次。

function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const WELCOME_NOTE = `# 欢迎使用个人工作台

这是一个在本机运行的效率工具：任务、日常待办和笔记放在同一个界面里，数据保存在项目目录的 \`data/workbench.db\` 中，离线可用，可以随时导出备份。

## 主要视图

- **今日** — 今天要做的事、最重要的三件事、习惯打卡和今日小结。
- **任务** — 全部任务，支持列表和看板，可按项目、标签、优先级、日期筛选。
- **日历** — 按月查看安排，把任务拖到别的日期即可改期。
- **笔记** — Markdown 笔记，支持分屏预览、标签和置顶。
- **复盘** — 完成情况、专注时长和习惯坚持度。

## 快速添加语法

在任意「添加任务」输入框里可以直接写：

| 写法 | 含义 |
| --- | --- |
| \`明天\` \`下周一\` \`12/20\` \`3天后\` | 计划日期与截止日期 |
| \`9:00\` \`下午3点\` | 开始时间 |
| \`30分钟\` \`1.5h\` | 预计时长 |
| \`!高\` \`!中\` \`!低\` | 优先级 |
| \`#标签\` | 标签 |
| \`@项目\` | 所属项目 |
| \`每天\` \`每周\` \`每月\` \`工作日\` | 重复 |

例如：\`写周报 明天 下午3点 45分钟 !高 #汇报 @工作\`

## 常用快捷键

- \`N\` 新建任务，\`Shift + N\` 新建笔记
- \`⌘/Ctrl + K\` 搜索与命令
- \`G\` 之后按 \`T\` / \`K\` / \`C\` / \`N\` / \`R\` 切换视图
- \`?\` 查看全部快捷键

这是一篇示例笔记，可以随意修改或删除。
`;

/**
 * @param {ReturnType<import('./repo.js').createRepo>} repo
 * @param {{ enabled?: boolean }} [options]
 */
export function seedIfNeeded(repo, { enabled = true } = {}) {
  if (!enabled) return false;
  if (repo.getMeta('seeded')) return false;

  const existing = repo.bootstrap();
  if (existing.projects.length || existing.tasks.length || existing.notes.length || existing.habits.length) {
    repo.setMeta('seeded', '1');
    return false;
  }

  const today = localDate(0);
  const inThreeDays = localDate(3);

  repo.tx(() => {
    const work = repo.createProject({ name: '工作', color: '#4f46e5' });
    const personal = repo.createProject({ name: '个人', color: '#14b8a6' });

    const important = repo.createTag({ name: '重要', color: '#e5484d' });
    const idea = repo.createTag({ name: '灵感', color: '#8b5cf6' });

    repo.createTask({
      title: '点开我，看看任务详情',
      notes:
        '在详情里可以设置项目、标签、优先级、日期、开始时间和预计时长，还能添加子任务。\n\n所有修改都会自动保存。',
      priority: 2,
      scheduledDate: today,
      dueDate: today,
      projectId: personal.id,
      tagIds: [important.id],
    });

    repo.createTask({
      title: '试试快捷添加：输入「写周报 明天 下午3点 45分钟 !高」',
      notes: '日期、时间、时长、优先级、标签（#）和项目（@）都可以直接写在标题里，回车即可创建。',
      scheduledDate: today,
      projectId: personal.id,
      tagIds: [idea.id],
    });

    const first = repo.createTask({
      title: '勾选我，完成第一个任务',
      scheduledDate: today,
      projectId: personal.id,
    });
    repo.createTask({ title: '点击左侧的圆圈即可完成', parentId: first.id });
    repo.createTask({ title: '按 ⌘K（或 Ctrl+K）可以随时搜索', parentId: first.id });

    repo.createTask({
      title: '把最重要的事放进「今日焦点」',
      notes: '每天最多选三件最重要的事，先完成它们。',
      priority: 3,
      scheduledDate: inThreeDays,
      dueDate: inThreeDays,
      projectId: work.id,
      tagIds: [important.id],
    });

    repo.createNote({ title: '欢迎使用个人工作台', content: WELCOME_NOTE, pinned: true, projectId: personal.id });

    repo.createHabit({ name: '晨间计划', icon: '☀️', color: '#f59e0b' });
    repo.createHabit({ name: '运动 30 分钟', icon: '🏃', color: '#22c55e' });
    repo.createHabit({ name: '阅读 20 页', icon: '📖', color: '#6366f1' });

    repo.putDailyLog(today, { content: '' });
    repo.setMeta('seeded', '1');
    repo.setMeta('seededAt', new Date().toISOString());
  });

  return true;
}
