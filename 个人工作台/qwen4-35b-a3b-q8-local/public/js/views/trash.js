/* 回收站 */
import { h, relTime, humanDate } from '../util.js';
import { icon } from '../icons.js';
import { emptyState } from '../components.js';
import { state, actions } from '../store.js';
import { toast, confirmToast, confirmDialog } from '../ui.js';

export function meta() {
  return { title: '回收站', subtitle: '删除的项目可在此恢复' };
}

export function renderTrash(host) {
  const wrap = h('div', { class: 'wrap' });

  const groups = [
    {
      key: 'task', icon: 'target', label: '任务',
      items: state.tasks.filter((t) => t.deleted_at).sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || '')),
      title: (t) => t.title,
      sub: (t) => [t.project, t.due ? '截止 ' + t.due : null].filter(Boolean).join(' · '),
      restore: (id) => actions.patchTask(id, { deleted_at: null }),
      purge: (id) => actions.removeTask(id, true),
    },
    {
      key: 'todo', icon: 'checks', label: '待办',
      items: state.todos.filter((t) => t.deleted_at).sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || '')),
      title: (t) => t.title,
      sub: (t) => humanDate(t.todo_date),
      restore: (id) => actions.patchTodo(id, { deleted_at: null }),
      purge: (id) => actions.removeTodo(id, true),
    },
    {
      key: 'note', icon: 'note', label: '笔记',
      items: state.notes.filter((n) => n.deleted_at).sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || '')),
      title: (n) => n.title || '无标题笔记',
      sub: (n) => (n.body || '').slice(0, 60),
      restore: (id) => actions.patchNote(id, { deleted_at: null }),
      purge: (id) => actions.removeNote(id, true),
    },
  ];

  const total = groups.reduce((n, g) => n + g.items.length, 0);

  wrap.append(h('div', { class: 'hero' },
    h('div', {},
      h('h2', {}, '回收站'),
      h('p', {}, total ? `共 ${total} 个项目等待处理` : '这里是空的')
    ),
    h('span', { class: 'spacer' }),
    total ? h('button', { class: 'btn danger', onclick: purgeAll }, icon('trash'), '全部彻底删除') : null
  ));

  if (!total) {
    wrap.append(emptyState('trash', '回收站是空的', '删除的任务、待办和笔记会先移到这里'));
    host.append(wrap);
    return;
  }

  for (const g of groups) {
    if (!g.items.length) continue;
    const rows = h('div', { class: 'rows' });
    for (const item of g.items) {
      rows.append(h('div', { class: 'row trash-row' },
        h('span', { class: 'badge-kind' }, g.label),
        h('div', { class: 'body' },
          h('div', { class: 'ttl' }, g.title(item)),
          h('div', { class: 'meta' },
            h('span', { class: 'add-hint' }, [g.sub(item), '删除于 ' + relTime(item.deleted_at)].filter(Boolean).join(' · '))
          )
        ),
        h('div', { class: 'row-actions', style: { opacity: '1' } },
          h('button', {
            title: '恢复', onclick: async () => {
              await g.restore(item.id);
              toast(`已恢复「${g.title(item)}」`);
            },
          }, icon('restore')),
          h('button', {
            title: '彻底删除', onclick: async () => {
              if (!(await confirmDialog({ title: '彻底删除？', desc: '此操作无法撤销。', confirmText: '彻底删除', danger: true }))) return;
              await g.purge(item.id);
              toast('已彻底删除');
            },
          }, icon('trashSm'))
        )
      ));
    }
    wrap.append(h('div', { class: 'section card', style: { padding: '12px 12px 8px', marginBottom: '14px' } },
      h('div', { class: 'section-head' }, h('h2', {}, g.label), h('span', { class: 'n' }, g.items.length)),
      rows));
  }

  host.append(wrap);

  async function purgeAll() {
    if (!(await confirmDialog({
      title: '彻底删除回收站中的全部内容？',
      desc: `共 ${total} 个项目将被永久移除，无法恢复。建议先在「数据」页导出备份。`,
      confirmText: '全部删除', danger: true,
    }))) return;
    await actions.purge();
    toast('回收站已清空');
  }
}