/* 全局动作：新建/编辑 任务、项目、习惯、笔记，数据管理 */

import { store } from './store.js';
import { api } from './api.js';
import { esc, icon, todayKey, fmtCN, wordCount } from './util.js';
import { openModal, closeModal, confirmDialog, toast } from './ui.js';
import { applyTheme, cycleTheme, storedTheme, themeLabel } from './theme.js';

const PRIORITIES = ['无', '低', '中', '高'];
const STATUSES = [
  ['todo', '待办'],
  ['doing', '进行中'],
  ['done', '已完成'],
];

const ui = { lastProject: null };

function field(label, control, hint = '') {
  return `<div class="field"><label>${esc(label)}</label>${control}${hint ? `<span style="font-size:11.5px;color:var(--faint)">${esc(hint)}</span>` : ''}</div>`;
}

/* --------------------------------- 任务 --------------------------------- */

export function openTaskModal(taskId = null, preset = {}) {
  const task = taskId ? store.tasks.find((t) => t.id === taskId) : null;
  if (taskId && !task) return;

  const projects = store.projects;
  const fallbackProject = preset.projectId || ui.lastProject || projects[0]?.id || null;
  const value = task || {
    title: preset.title || '',
    notes: '',
    projectId: fallbackProject,
    status: 'todo',
    priority: 2,
    due: preset.due || todayKey(),
    tags: [],
  };

  const projectOptions = [
    `<option value="">无项目</option>`,
    ...projects.map(
      (p) => `<option value="${esc(p.id)}"${value.projectId === p.id ? ' selected' : ''}>${esc(p.name)}</option>`
    ),
  ].join('');

  const body = `
    <form id="taskForm" style="display:flex;flex-direction:column;gap:13px">
      ${field('标题', `<input class="input" name="title" autofocus placeholder="要做什么？" value="${esc(value.title)}" maxlength="200" />`)}
      ${field('描述', `<textarea class="textarea" name="notes" rows="3" placeholder="补充细节、链接、下一步动作…（可选）">${esc(value.notes)}</textarea>`)}
      <div class="two-col">
        ${field('项目', `<select class="select" name="projectId">${projectOptions}</select>`)}
        ${field('截止日期', `<input class="input" type="date" name="due" value="${esc(value.due || '')}" />`)}
      </div>
      <div class="two-col">
        ${field(
          '状态',
          `<div class="seg" name="status">${STATUSES.map(
            ([k, label]) =>
              `<button type="button" data-status="${k}" class="${value.status === k ? 'on' : ''}">${label}</button>`
          ).join('')}</div>`
        )}
        ${field(
          '优先级',
          `<div class="seg" name="priority">${PRIORITIES.map(
            (label, i) =>
              `<button type="button" data-priority="${i}" class="${value.priority === i ? 'on' : ''}">${label}</button>`
          ).join('')}</div>`
        )}
      </div>
      ${field('标签', `<input class="input" name="tags" placeholder="用逗号分隔，如：设计, 改版" value="${esc((value.tags || []).join(', '))}" />`)}
    </form>`;

  const footer = `
    ${task ? `<button class="btn ghost danger" data-delete>${icon('trash')}删除</button>` : ''}
    <span class="spacer"></span>
    <button class="btn ghost" data-close>取消</button>
    <button class="btn primary" data-save>${task ? '保存' : '创建'}</button>`;

  let status = value.status;
  let priority = value.priority;

  openModal({
    title: task ? '编辑任务' : '新建任务',
    body,
    footer,
    onMount: (el, close) => {
      el.querySelectorAll('[data-status]').forEach((b) =>
        b.addEventListener('click', () => {
          status = b.dataset.status;
          el.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('on', x === b));
        })
      );
      el.querySelectorAll('[data-priority]').forEach((b) =>
        b.addEventListener('click', () => {
          priority = Number(b.dataset.priority);
          el.querySelectorAll('[data-priority]').forEach((x) => x.classList.toggle('on', x === b));
        })
      );

      const form = el.querySelector('#taskForm');
      const save = async () => {
        const data = new FormData(form);
        const payload = {
          title: String(data.get('title') || '').trim(),
          notes: String(data.get('notes') || ''),
          projectId: String(data.get('projectId') || '') || null,
          due: String(data.get('due') || '') || null,
          tags: String(data.get('tags') || '')
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean),
          status,
          priority,
        };
        if (!payload.title) {
          toast('请先填写标题', 'error');
          form.querySelector('[name=title]').focus();
          return;
        }
        ui.lastProject = payload.projectId;
        try {
          if (task) await store.updateTask(task.id, payload);
          else await store.createTask(payload);
          close();
          store.emit();
          toast(task ? '任务已更新' : '任务已创建');
        } catch (err) {
          toast(err.message, 'error');
        }
      };

      el.querySelector('[data-save]').addEventListener('click', save);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        save();
      });
      el.querySelector('[data-close]').addEventListener('click', close);

      const del = el.querySelector('[data-delete]');
      if (del) {
        del.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '删除任务',
            message: `确定删除「<b>${esc(task.title)}</b>」吗？此操作不可撤销。`,
            confirmText: '删除',
            danger: true,
          });
          if (!ok) return;
          await store.deleteTask(task.id);
          close();
          toast('任务已删除');
        });
      }
    },
  });
}

/* --------------------------------- 项目 --------------------------------- */

export function openProjectModal(projectId = null) {
  const project = projectId ? store.projects.find((p) => p.id === projectId) : null;
  const palette = ['#d4552f', '#2f6b57', '#4a5bd0', '#b8860b', '#2b7fa8', '#8e5bd0', '#c0392b'];
  const current = project?.color || palette[0];

  const body = `
    <form id="projectForm" style="display:flex;flex-direction:column;gap:13px">
      ${field('名称', `<input class="input" name="name" autofocus placeholder="例如：官网改版" value="${esc(project?.name || '')}" maxlength="60" />`)}
      ${field(
        '颜色',
        `<div style="display:flex;gap:8px;flex-wrap:wrap" id="colorRow">
          ${palette
            .map(
              (c) =>
                `<button type="button" data-color="${c}" aria-label="颜色 ${c}" style="width:26px;height:26px;border-radius:8px;background:${c};outline:2px solid transparent;outline-offset:2px;${c === current ? 'outline-color:var(--text)' : ''}"></button>`
            )
            .join('')}
        </div>`
      )}
    </form>`;

  const footer = `
    ${project ? `<button class="btn ghost danger" data-delete>${icon('trash')}删除</button>` : ''}
    <span class="spacer"></span>
    <button class="btn ghost" data-close>取消</button>
    <button class="btn primary" data-save>${project ? '保存' : '创建'}</button>`;

  let color = current;

  openModal({
    title: project ? '编辑项目' : '新建项目',
    size: 'narrow',
    body,
    footer,
    onMount: (el, close) => {
      el.querySelectorAll('[data-color]').forEach((b) =>
        b.addEventListener('click', () => {
          color = b.dataset.color;
          el.querySelectorAll('[data-color]').forEach((x) => {
            x.style.outlineColor = x === b ? 'var(--text)' : 'transparent';
          });
        })
      );

      const save = async () => {
        const name = el.querySelector('[name=name]').value.trim();
        if (!name) {
          toast('请填写项目名称', 'error');
          return;
        }
        try {
          if (project) await store.updateProject(project.id, { name, color });
          else await store.createProject({ name, color });
          close();
          toast(project ? '项目已更新' : '项目已创建');
        } catch (err) {
          toast(err.message, 'error');
        }
      };

      el.querySelector('[data-save]').addEventListener('click', save);
      el.querySelector('[name=name]').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') save();
      });
      el.querySelector('[data-close]').addEventListener('click', close);

      const del = el.querySelector('[data-delete]');
      if (del) {
        del.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '删除项目',
            message: `删除项目「<b>${esc(project.name)}</b>」后，其中的任务会变为「无项目」，任务本身不会被删除。`,
            confirmText: '删除',
            danger: true,
          });
          if (!ok) return;
          await store.deleteProject(project.id);
          close();
          toast('项目已删除');
        });
      }
    },
  });
}

/* --------------------------------- 习惯 --------------------------------- */

const HABIT_ICONS = ['target', 'sunrise', 'book', 'activity', 'droplet', 'sparkles', 'flag'];
const HABIT_COLORS = ['#d4552f', '#2f6b57', '#4a5bd0', '#b8860b', '#2b7fa8', '#8e5bd0'];

export function openHabitModal(habitId = null) {
  const habit = habitId ? store.habits.find((h) => h.id === habitId) : null;
  const value = habit || { name: '', icon: 'target', color: HABIT_COLORS[1], target: 1, unit: '次' };

  const body = `
    <form id="habitForm" style="display:flex;flex-direction:column;gap:13px">
      ${field('名称', `<input class="input" name="name" autofocus placeholder="例如：阅读 30 分钟" value="${esc(value.name)}" maxlength="60" />`)}
      <div class="two-col">
        ${field('每日目标', `<input class="input" type="number" name="target" min="1" max="50" value="${value.target}" />`)}
        ${field('单位', `<input class="input" name="unit" placeholder="次 / 杯 / 页" value="${esc(value.unit)}" maxlength="6" />`)}
      </div>
      ${field(
        '图标',
        `<div style="display:flex;gap:7px;flex-wrap:wrap" id="iconRow">
          ${HABIT_ICONS.map(
            (i) =>
              `<button type="button" data-icon="${i}" style="width:34px;height:34px;border-radius:10px;border:1px solid var(--line);display:grid;place-items:center;color:var(--muted);${i === value.icon ? 'border-color:var(--accent);color:var(--accent);background:var(--accent-soft)' : ''}">${icon(i)}</button>`
          ).join('')}
        </div>`
      )}
      ${field(
        '颜色',
        `<div style="display:flex;gap:8px;flex-wrap:wrap" id="colorRow">
          ${HABIT_COLORS.map(
            (c) =>
              `<button type="button" data-color="${c}" style="width:26px;height:26px;border-radius:8px;background:${c};outline:2px solid transparent;outline-offset:2px;${c === value.color ? 'outline-color:var(--text)' : ''}"></button>`
          ).join('')}
        </div>`
      )}
    </form>`;

  const footer = `
    ${habit ? `<button class="btn ghost danger" data-delete>${icon('trash')}删除</button>` : ''}
    <span class="spacer"></span>
    <button class="btn ghost" data-close>取消</button>
    <button class="btn primary" data-save>${habit ? '保存' : '创建'}</button>`;

  let iconName = value.icon;
  let color = value.color;

  openModal({
    title: habit ? '编辑习惯' : '新建习惯',
    size: 'narrow',
    body,
    footer,
    onMount: (el, close) => {
      el.querySelectorAll('[data-icon]').forEach((b) =>
        b.addEventListener('click', () => {
          iconName = b.dataset.icon;
          el.querySelectorAll('[data-icon]').forEach((x) => {
            const on = x === b;
            x.style.borderColor = on ? 'var(--accent)' : 'var(--line)';
            x.style.color = on ? 'var(--accent)' : 'var(--muted)';
            x.style.background = on ? 'var(--accent-soft)' : 'transparent';
          });
        })
      );
      el.querySelectorAll('[data-color]').forEach((b) =>
        b.addEventListener('click', () => {
          color = b.dataset.color;
          el.querySelectorAll('[data-color]').forEach((x) => {
            x.style.outlineColor = x === b ? 'var(--text)' : 'transparent';
          });
        })
      );

      const save = async () => {
        const name = el.querySelector('[name=name]').value.trim();
        const target = Math.max(1, Math.min(50, Number(el.querySelector('[name=target]').value) || 1));
        const unit = el.querySelector('[name=unit]').value.trim() || '次';
        if (!name) {
          toast('请填写习惯名称', 'error');
          return;
        }
        try {
          if (habit) await store.updateHabit(habit.id, { name, target, unit, icon: iconName, color });
          else await store.createHabit({ name, target, unit, icon: iconName, color });
          close();
          toast(habit ? '习惯已更新' : '习惯已创建');
        } catch (err) {
          toast(err.message, 'error');
        }
      };

      el.querySelector('[data-save]').addEventListener('click', save);
      el.querySelector('[name=name]').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') save();
      });
      el.querySelector('[data-close]').addEventListener('click', close);

      const del = el.querySelector('[data-delete]');
      if (del) {
        del.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '删除习惯',
            message: `删除「<b>${esc(habit.name)}</b>」及其全部打卡记录？`,
            confirmText: '删除',
            danger: true,
          });
          if (!ok) return;
          await store.deleteHabit(habit.id);
          close();
          toast('习惯已删除');
        });
      }
    },
  });
}

/* --------------------------------- 笔记 --------------------------------- */

export async function createNoteAndOpen(openNote) {
  try {
    const note = await store.createNote();
    store.emit();
    toast('已新建笔记');
    if (typeof openNote === 'function') openNote(note.id);
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* --------------------------------- 数据管理 --------------------------------- */

export function openDataModal() {
  const s = store.settings;
  const counts = {
    tasks: store.tasks.length,
    notes: store.notes.length,
    habits: store.habits.length,
    todos: store.data.todos.length,
  };

  const body = `
    <div class="data-stats">
      <div class="ds"><b>${counts.tasks}</b><span>任务</span></div>
      <div class="ds"><b>${counts.notes}</b><span>笔记</span></div>
      <div class="ds"><b>${counts.habits}</b><span>习惯</span></div>
      <div class="ds"><b>${counts.todos}</b><span>待办条目</span></div>
    </div>
    <div class="data-row">
      <div class="dr-icon">${icon('download')}</div>
      <div class="dr-body"><strong>导出数据</strong><span>下载完整 JSON 备份，可用于迁移或归档</span></div>
      <a class="btn sm" href="/api/export" download>${icon('download')}导出</a>
    </div>
    <div class="data-row">
      <div class="dr-icon">${icon('upload')}</div>
      <div class="dr-body"><strong>导入数据</strong><span>从备份文件恢复，会覆盖当前全部数据</span></div>
      <button class="btn sm" data-import>${icon('upload')}导入</button>
      <input type="file" accept="application/json,.json" data-file hidden />
    </div>
    <div class="data-row">
      <div class="dr-icon">${icon('database')}</div>
      <div class="dr-body"><strong>存储位置</strong><span>数据保存在本地 <code>data/db.json</code>，每次保存自动留一份备份</span></div>
    </div>
    <div class="data-row">
      <div class="dr-icon">${icon('reset')}</div>
      <div class="dr-body"><strong>恢复示例数据</strong><span>清空当前内容并重新写入初始示例</span></div>
      <button class="btn sm danger" data-reset>重置</button>
    </div>
    <div style="display:flex;flex-direction:column;gap:13px;margin-top:6px">
      ${field('你的称呼', `<input class="input" data-name placeholder="留空则不显示" value="${esc(s.name || '')}" maxlength="20" />`, '用于「早上好，xx」的问候')}
      <div class="two-col">
        ${field(
          '主题',
          `<select class="select" data-theme-select>
            ${['auto', 'light', 'dark']
              .map((t) => `<option value="${t}"${storedTheme() === t ? ' selected' : ''}>${themeLabel(t)}</option>`)
              .join('')}
          </select>`
        )}
        ${field(
          '专注时长',
          `<select class="select" data-focus-select>
            ${[15, 25, 45, 50, 60]
              .map((m) => `<option value="${m}"${Number(s.focusMinutes) === m ? ' selected' : ''}>${m} 分钟</option>`)
              .join('')}
          </select>`
        )}
      </div>
    </div>`;

  openModal({
    title: '数据与偏好',
    body,
    size: '',
    footer: `<span class="spacer"></span><button class="btn primary" data-close>完成</button>`,
    onMount: (el, close) => {
      el.querySelector('[data-close]').addEventListener('click', close);

      el.querySelector('[data-name]').addEventListener('change', async (e) => {
        try {
          await store.updateSettings({ name: e.target.value.trim() });
          toast('称呼已更新');
        } catch (err) {
          toast(err.message, 'error');
        }
      });

      el.querySelector('[data-theme-select]').addEventListener('change', async (e) => {
        applyTheme(e.target.value);
        try {
          await store.updateSettings({ theme: e.target.value });
        } catch (_) {
          /* 主题本地已生效 */
        }
        toast(`主题：${themeLabel(e.target.value)}`);
      });

      el.querySelector('[data-focus-select]').addEventListener('change', async (e) => {
        try {
          await store.updateSettings({ focusMinutes: Number(e.target.value) });
          toast('专注时长已更新');
        } catch (err) {
          toast(err.message, 'error');
        }
      });

      const fileInput = el.querySelector('[data-file]');
      el.querySelector('[data-import]').addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const ok = await confirmDialog({
            title: '导入并覆盖',
            message: `即将用 <b>${esc(file.name)}</b> 覆盖当前全部数据，建议先导出一份备份。确定继续吗？`,
            confirmText: '覆盖导入',
            danger: true,
          });
          if (!ok) return;
          await api.import(parsed);
          await store.replaceAll(await api.state());
          close();
          toast('数据已导入');
          location.reload();
        } catch (err) {
          toast(`导入失败：${err.message}`, 'error');
        }
      });

      el.querySelector('[data-reset]').addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '恢复示例数据',
          message: '当前所有任务、笔记、习惯和待办都会被清空，并写入初始示例。确定继续吗？',
          confirmText: '确认重置',
          danger: true,
        });
        if (!ok) return;
        await store.resetAll();
        close();
        toast('已恢复示例数据');
        location.reload();
      });
    },
  });
}

/* --------------------------------- 导出 --------------------------------- */

export function exportData() {
  const blob = new Blob([JSON.stringify(store.data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `workbench-${todayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('已导出 JSON 备份（⌘/Ctrl + Shift + S）');
}

/* --------------------------------- 新建菜单 --------------------------------- */

export function openQuickMenu(anchor) {
  const items = [
    { icon: 'tasks', label: '新建任务', hint: '⌘N', run: () => openTaskModal() },
    { icon: 'notes', label: '新建笔记', hint: '', run: () => createNoteAndOpen() },
    { icon: 'habits', label: '新建习惯', hint: '', run: () => openHabitModal() },
    { icon: 'folder', label: '新建项目', hint: '', run: () => openProjectModal() },
    { icon: 'database', label: '数据与偏好', hint: '⌘E', run: () => openDataModal() },
  ];

  const menu = document.createElement('div');
  menu.className = 'quick-menu';
  menu.innerHTML = items
    .map(
      (it, i) =>
        `<button class="quick-item" data-i="${i}">${icon(it.icon)}<span>${esc(it.label)}</span>${it.hint ? `<kbd>${it.hint}</kbd>` : ''}</button>`
    )
    .join('');
  document.body.appendChild(menu);

  const rect = anchor.getBoundingClientRect();
  const width = 208;
  let left = rect.right - width;
  if (left < 12) left = 12;
  menu.style.left = `${left}px`;
  menu.style.top = `${rect.bottom + 8}px`;

  const close = () => {
    menu.classList.add('out');
    setTimeout(() => menu.remove(), 140);
    document.removeEventListener('mousedown', onDown, true);
  };
  const onDown = (e) => {
    if (!menu.contains(e.target)) close();
  };
  setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);

  menu.querySelectorAll('[data-i]').forEach((b) =>
    b.addEventListener('click', () => {
      const item = items[Number(b.dataset.i)];
      close();
      item.run();
    })
  );
}

/* --------------------------------- 主题按钮 --------------------------------- */

export function handleThemeButton() {
  const next = cycleTheme();
  const label = themeLabel(next);
  toast(`主题：${label}`, 'info');
  store.updateSettings({ theme: next }).catch(() => {});
}

export { PRIORITIES, STATUSES, fmtCN, wordCount };