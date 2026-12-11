// Settings: appearance, backup export and restore, keyboard shortcuts.

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { getState, restoreBackup } from '../core/store.js';
import { confirmDialog, openModal, reportError, toast } from '../core/feedback.js';
import { applyTheme, getPrefs, setPref } from '../core/prefs.js';
import { remountView } from '../core/router.js';
import { segmented } from './ui.js';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
const MOD = isMac ? '⌘' : 'Ctrl';

const SHORTCUTS = [
  ['搜索任务、待办、笔记', `${MOD} K`],
  ['新建（当前页面）', 'N'],
  ['打开搜索（备用）', '/'],
  ['关闭面板或对话框', 'Esc'],
  ['笔记：加粗 / 斜体', `${MOD} B / ${MOD} I`],
  ['笔记：列表回车自动续写', 'Enter'],
];

function isBackup(payload) {
  return Boolean(payload) && payload.format === 1 && ['tasks', 'todos', 'notes'].every((key) => Array.isArray(payload[key]));
}

export function openSettings() {
  const themeHolder = h('div', { class: 'settings-theme' });
  const renderTheme = () => {
    themeHolder.replaceChildren(
      segmented({
        label: '外观',
        value: getPrefs().theme,
        options: [
          { value: 'system', label: '跟随系统', icon: 'monitor' },
          { value: 'light', label: '浅色', icon: 'sun' },
          { value: 'dark', label: '深色', icon: 'moon' },
        ],
        onChange: (value) => {
          setPref('theme', value);
          applyTheme();
          renderTheme();
        },
      }),
    );
  };
  renderTheme();

  const fileInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    class: 'visually-hidden',
    'aria-label': '选择要恢复的备份文件',
    onchange: (event) => handleRestore(event),
  });

  async function handleRestore(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch {
      toast('这个文件不是有效的 JSON。', { tone: 'error' });
      return;
    }
    if (!isBackup(payload)) {
      toast('这个文件不是工作台导出的备份。', { tone: 'error' });
      return;
    }

    const confirmed = await confirmDialog({
      title: '从备份恢复？',
      message:
        `会用备份替换当前全部数据：${payload.tasks.length} 个任务、${payload.todos.length} 条待办、` +
        `${payload.notes.length} 篇笔记。恢复前会先自动保存一份当前数据。`,
      confirmLabel: '恢复',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await restoreBackup(payload);
      remountView();
      toast('备份已恢复');
      modal.close();
    } catch (err) {
      reportError(err, '恢复失败，现有数据没有被修改。');
    }
  }

  const meta = getState().meta;
  const modal = openModal({
    title: '设置与数据',
    body: h(
      'div',
      { class: 'settings' },
      h('section', { class: 'settings-section' }, h('h3', null, '外观'), themeHolder),
      h(
        'section',
        { class: 'settings-section' },
        h('h3', null, '数据'),
        h(
          'p',
          { class: 'settings-text' },
          '所有内容都保存在这台电脑上：',
          h('code', null, meta?.dataFile ?? 'data/workbench.db'),
          '。每天自动备份一次，保留最近 30 份，位于 data/backups 目录。',
        ),
        h(
          'div',
          { class: 'settings-actions' },
          h(
            'a',
            { class: 'btn btn-secondary', href: '/api/export', download: '' },
            icon('download', 'icon icon-sm'),
            '导出备份（JSON）',
          ),
          h(
            'label',
            { class: 'btn btn-secondary file-btn' },
            icon('upload', 'icon icon-sm'),
            '从备份恢复…',
            fileInput,
          ),
        ),
      ),
      h(
        'section',
        { class: 'settings-section' },
        h('h3', null, '快捷键'),
        h(
          'dl',
          { class: 'shortcut-list' },
          SHORTCUTS.map(([label, keys]) =>
            h('div', { class: 'shortcut-row' }, h('dt', null, label), h('dd', null, h('kbd', null, keys))),
          ),
        ),
      ),
    ),
    footer: [
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onclick: () => modal.close(),
        },
        '完成',
      ),
    ],
  });

  return modal;
}
