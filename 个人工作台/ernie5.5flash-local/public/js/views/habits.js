/* 习惯视图：统计概览 + 打卡卡片 + 28 天热力图 */

import { store, habitDoneOn, habitStreak, habitRate, habitLastLog } from '../store.js';
import { esc, icon, todayKey, addDays, fmtShort, parseKey, weekday } from '../util.js';
import { toast, emptyState } from '../ui.js';
import { openHabitModal } from '../actions.js';

const ui = { showArchived: false };

function lastNDays(n) {
  const out = [];
  const today = todayKey();
  for (let i = n - 1; i >= 0; i--) out.push(addDays(today, -i));
  return out;
}

function heatCells(habit, days) {
  const today = todayKey();
  return days
    .map((key) => {
      const count = Number(habit.log?.[key]) || 0;
      let level = 0;
      if (count > 0) {
        const ratio = count / habit.target;
        level = ratio >= 1 ? 4 : ratio >= 0.66 ? 3 : ratio >= 0.33 ? 2 : 1;
      }
      const isToday = key === today;
      const future = key > today;
      const d = parseKey(key);
      const title = `${key} ${weekday(key)} · ${count}/${habit.target}${habit.unit}`;
      return `<span class="cell l${level}${isToday ? ' today' : ''}${future ? ' future' : ''}" title="${esc(title)}" style="--hc:${esc(habit.color)}"></span>`;
    })
    .join('');
}

function habitCard(habit) {
  const today = todayKey();
  const done = habitDoneOn(habit, today);
  const count = Number(habit.log?.[today]) || 0;
  const streak = habitStreak(habit);
  const rate = habitRate(habit, 28);
  const days = lastNDays(28);

  return `
    <div class="card habit-card" data-id="${esc(habit.id)}" style="--hc:${esc(habit.color)}">
      <div class="hc-top">
        <div class="hc-icon" style="background:${esc(habit.color)}">${icon(habit.icon || 'target')}</div>
        <div style="min-width:0">
          <div class="hc-name">${esc(habit.name)}</div>
          <div class="hc-sub">今日 ${count}/${habit.target} ${esc(habit.unit)} · 近 28 天 ${rate}%</div>
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-edit="${esc(habit.id)}" title="编辑" aria-label="编辑">${icon('edit')}</button>
          <button class="icon-btn" data-del="${esc(habit.id)}" title="删除" aria-label="删除">${icon('trash')}</button>
        </div>
      </div>

      <div style="overflow-x:auto">
        <div class="heat">${heatCells(habit, days)}</div>
      </div>

      <div class="hc-bottom">
        <span class="streak"><b>${streak}</b>天连续</span>
        <button class="btn sm ${done ? '' : 'primary'}" data-toggle="${esc(habit.id)}">
          ${icon(done ? 'reset' : 'check')}${done ? '取消打卡' : '打卡'}
        </button>
      </div>
    </div>`;
}

function summary() {
  const habits = store.habits;
  const today = todayKey();
  if (!habits.length) return '';

  const doneToday = habits.filter((h) => habitDoneOn(h, today)).length;
  const bestStreak = Math.max(...habits.map((h) => habitStreak(h)), 0);
  const week = lastNDays(7);
  const weekTotal = habits.length * 7;
  const weekDone = habits.reduce(
    (sum, h) => sum + week.filter((d) => habitDoneOn(h, d)).length,
    0
  );
  const weekRate = weekTotal ? Math.round((weekDone / weekTotal) * 100) : 0;

  return `
    <div class="habit-summary">
      <div class="card stat"><div class="k">今日已打卡</div><div class="v">${doneToday}<small>/ ${habits.length}</small></div></div>
      <div class="card stat"><div class="k">最长连续</div><div class="v">${bestStreak}<small>天</small></div></div>
      <div class="card stat"><div class="k">本周完成率</div><div class="v">${weekRate}<small>%</small></div></div>
    </div>`;
}

export function render() {
  const habits = [...store.habits].sort((a, b) => {
    const la = habitLastLog(a);
    const lb = habitLastLog(b);
    if (la !== lb) return lb.localeCompare(la);
    return a.name.localeCompare(b.name, 'zh');
  });
  return `
    ${summary()}
    <div class="section-head">
      <h2>我的习惯</h2>
      <span class="count">${habits.length} 项</span>
      <span class="spacer"></span>
      <button class="btn primary" data-new>${icon('plus')}新建习惯</button>
    </div>
    ${
      habits.length
        ? `<div class="habit-grid">${habits.map(habitCard).join('')}</div>`
        : emptyState('habits', '还没有习惯', '打卡记录会变成一张热力图，坚持越久越好看。')
    }
    <p style="margin-top:18px;font-size:12px;color:var(--faint);display:flex;gap:6px;align-items:center">
      ${icon('sparkles')} 小提示：习惯的目标越小越容易坚持，先从一个「不可能失败」的版本开始。
    </p>`;
}

export function mount(root) {
  root.innerHTML = render();

  root.querySelector('[data-new]')?.addEventListener('click', () => openHabitModal());

  root.querySelectorAll('[data-toggle]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await store.toggleHabit(b.dataset.toggle, todayKey());
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );

  root.querySelectorAll('[data-edit]').forEach((b) =>
    b.addEventListener('click', () => openHabitModal(b.dataset.edit))
  );

  root.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await store.deleteHabit(b.dataset.del);
        toast('习惯已删除');
      } catch (err) {
        toast(err.message, 'error');
      }
    })
  );
}

export { ui as habitUI };