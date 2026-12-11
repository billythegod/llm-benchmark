/* 今天 —— 打开即用的日常面板 */
import { h, today, greeting, longDate, relTime, diffDays, noteExcerpt } from '../util.js';
import { icon } from '../icons.js';
import { sectionHead, emptyState } from '../components.js';
import { taskRow, todoRow } from '../rows.js';
import { quickAdd } from '../quickadd.js';
import { state, actions, openTasks, todoStats, notesAlive } from '../store.js';
import { toast, confirmToast } from '../ui.js';

function headline(stats) {
  const left = stats.total - stats.done;
  const g = greeting();
  if (!stats.total) return `${g}，今天还没有安排`;
  if (left === 0) return `${g}，今日待办已全部完成 🎉`;
  return `${g}，今天还有 ${left} 件待办`;
}

export function renderToday(host, ctx) {
  const t = state.today;
  const stats = todoStats(t);
  const open = openTasks();
  const overdue = open.filter((x) => x.due && x.due < t);
  const dueToday = open.filter((x) => x.due === t);
  const doing = open.filter((x) => x.status === 'doing');
  const upcoming = open.filter((x) => x.due && x.due > t).sort((a, b) => a.due.localeCompare(b.due));
  const recentNotes = notesAlive().slice(0, 6);
  const pct = stats.total ? Math.round((stats.done / stats.total) * 100) : 0;

  const wrap = h('div', { class: 'wrap' });

  /* -------- hero -------- */
  wrap.append(h('div', { class: 'hero' },
    h('div', {},
      h('h2', {}, headline(stats)),

      h('p', {}, `${longDate(t)}${overdue.length ? ` · 有 ${overdue.length} 项任务已逾期` : dueToday.length ? ` · ${dueToday.length} 项任务今天到期` : ''}`)
    ),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn', onclick: () => ctx.openPalette() }, icon('bolt'), '快速记录', h('kbd', {}, '⌘K'))
  ));

  /* -------- stats -------- */
  const statCards = [
    {
      k: '今日待办', icon: 'checks', v: `${stats.done}<small>/ ${stats.total}</small>`,
      cls: stats.total && stats.done === stats.total ? 'ok' : '',
      bar: pct,
      go: () => ctx.go('todos', { todoDate: t }),
    },
    { k: '未完成的任务', icon: 'target', v: String(open.length), go: () => ctx.go('tasks', { taskFilter: 'open' }) },
    { k: '逾期', icon: 'clock', v: String(overdue.length), cls: overdue.length ? 'hot' : '', go: () => ctx.go('tasks', { taskFilter: 'open', quickDue: 'overdue' }) },
    { k: '即将到期（7 天内）', icon: 'calendar', v: String(upcoming.filter((x) => diffDays(x.due, t) <= 7).length), go: () => ctx.go('tasks', { taskFilter: 'open', quickDue: 'week' }) },
    { k: '笔记', icon: 'note', v: String(notesAlive().length), go: () => ctx.go('notes') },
  ];

  wrap.append(h('div', { class: 'stats' }, ...statCards.map((s) => h('button', {
    class: `stat ${s.cls || ''}`, onclick: s.go,
  },
    h('div', { class: 'k' }, icon(s.icon), s.k),
    h('div', { class: 'v', html: s.v }),
    s.bar !== undefined ? h('div', { class: 'bar' }, h('i', { style: { width: s.bar + '%' } })) : null
  ))));

  /* -------- 今日待办 -------- */
  const todoList = h('div', { class: 'rows' });
  const pending = stats.list.filter((x) => !x.done);
  const finished = stats.list.filter((x) => x.done);
  [...pending, ...finished].forEach((td) => {
    todoList.append(todoRow(td, {
      draggable: false,
      showDate: false,
      onToggle: async (x) => {
        const r = await actions.toggleTodo(x.id);
        if (r?.spawned) toast('已生成下一期：' + r.spawned.todo_date);
      },
      onEdit: (x) => ctx.editTodo(x),
      onDelete: (x) => removeTodo(x),
    }));
  });

  const addBox = quickAdd({
    type: 'todo', date: t,
    onSubmit: async (p) => {
      await actions.addTodo({ title: p.title || p.tags.join(' '), todo_date: t, repeat_rule: p.repeat });
      toast('已加入今日待办');
    },
  });

  const pastPending = state.todos.filter((x) => !x.deleted_at && !x.done && x.todo_date < t);

  const todoSection = h('div', { class: 'section card', style: { padding: '14px 14px 12px' } },
    sectionHead('今日待办', stats.total ? `${stats.done}/${stats.total}` : null, [
      pastPending.length ? h('button', {
        class: 'btn sm ghost', title: '查看历史未完成的待办',
        onclick: () => ctx.go('todos', { todoDate: t }),
      }, icon('clock'), `历史 ${pastPending.length}`) : null,
      h('button', { class: 'btn sm ghost', onclick: () => ctx.go('todos', { todoDate: t }) }, '查看全部', icon('chevR')),
    ]),
    stats.total
      ? h('div', { class: 'progress-line', style: { marginBottom: '10px' } },
          h('div', { class: 'bar' }, h('i', { style: { width: pct + '%' } })),
          h('span', {}, pct + '%'))
      : null,
    stats.total ? todoList : emptyState('coffee', '今天还没有安排', '在下方输入框添加第一件事'),
    h('div', { style: { marginTop: '10px' } }, addBox)
  );

  /* -------- 需要关注 -------- */
  const focusRows = h('div', { class: 'rows' });
  const focus = [...overdue, ...dueToday];
  if (!focus.length) {
    focusRows.append(emptyState('sparkle', '没有逾期或今天到期的任务', '保持得不错'));
  } else {
    focus.sort((a, b) => (a.due || '').localeCompare(b.due || '')).slice(0, 12).forEach((tk) => {
      focusRows.append(taskRow(tk, {
        onToggle: (x) => actions.toggleTask(x.id),
        onOpen: (x) => ctx.go('tasks', { taskDetailId: x.id }),
        onDelete: (x) => removeTask(x),
        onSnooze: async (x) => {
          await actions.patchTask(x.id, { due: today() });
          toast('已顺延到今天');
        },
      }));
    });
  }

  const focusSection = h('div', { class: 'section card', style: { padding: '14px' } },
    sectionHead('需要关注', focus.length || null, [
      overdue.length ? h('span', { class: 'chip due over' }, icon('clock'), `逾期 ${overdue.length}`) : null,
      dueToday.length ? h('span', { class: 'chip due soon' }, icon('calendar'), `今天 ${dueToday.length}`) : null,
    ]),
    focusRows
  );

  wrap.append(h('div', { class: 'grid2' }, todoSection, focusSection));

  /* -------- 进行中 / 最近笔记 -------- */
  const doingRows = h('div', { class: 'rows' });
  const doingList = (doing.length ? doing : open.filter((x) => !x.due)).slice(0, 8);
  if (!doingList.length) {
    doingRows.append(emptyState('inbox',
      doing.length ? '暂无进行中的任务' : '暂无未完成的任务',
      '去任务页添加一个吧'));
  }
  doingList.forEach((tk) => doingRows.append(taskRow(tk, {
    onToggle: (x) => actions.toggleTask(x.id),
    onOpen: (x) => ctx.go('tasks', { taskDetailId: x.id }),
    onDelete: (x) => removeTask(x),
    onStatus: (x) => ctx.cycleStatus(x),
  })));

  const doingSection = h('div', { class: 'section card', style: { padding: '14px' } },
    sectionHead(doing.length ? '进行中' : '待办任务', doingList.length || null, [
      h('button', { class: 'btn sm ghost', onclick: () => ctx.go('tasks', { taskFilter: 'open' }) }, '全部任务', icon('chevR')),
    ]),
    doingRows
  );

  const noteRows = h('div', {});
  if (!recentNotes.length) noteRows.append(emptyState('note', '还没有笔记', '按 ⌘K 快速记一笔'));
  recentNotes.forEach((n) => {
    noteRows.append(h('button', {
      class: 'notes-list-item', style: { padding: '8px 10px' },
      onclick: () => ctx.go('notes', { noteId: n.id }),
    },
      h('div', { class: 't' }, n.pinned ? h('span', { class: 'pin' }, icon('pin')) : null, h('span', { class: 'txt' }, n.title || '无标题笔记')),
      h('div', { class: 's' }, noteExcerpt(n.body, 90) || '（空）'),
      h('div', { class: 'f' },
        ...String(n.tags || '').split(/\s+/).filter(Boolean).slice(0, 3).map((t) => h('span', { class: 'chip tag' }, t)),
        h('time', {}, relTime(n.updated_at))
      )
    ));
  });

  const noteSection = h('div', { class: 'section card', style: { padding: '14px' } },
    sectionHead('最近笔记', recentNotes.length || null, [
      h('button', { class: 'btn sm ghost', onclick: () => ctx.go('notes') }, '打开笔记', icon('chevR')),
    ]),
    noteRows
  );

  wrap.append(h('div', { class: 'grid2' }, doingSection, noteSection));

  host.append(wrap);
}

/* 带撤销的删除 */
async function removeTask(task) {
  await actions.removeTask(task.id);
  confirmToast(`已删除「${task.title}」`, async () => {
    await actions.patchTask(task.id, { deleted_at: null });
  });
}

async function removeTodo(todo) {
  await actions.removeTodo(todo.id);
  confirmToast(`已删除「${todo.title}」`, async () => {
    await actions.patchTodo(todo.id, { deleted_at: null });
  });
}