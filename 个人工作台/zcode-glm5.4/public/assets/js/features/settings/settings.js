// 设置页（路由 #/settings）。每个分组是一张卡片，改动即时保存，卡片右上角短暂提示「已保存」。
import { api } from '../../core/api.js';
import { h } from '../../core/dom.js';
import { confirmDialog } from '../../core/dialog.js';
import { hotkeyLabel, listHotkeys } from '../../core/hotkeys.js';
import { icon } from '../../core/icons.js';
import { getState, loadSeed, refresh, saveSettings, subscribe } from '../../core/store.js';
import { errorText, toast } from '../../core/toast.js';
import { button, kbd, page, segmented, switchEl } from '../../core/ui.js';

const THEMES = [
  { value: 'system', label: '跟随系统', iconName: 'monitor' },
  { value: 'light', label: '浅色', iconName: 'sun' },
  { value: 'dark', label: '深色', iconName: 'moon' },
];
const ACCENTS = [
  { value: 'indigo', label: '靛蓝' },
  { value: 'green', label: '松绿' },
  { value: 'orange', label: '暖橙' },
  { value: 'purple', label: '紫罗兰' },
  { value: 'rose', label: '玫红' },
  { value: 'graphite', label: '石墨' },
];
const CARRY_OPTIONS = [
  { value: 'ask', label: '每次询问' },
  { value: 'auto', label: '自动顺延到今天' },
  { value: 'never', label: '不提示' },
];
const WEEK_OPTIONS = [
  { value: 1, label: '周一' },
  { value: 0, label: '周日' },
];
const FOCUS_FIELDS = [
  { key: 'work', label: '专注时长', unit: '分钟', min: 1, max: 120 },
  { key: 'shortBreak', label: '短休息', unit: '分钟', min: 1, max: 60 },
  { key: 'longBreak', label: '长休息', unit: '分钟', min: 1, max: 60 },
  { key: 'longBreakEvery', label: '长休息间隔', unit: '轮', min: 1, max: 8 },
];
const FOCUS_SWITCHES = [
  { key: 'autoStartFocus', label: '休息结束后自动开始下一轮专注' },
  { key: 'autoStartBreaks', label: '专注结束后自动开始休息' },
  { key: 'sound', label: '结束时播放提示音' },
];
// 载入示例数据的前提：这几类里都没有内容
const SEED_COLLECTIONS = ['tasks', 'notes', 'todos', 'projects'];
// 「已保存」停留多久再淡出
const SAVED_TIP_MS = 1500;

/** 一张设置卡片：标题 + 右上角的「已保存」。保存成功后调 saved()，提示停留片刻后淡出 */
function settingsCard(title) {
  const tip = h('span', { class: 'settings-saved', 'aria-live': 'polite' }, icon('check', { size: 14 }), '已保存');
  const body = h('div', { class: 'settings-card-body' });
  const el = h('section', { class: 'card card-pad settings-card' }, h('div', { class: 'settings-card-head' }, h('h2', { class: 'settings-card-title' }, title)), tip, body);
  let timer = null;
  return {
    el,
    body,
    saved() {
      // 期间再次保存就重新计时
      clearTimeout(timer);
      tip.classList.add('is-on');
      timer = setTimeout(() => tip.classList.remove('is-on'), SAVED_TIP_MS);
    },
    destroy() {
      clearTimeout(timer);
    },
  };
}

/** 一行设置：左边是说明，右边是控件 */
function settingsRow(label, control) {
  return h('div', { class: 'settings-row' }, h('div', { class: 'settings-row-label' }, label), h('div', { class: 'settings-row-control' }, control));
}

export function mount(root) {
  const offs = [];
  const cards = [];
  const card = (title) => {
    const made = settingsCard(title);
    cards.push(made);
    return made;
  };

  /** 保存一项设置：成功后在所在卡片上提示「已保存」，失败由 store 统一提示并回滚 */
  function save(target, patch) {
    saveSettings(patch).then(() => target.saved()).catch(() => {});
  }

  /* ---------- 外观 ---------- */
  const appearance = card('外观');
  const themeOptions = THEMES.map((option) =>
    h(
      'button',
      {
        type: 'button',
        class: 'settings-theme',
        role: 'radio',
        dataset: { value: option.value },
        'aria-checked': 'false',
        onClick: () => save(appearance, { theme: option.value }),
      },
      icon(option.iconName, { size: 18 }),
      h('span', {}, option.label),
    ),
  );
  const accentOptions = ACCENTS.map((option) =>
    h('button', {
      type: 'button',
      class: 'settings-accent',
      role: 'radio',
      dataset: { value: option.value },
      title: option.label,
      'aria-label': option.label,
      'aria-checked': 'false',
      onClick: () => save(appearance, { accent: option.value }),
    }),
  );
  appearance.body.append(
    h('div', { class: 'settings-section' }, h('div', { class: 'settings-section-label' }, '主题'), h('div', { class: 'settings-themes', role: 'radiogroup', 'aria-label': '主题' }, ...themeOptions)),
    h('div', { class: 'settings-section' }, h('div', { class: 'settings-section-label' }, '强调色'), h('div', { class: 'settings-accents', role: 'radiogroup', 'aria-label': '强调色' }, ...accentOptions)),
  );

  /* ---------- 日常待办 ---------- */
  const daily = card('日常待办');
  const carrySelect = h(
    'select',
    { class: 'input select settings-select', 'aria-label': '往日未完成的待办', onChange: () => save(daily, { todo: { carryOver: carrySelect.value } }) },
    ...CARRY_OPTIONS.map((option) => h('option', { value: option.value }, option.label)),
  );
  const weekSwitch = segmented({
    ariaLabel: '一周从哪天开始',
    options: WEEK_OPTIONS,
    value: getState().settings.weekStart,
    onChange: (value) => save(daily, { weekStart: value }),
  });
  daily.body.append(settingsRow('往日未完成的待办', carrySelect), settingsRow('一周从哪天开始', weekSwitch.el));

  /* ---------- 专注计时 ---------- */
  const focusCard = card('专注计时');
  const focusError = h('div', { class: 'settings-error', role: 'alert' });
  const focusInputs = FOCUS_FIELDS.map((field) => {
    const input = h('input', { class: 'input settings-number', type: 'number', min: field.min, max: field.max, step: 1 });
    // 回车等同离开输入框：先校验，再保存
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        input.blur();
      }
    });
    input.addEventListener('blur', () => commitNumber(field, input));
    input.addEventListener('input', clearError);
    return { field, input };
  });

  function clearError() {
    focusError.classList.remove('is-on');
    for (const { input } of focusInputs) input.classList.remove('is-invalid');
  }

  function showError(field, input) {
    focusError.textContent = `${field.label}请填 ${field.min}–${field.max} 之间的整数`;
    focusError.classList.add('is-on');
    for (const { input: node } of focusInputs) node.classList.toggle('is-invalid', node === input);
    // 还原成已经保存的值
    input.value = String(getState().settings.focus[field.key]);
  }

  /** 离开输入框时：不是整数就提示并还原，超出范围的夹到边界，有变化才保存 */
  function commitNumber(field, input) {
    const raw = input.value.trim();
    const value = Number(raw);
    if (raw === '' || !Number.isInteger(value)) return showError(field, input);
    clearError();
    const next = Math.min(Math.max(value, field.min), field.max);
    input.value = String(next);
    if (next !== getState().settings.focus[field.key]) save(focusCard, { focus: { [field.key]: next } });
  }

  const focusSwitches = FOCUS_SWITCHES.map((option) => ({
    option,
    control: switchEl({ label: option.label, onChange: (next) => save(focusCard, { focus: { [option.key]: next } }) }),
  }));
  focusCard.body.append(
    h(
      'div',
      { class: 'settings-fields' },
      ...focusInputs.map(({ field, input }) =>
        h('label', { class: 'settings-field' }, h('span', { class: 'settings-field-label' }, field.label), input, h('span', { class: 'settings-field-unit' }, field.unit)),
      ),
    ),
    focusError,
    h('div', { class: 'settings-switches' }, ...focusSwitches.map(({ option, control }) => settingsRow(option.label, control.el))),
  );

  /* ---------- 快捷键 ---------- */
  const keys = card('快捷键');
  const hotkeyRows = listHotkeys();
  keys.body.append(
    hotkeyRows.length
      ? h(
          'table',
          { class: 'settings-table' },
          h('tbody', {}, ...hotkeyRows.map((binding) => h('tr', {}, h('td', {}, binding.description), h('td', {}, kbd(hotkeyLabel(binding)))))),
        )
      : h('div', { class: 'settings-note' }, '还没有登记快捷键'),
    h('div', { class: 'settings-note' }, '焦点在输入框里时，单字母快捷键不生效'),
  );

  /* ---------- 数据 ---------- */
  const data = card('数据');
  const stats = h('div', { class: 'settings-stats' });
  const fileInput = h('input', { class: 'hidden', type: 'file', accept: 'application/json,.json', 'aria-hidden': 'true', tabindex: -1 });
  const seedButton = button('载入示例数据', { icon: 'sparkles', onClick: loadSample });
  const importButton = button('导入数据', { icon: 'upload', onClick: () => fileInput.click() });
  data.body.append(
    h('div', { class: 'settings-data-text' }, '所有数据都保存在本机的 data 目录里，每天自动留一份备份，最多保留 30 份。'),
    stats,
    h(
      'div',
      { class: 'settings-actions' },
      button('导出全部数据', { icon: 'download', onClick: () => { window.location = api.exportUrl; } }),
      importButton,
      fileInput,
      seedButton,
    ),
  );

  const isEmpty = () => SEED_COLLECTIONS.every((col) => getState()[col].length === 0);

  function renderStats() {
    const state = getState();
    stats.textContent = `任务 ${state.tasks.length} · 待办 ${state.todos.length} · 笔记 ${state.notes.length} · 项目 ${state.projects.length}`;
    seedButton.disabled = !isEmpty();
  }

  async function loadSample() {
    seedButton.disabled = true;
    try {
      await loadSeed();
      toast.success('示例数据已载入');
    } catch {
      /* store 已经提示过 */
    }
    renderStats();
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    // 清掉已选的文件：下次选同一个文件也会触发 change
    fileInput.value = '';
    if (!file) return;
    let content;
    try {
      content = JSON.parse(await file.text());
    } catch {
      toast.error('这个文件读不出来，或者不是有效的 JSON');
      return;
    }
    const ok = await confirmDialog({
      title: '导入数据？',
      message: '导入会覆盖当前全部数据。导入前会自动备份现有数据。',
      confirmText: '导入',
      danger: true,
    });
    if (!ok) return;
    importButton.disabled = true;
    try {
      await api.importData(content);
      await refresh();
      toast.success('导入完成');
    } catch (error) {
      toast.error(errorText(error));
      // 服务端有可能已经换了一部分数据，重新同步一次，以它为准
      refresh().catch(() => {});
    } finally {
      importButton.disabled = false;
    }
  });

  /* ---------- 同步：把当前设置画到各个控件上（正在编辑的输入框不动） ---------- */
  let weekShown = null; // 分段控件重画会丢焦点，值没变就不动它
  function paint() {
    const { theme, accent, weekStart, todo, focus } = getState().settings;
    for (const option of themeOptions) {
      const on = option.dataset.value === theme;
      option.classList.toggle('on', on);
      option.setAttribute('aria-checked', String(on));
    }
    for (const option of accentOptions) {
      const on = option.dataset.value === accent;
      option.classList.toggle('on', on);
      option.setAttribute('aria-checked', String(on));
    }
    if (carrySelect.value !== todo.carryOver) carrySelect.value = todo.carryOver;
    if (weekStart !== weekShown) {
      weekSwitch.set(weekStart);
      weekShown = weekStart;
    }
    for (const { field, input } of focusInputs) {
      if (document.activeElement !== input && input.value !== String(focus[field.key])) input.value = String(focus[field.key]);
    }
    for (const { option, control } of focusSwitches) control.set(Boolean(focus[option.key]));
  }

  root.append(page({ title: '设置', narrow: true }, appearance.el, daily.el, focusCard.el, keys.el, data.el));
  offs.push(
    subscribe(() => getState().settings, paint),
    subscribe([() => getState().tasks, () => getState().todos, () => getState().notes, () => getState().projects], renderStats),
  );
  paint();
  renderStats();

  return {
    update() {
      paint();
      renderStats();
    },
    unmount() {
      for (const off of offs) off();
      for (const made of cards) made.destroy();
    },
  };
}
