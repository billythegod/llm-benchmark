/* 待办 —— 按日管理的日常清单 */
import { h, today, longDate, weekdayCn, weekOf, addDays, humanDate } from '../util.js';
import { icon } from '../icons.js';
import { emptyState, dragSort } from '../components.js';
import { todoRow } from '../rows.js';
import { quickAdd } from '../quickadd.js';
import { state, actions, todosOf } from '../store.js';
import { toast, confirmToast, openModal } from '../ui.js';

const REPEAT_LABEL = { '': '不重复', daily: '每天', weekdays: '工作日', weekly: '每周', monthly: '每月' };

export function meta() {
  const s = todosOf(state.ui.todoDate);
  const overdue = state.todos.filter((t) => !t.deleted_at && !t.done && t.todo_date < today()).length;
  return {
    title: '待办',
    subtitle: `${s.filter((x) => !x.done).length} 项未完成${overdue ? ` · ${overdue} 项已过期` : ''}`,
  };
}

export function renderTodos(host, ctx) {
  const ui = state.ui;
  const date = ui.todoDate || today();
  const isToday = date === today();
  const week = weekOf(date);
  const stats = todosOf(date);
  const pending = stats.filter((t) => !t.done);
  const done = stats.filter((t) => t.done);
  const past = state.todos
    .filter((t) => !t.deleted_at && !t.done && t.todo_date < date)
    .sort((a, b) => a.todo_date.localeCompare(b.todo_date));

  const wrap = h('div', { class: 'todo-list' });

  /* -------- 周导航 -------- */
  const weekBar = h('div', { class: 'week', style: { padding: '4px 0 0' } },
    h('button', {
      class: 'icon-btn', title: '上一周', style: { alignSelf: 'center' },
      onclick: () => actions.setUi({ todoDate: addDays(date, -7) }),
    }, icon('chevL')),
    h('div', { style: { display: 'flex', gap: '4px', flex: '1' } },
      ...week.map((d) => {
        const list = todosOf(d);
        const openN = list.filter((x) => !x.done).length;
        const dots = h('span', { class: 'dots' });
        for (let i = 0; i < Math.min(3, openN); i++) dots.append(h('i', { class: 'f' }));
        if (!list.length) dots.append(h('i', { style: { opacity: '.25' } }));
        const cls = ['day', d === today() ? 'today' : '', d === date ? 'sel' : ''].join(' ');
        return h('button', {
          class: cls, title: `${d} · ${list.length ? `${openN} 项未完成` : '无安排'}`,
          onclick: () => actions.setUi({ todoDate: d }),
        },
          h('span', { class: 'dw' }, weekdayCn(d).replace('星期', '周')),
          h('span', { class: 'dn' }, String(Number(d.slice(8)))),
          dots
        );
      })
    ),
    h('button', {
      class: 'icon-btn', title: '下一周', style: { alignSelf: 'center' },
      onclick: () => actions.setUi({ todoDate: addDays(date, 7) }),
    }, icon('chevR'))
  );

  /* -------- 头部 -------- */
  const pct = stats.length ? Math.round((done.length / stats.length) * 100) : 0;
  wrap.append(weekBar);
  wrap.append(h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: '12px', margin: '16px 0 10px' } },
    h('div', {},
      h('h2', { style: { fontSize: '19px', fontWeight: '640', letterSpacing: '-.3px' } },
        isToday ? '今天' : humanDate(date)),
      h('p', { style: { fontSize: '12px', color: 'var(--text-3)' } },
        `${longDate(date)}${stats.length ? ` · 已完成 ${done.length}/${stats.length}` : ''}`)
    ),
    h('span', { style: { flex: '1' } }),
    !isToday ? h('button', { class: 'btn sm', onclick: () => actions.setUi({ todoDate: today() }) }, '回到今天') : null,
    h('button', {
      class: 'btn sm', title: `把这一天的待办复制到 ${humanDate(addDays(date, 1))}`,
      onclick: () => copyDay(date),
    }, icon('plus'), '复制到次日')
  ));

  if (stats.length) {
    wrap.append(h('div', { class: 'progress-line', style: { marginBottom: '12px' } },
      h('div', { class: 'bar' }, h('i', { style: { width: pct + '%' } })),
      h('span', {}, pct + '%')));
  }

  /* -------- 添加 -------- */
  wrap.append(h('div', { style: { marginBottom: '12px' } }, quickAdd({
    type: 'todo', date, keepOpen: true,
    placeholder: '添加待办…（可用 #标签、每天 / 每周、明天 等语法）',
    onSubmit: async (p) => {
      const t = await actions.addTodo({
        title: p.title || p.tags.join(' '),
        todo_date: date,
        repeat_rule: p.repeat,
      });
      if (p.due && p.due !== date) toast(`已添加，截止 ${humanDate(p.due)}`);
    },
  })));

  /* -------- 列表 -------- */
  const listEl = h('div', { class: 'rows', id: 'todoRows' });
  if (!stats.length) {
    listEl.append(emptyState('coffee', '这一天还没有待办', '输入框里写下第一件事，回车即可'));
  } else {
    for (const t of pending) listEl.append(row(t));
    if (done.length) {
      listEl.append(h('div', { class: 'section-head', style: { marginTop: '14px', marginBottom: '2px' } },
        h('h2', { style: { fontSize: '11.5px', color: 'var(--text-3)' } }, `已完成 ${done.length}`)));
      for (const t of done) listEl.append(row(t));
    }
  }
  wrap.append(listEl);

  function row(t) {
    return todoRow(t, {
      draggable: true,
      showDate: false,
      onToggle: async (x) => {
        const r = await actions.toggleTodo(x.id);
        if (r?.spawned) toast(`已生成下一期 · ${humanDate(r.spawned.todo_date)}`, { actionLabel: '查看', onAction: () => actions.setUi({ todoDate: r.spawned.todo_date, view: 'todos' }) });
      },
      onEdit: (x) => editTodo(x),
      onDelete: (x) => remove(x),
    });
  }

  dragSort(listEl, {
    item: '.row',
    onDrop: (ids) => actions.reorderTodos(ids),
  });

  /* -------- 历史未完成 -------- */
  if (past.length) {
    const pastEl = h('div', { class: 'rows' });
    past.slice(0, 40).forEach((t) => {
      pastEl.append(todoRow(t, {
        showDate: true,
        onToggle: (x) => actions.toggleTodo(x.id),
        onEdit: (x) => editTodo(x),
        onDelete: (x) => remove(x),
      }));
    });
    wrap.append(h('div', { style: { marginTop: '26px' } },
      h('div', { class: 'section-head' },
        h('h2', {}, '未完成的历史待办'),
        h('span', { class: 'n' }, past.length),
        h('span', { class: 'spacer' }),
        past.length > 1 ? h('button', { class: 'btn sm ghost', onclick: () => rescheduleAll(past) }, icon('calendar'), '全部顺延到今天') : null,
        h('button', { class: 'btn sm ghost', onclick: () => clearPast(past) }, '清空'),
      ),
      h('div', { class: 'card', style: { padding: '8px' } }, pastEl)
    ));
  }

  host.append(wrap);
}

async function copyDay(date) {
  const target = addDays(date, 1);
  const src = todosOf(date).filter((t) => !t.done);
  if (!src.length) return toast('当天没有待办可复制', { type: 'error' });
  for (const t of src) await actions.addTodo({ title: t.title, todo_date: target, repeat_rule: '' });
  toast(`已复制 ${src.length} 项到 ${humanDate(target)}`);
}

async function rescheduleAll(list) {
  for (const t of list) await actions.patchTodo(t.id, { todo_date: today() });
  toast(`已顺延 ${list.length} 项到今天`);
}

async function clearPast(list) {
  openModal({
    title: '清空历史未完成待办？',
    desc: `共 ${list.length} 项将被移到回收站，可恢复。`,
    confirmText: '移到回收站', danger: true,
    onConfirm: async () => {
      for (const t of list) await actions.removeTodo(t.id);
      toast('已清空');
    },
  });
}

export function editTodo(todo) {
  const titleInput = h('input', { class: 'field', name: 'title', value: todo.title, placeholder: '要做的事' });
  const noteInput = h('textarea', { class: 'md-edit', name: 'note', rows: 3, placeholder: '补充说明（可选）' }, todo.note || '');
  const dateInput = h('input', { class: 'field', type: 'date', name: 'todo_date', value: todo.todo_date });
  const repeatSel = h('select', { class: 'field', name: 'repeat_rule' },
    ...Object.entries(REPEAT_LABEL).map(([v, l]) => h('option', { value: v, selected: (todo.repeat_rule || '') === v }, l)));

  openModal({
    title: '编辑待办',
    body: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('div', {}, h('label', { class: 'fl' }, '内容'), titleInput),
      h('div', { class: 'form-row' },
        h('div', {}, h('label', { class: 'fl' }, '日期'), dateInput),
        h('div', {}, h('label', { class: 'fl' }, '重复'), repeatSel)
      ),
      h('div', {}, h('label', { class: 'fl' }, '备注'), noteInput)
    ),
    confirmText: '保存',
    onConfirm: async (form) => {
      const fd = new FormData(form);
      const title = String(fd.get('title') || '').trim();
      if (!title) { toast('内容不能为空', { type: 'error' }); return false; }
      await actions.patchTodo(todo.id, {
        title,
        note: String(fd.get('note') || ''),
        todo_date: String(fd.get('todo_date') || todo.todo_date),
        repeat_rule: String(fd.get('repeat_rule') || ''),
      });
      toast('已保存');
    },
  });
}

async function remove(todo) {
  await actions.removeTodo(todo.id);
  confirmToast(`已删除「${todo.title}」`, async () => {
    await actions.patchTodo(todo.id, { deleted_at: null });
    toast('已恢复');
  });
}