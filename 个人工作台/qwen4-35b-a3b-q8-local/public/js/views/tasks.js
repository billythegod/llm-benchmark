/* 任务 —— 列表 + 详情双栏 */
import { h, today, relTime, diffDays, debounce } from '../util.js';
import { icon } from '../icons.js';
import { emptyState, dragSort, checkbox, tagChips } from '../components.js';
import { taskRow, splitTags } from '../rows.js';
import { quickAdd } from '../quickadd.js';
import { renderMarkdown } from '../markdown.js';
import { state, actions, openTasks } from '../store.js';
import { toast, confirmToast, openModal, openMenu } from '../ui.js';

const STATUS_LABEL = { todo: '待办', doing: '进行中', done: '已完成' };

export function meta() {
  const n = openTasks().length;
  return { title: '任务', subtitle: n ? `${n} 项未完成` : '全部完成' };
}

export function renderTasks(host, ctx) {
  const ui = state.ui;
  const q = (ui.search || '').trim().toLowerCase();

  let list = state.tasks.filter((t) => !t.deleted_at);
  if (ui.taskFilter === 'open') list = list.filter((t) => t.status !== 'done');
  if (ui.taskFilter === 'done') list = list.filter((t) => t.status === 'done');
  if (ui.taskProject) list = list.filter((t) => t.project === ui.taskProject);
  if (ui.taskTag) list = list.filter((t) => splitTags(t.tags).includes(ui.taskTag));
  if (ui.taskQuick === 'overdue') list = list.filter((t) => t.status !== 'done' && t.due && t.due < today());
  if (ui.taskQuick === 'week') list = list.filter((t) => t.status !== 'done' && t.due && diffDays(t.due, today()) >= 0 && diffDays(t.due, today()) <= 7);
  if (q) {
    list = list.filter((t) =>
      (t.title + ' ' + t.notes + ' ' + t.project + ' ' + t.tags + ' ' + (t.items || []).map((i) => i.title).join(' '))
        .toLowerCase().includes(q));
  }

  const sorters = {
    manual: (a, b) => a.sort_order - b.sort_order || a.id - b.id,
    due: (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || b.priority - a.priority,
    priority: (a, b) => b.priority - a.priority || (a.due || '9999').localeCompare(b.due || '9999'),
    created: (a, b) => b.created_at.localeCompare(a.created_at),
    updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
  };
  list = [...list].sort(sorters[ui.taskSort] || sorters.manual);

  const selected = state.tasks.find((t) => t.id === ui.taskDetailId && !t.deleted_at) || null;

  const hostEl = h('div', { class: `split${selected ? ' show-detail' : ' no-detail'}` });

  /* ================= 左：列表 ================= */
  const pane = h('div', { class: 'pane' });

  const toolbar = h('div', { class: 'toolbar' },
    h('div', { class: 'seg' },
      ...[['open', '进行中'], ['done', '已完成'], ['all', '全部']].map(([k, label]) =>
        h('button', {
          class: ui.taskFilter === k ? 'on' : '',
          onclick: () => actions.setUi({ taskFilter: k }),
        }, label))
    ),
    ui.taskProject ? filterPill(`项目：${ui.taskProject}`, () => actions.setUi({ taskProject: '' })) : null,
    ui.taskTag ? filterPill(`#${ui.taskTag}`, () => actions.setUi({ taskTag: '' })) : null,
    ui.taskQuick === 'overdue' ? filterPill('已逾期', () => actions.setUi({ taskQuick: '' })) : null,
    ui.taskQuick === 'week' ? filterPill('7 天内到期', () => actions.setUi({ taskQuick: '' })) : null,
    h('span', { class: 'spacer' }),
    h('span', { class: 'add-hint' }, `${list.length} 项`),
    h('select', {
      class: 'field', style: { width: 'auto', height: '27px', padding: '0 6px', fontSize: '12px' },
      dataset: { fk: 'tasksort' },
      onchange: (e) => actions.setUi({ taskSort: e.target.value }),
    },
      ...[['manual', '手动排序'], ['due', '按截止日'], ['priority', '按优先级'], ['updated', '按更新时间'], ['created', '按创建时间']]
        .map(([v, l]) => h('option', { value: v, selected: ui.taskSort === v }, l))
    ),
    h('button', { class: 'btn sm primary', onclick: () => focusNew() }, icon('plus'), '新建')
  );

  const scroll = h('div', { class: 'pane-scroll', dataset: { fk: 'tasks-scroll' } });

  const rows = h('div', { class: 'rows', id: 'taskRows' });
  if (!list.length) {
    rows.append(emptyState('inbox', q ? '没有匹配的任务' : '这里空空如也', q ? '换个关键词，或按 ⌘K 全局搜索' : '点击下方按钮添加第一个任务'));
  } else {
    for (const t of list) {
      rows.append(taskRow(t, {
        selected: t.id === ui.taskDetailId,
        draggable: ui.taskSort === 'manual' && !q,
        onToggle: (x) => actions.toggleTask(x.id),
        onOpen: (x) => actions.setUi({ taskDetailId: x.id }),
        onDelete: (x) => removeTask(x),
        onTag: (tag) => actions.setUi({ taskTag: tag }),
        onSnooze: async (x) => { await actions.patchTask(x.id, { due: today() }); toast('已顺延到今天'); },
        onEdit: (x) => actions.setUi({ taskDetailId: x.id }),
      }));
    }
  }

  const addWrap = h('div', { id: 'taskAddWrap', style: { marginTop: '10px', display: 'none' } });
  function focusNew() {
    addWrap.style.display = 'block';
    addWrap.innerHTML = '';
    addWrap.append(quickAdd({
      type: 'task',
      onSubmit: async (p) => {
        const t = await actions.addTask({
          title: p.title, project: p.project, priority: p.priority,
          due: p.due, tags: p.tags.join(','),
          status: ui.taskFilter === 'done' ? 'todo' : 'todo',
        });
        toast('已创建任务');
        actions.setUi({ taskDetailId: t.id });
      },
      onCancel: () => { addWrap.style.display = 'none'; },
      onBlur: () => { if (!addWrap.querySelector('input')?.value) addWrap.style.display = 'none'; },
    }));
    addWrap.focusInput?.();
  }

  scroll.append(rows, addWrap);
  pane.append(toolbar, scroll, h('div', { style: { padding: '0 18px 14px' } },
    h('button', { class: 'add-row', onclick: focusNew }, icon('plus'), '添加任务')));

  hostEl.append(pane);

  /* ================= 右：详情 ================= */
  if (selected) hostEl.append(detailPane(selected, ctx));
  else if (list.length) {
    hostEl.append(h('div', { class: 'pane right empty-detail' },
      h('div', { class: 'detail-body', style: { display: 'grid', placeItems: 'center' } },
        emptyState('pencil', '选择左侧任务查看详情', '也可以直接勾选完成'))));
  }

  host.append(hostEl);

  if (ui.taskSort === 'manual' && !q) {
    dragSort(rows, {
      item: '.row',
      disabled: () => state.ui.taskSort !== 'manual',
      onDrop: (ids) => actions.reorderTasks(ids),
    });
  }

  function filterPill(label, clear) {
    return h('button', { class: 'filter-btn on', onclick: clear }, label, icon('x'));
  }
}

/* ------------------------------ 详情面板 ------------------------------ */

function detailPane(task, ctx) {
  const done = task.status === 'done';
  const items = task.items || [];
  const doneCount = items.filter((i) => i.done).length;

  const titleEl = h('textarea', {
    class: 'detail-title', rows: 1, placeholder: '任务标题',
    dataset: { fk: 'detail-title' },
    oninput: (e) => { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
  }, task.title);
  setTimeout(() => { titleEl.style.height = 'auto'; titleEl.style.height = titleEl.scrollHeight + 'px'; }, 0);

  const saveTitle = debounce(async (v) => {
    if (v === task.title) return;
    await actions.patchTask(task.id, { title: v }, { quiet: true });
    patchTaskRow(task.id, { title: v });
  }, 500);
  titleEl.addEventListener('input', (e) => saveTitle(e.target.value));

  /* 状态 */
  const statusSeg = h('div', { class: 'seg' },
    ...['todo', 'doing', 'done'].map((s) => h('button', {
      class: task.status === s ? 'on' : '',
      onclick: async () => { await actions.patchTask(task.id, { status: s }); },
    }, STATUS_LABEL[s]))
  );

  /* 项目 */
  const projectInput = h('input', {
    class: 'field', type: 'text', value: task.project || '', list: 'projectDatalist',
    placeholder: '未分配', dataset: { fk: 'detail-project' },
    onchange: (e) => actions.patchTask(task.id, { project: e.target.value.trim() }),
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
  });

  /* 优先级 */
  const prioSeg = h('div', { class: 'seg' },
    ...[[0, '无'], [1, '低'], [2, '中'], [3, '高']].map(([v, l]) => h('button', {
      class: (task.priority | 0) === v ? 'on' : '',
      onclick: () => actions.patchTask(task.id, { priority: v }),
    }, l))
  );

  /* 截止日 */
  const dueInput = h('input', {
    class: 'field', type: 'date', value: task.due || '',
    style: { width: 'auto' }, dataset: { fk: 'detail-due' },
    onchange: (e) => actions.patchTask(task.id, { due: e.target.value || null }),
  });
  const dueQuick = h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
    ...[['今天', today()], ['明天', shift(1)], ['本周末', nextWeekend()], ['下周', shift(7)]].map(([l, v]) =>
      h('button', { class: 'filter-btn', onclick: () => actions.patchTask(task.id, { due: v }) }, l)),
    task.due ? h('button', { class: 'filter-btn', onclick: () => actions.patchTask(task.id, { due: null }) }, '清除') : null
  );

  /* 标签 */
  const tagInput = h('input', {
    class: 'field', type: 'text', value: splitTags(task.tags).join(' '),
    placeholder: '用空格分隔多个标签', dataset: { fk: 'detail-tags' },
    onchange: (e) => actions.patchTask(task.id, { tags: e.target.value }),
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
  });

  /* 清单 */
  const listEl = h('div', { class: 'checklist' });
  for (const it of items) {
    const row = h('div', { class: 'row', dataset: { id: String(it.id), iid: String(it.id) } },
      checkbox(!!it.done, () => actions.patchItem(it.id, { done: !it.done })),
      h('div', { class: 'body' }, h('div', { class: 'ttl', contenteditable: 'true', dataset: { fk: 'item-' + it.id } }, it.title)),
      h('div', { class: 'row-actions' },
        h('button', { title: '删除', onclick: () => actions.removeItem(it.id) }, icon('trashSm'))
      )
    );
    const editable = row.querySelector('[contenteditable]');
    editable.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); editable.blur(); } });
    editable.addEventListener('blur', () => {
      const v = editable.textContent.trim();
      if (v && v !== it.title) actions.patchItem(it.id, { title: v });
      else if (!v) editable.textContent = it.title;
    });
    listEl.append(row);
  }

  const itemInput = h('input', {
    class: 'mini-input', type: 'text', placeholder: '添加子任务，回车确认',
    dataset: { fk: 'detail-newitem' },
    onkeydown: async (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = e.target.value.trim();
      if (!v) return;
      e.target.value = '';
      await actions.addItem(task.id, v);
    },
  });

  /* 备注 (Markdown) */
  let previewMode = false;
  const notesArea = h('textarea', {
    class: 'md-edit', placeholder: '补充说明、链接、步骤…  支持 Markdown',
    dataset: { fk: 'detail-notes' }, style: { minHeight: '170px' },
  }, task.notes || '');
  const notesPrev = h('div', { class: 'md note-preview', style: { display: 'none', border: '1px solid var(--border)', borderRadius: '9px', padding: '10px 12px', minHeight: '170px' } });
  const previewBtn = h('button', {
    class: 'filter-btn', title: '切换预览',
    onclick: () => {
      previewMode = !previewMode;
      previewBtn.classList.toggle('on', previewMode);
      if (previewMode) notesPrev.innerHTML = renderMarkdown(notesArea.value);
      notesArea.style.display = previewMode ? 'none' : '';
      notesPrev.style.display = previewMode ? '' : 'none';
    },
  }, icon('eye'), '预览');
  const saveNotes = debounce(async () => {
    await actions.patchTask(task.id, { notes: notesArea.value }, { quiet: true });
  }, 600);
  notesArea.addEventListener('input', saveNotes);
  notesArea.addEventListener('blur', () => saveNotes.flush());
  notesArea.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); wrapSel(notesArea, '**', '**'); saveNotes.flush(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') { e.preventDefault(); wrapSel(notesArea, '*', '*'); saveNotes.flush(); }
  });

  const detail = h('div', { class: 'detail' },
    h('div', { class: 'detail-head' },
      h('button', { class: 'icon-btn', title: '关闭详情', onclick: () => actions.setUi({ taskDetailId: null }) }, icon('x')),
      h('span', { class: 'spacer', style: { flex: '1' } }),
      h('span', { class: 'add-hint' }, `创建于 ${relTime(task.created_at)}`),
      h('button', {
        class: 'icon-btn', title: '更多操作',
        onclick: (e) => openMenu(e.currentTarget, [
          { label: task.status === 'done' ? '重新打开' : '标记完成', icon: 'check', onClick: () => actions.patchTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' }) },
          { label: '复制为新任务', icon: 'plus', onClick: async () => {
              await actions.addTask({ ...task, id: undefined, title: task.title + '（副本）', due: null, status: 'todo' });
              toast('已复制');
            } },
          '-',
          { label: '删除任务', icon: 'trash', danger: true, onClick: () => removeTask(task) },
        ])
      }, icon('dots'))
    ),
    h('div', { class: 'detail-body' },
      h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: '10px' } },
        h('div', { style: { paddingTop: '5px' } },
          checkbox(done, () => actions.patchTask(task.id, { status: done ? 'todo' : 'done' }))),
        h('div', { style: { flex: '1', minWidth: '0' } }, titleEl)
      ),
      statusSeg && h('div', { style: { marginTop: '10px' } }, statusSeg),

      h('div', { class: 'meta-grid', style: { marginTop: '18px' } },
        h('div', { class: 'k' }, icon('folder'), '项目'), projectInput,
        h('div', { class: 'k' }, icon('flag'), '优先级'), prioSeg,
        h('div', { class: 'k' }, icon('calendar'), '截止'),
        h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, dueInput, dueQuick)
      ),

      h('div', { class: 'meta-grid' },
        h('div', { class: 'k' }, icon('tag'), '标签'), tagInput
      ),
      tagChips(splitTags(task.tags)).length ? h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap', margin: '-8px 0 14px' } }, ...tagChips(splitTags(task.tags))) : null,

      h('div', { class: 'section-head', style: { marginTop: '14px' } },
        h('h2', {}, '子任务'),
        items.length ? h('span', { class: 'n' }, `${doneCount}/${items.length}`) : null,
        h('span', { class: 'spacer' })
      ),
      items.length ? h('div', {},
        h('div', { class: 'progress-line' },
          h('div', { class: 'bar' }, h('i', { style: { width: (items.length ? (doneCount / items.length) * 100 : 0) + '%' } })),
          h('span', {}, items.length ? Math.round((doneCount / items.length) * 100) + '%' : '')
        ), listEl) : null,
      h('div', { class: 'add-box', style: { marginTop: '6px' } },
        h('span', { style: { color: 'var(--text-3)', display: 'flex' } }, icon('plus')), itemInput),

      h('div', { class: 'section-head', style: { marginTop: '20px' } },
        h('h2', {}, '备注'), h('span', { class: 'spacer' }), previewBtn),
      notesArea, notesPrev,

      h('div', { style: { marginTop: '22px', paddingTop: '12px', borderTop: '1px solid var(--border)', display: 'flex', gap: '14px', fontSize: '11px', color: 'var(--text-3)' } },
        h('span', {}, '更新于 ' + relTime(task.updated_at)),
        done && task.done_at ? h('span', {}, '完成于 ' + relTime(task.done_at)) : null,
        h('span', { style: { marginLeft: 'auto' } }, `#${task.id}`))
    )
  );

  const pane = h('div', { class: 'pane right' }, detail);
  return pane;
}

/* ------------------------------ 小工具 ------------------------------ */

function shift(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nextWeekend() {
  const d = new Date();
  const add = (6 - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + add);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function wrapSel(textarea, before, after) {
  const { selectionStart: s, selectionEnd: e, value } = textarea;
  const sel = value.slice(s, e) || '文本';
  textarea.value = value.slice(0, s) + before + sel + after + value.slice(e);
  textarea.focus();
  textarea.setSelectionRange(s + before.length, s + before.length + sel.length);
}

function refreshListOnly() {
  // 就地保存后，局部刷新列表（不重建详情输入框）
  document.dispatchEvent(new CustomEvent('wb:refresh-quiet'));
}

/** 就地更新列表中的任务行文本，避免重渲染打断输入 */
function patchTaskRow(id, patch) {
  const row = document.querySelector(`#taskRows .row[data-id="${id}"] .ttl`);
  if (row && patch.title !== undefined) row.textContent = patch.title || '（无标题）';
}

async function removeTask(task) {
  await actions.removeTask(task.id);
  confirmToast(`已删除「${task.title || '任务'}」`, async () => {
    await actions.patchTask(task.id, { deleted_at: null });
    toast('已恢复');
  });
}