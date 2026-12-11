import { useEffect, useMemo, useRef, useState } from 'react';
import { Ellipsis, Flame, Pencil, Plus, Trash } from 'lucide-react';
import type { Habit } from '../types';
import { HABIT_ICONS, PROJECT_COLORS } from '../types';
import { useStore } from '../lib/store';
import { cn } from '../lib/utils';
import { addDays } from '../lib/date';
import { Menu, MenuItem, Modal, Popover, useConfirm } from '../lib/ui';

function useHabitLogs(): Set<string> {
  const { data } = useStore();
  return useMemo(() => new Set((data?.habitLogs ?? []).map((l) => `${l.habitId}|${l.date}`)), [data?.habitLogs]);
}

function streakOf(logs: Set<string>, habitId: string, today: string): number {
  let date = logs.has(`${habitId}|${today}`) ? today : addDays(today, -1);
  let count = 0;
  while (count < 365 && logs.has(`${habitId}|${date}`)) {
    count += 1;
    date = addDays(date, -1);
  }
  return count;
}

function HabitRow({ habit, date }: { habit: Habit; date: string }) {
  const { toggleHabit, today, deleteHabit } = useStore();
  const confirm = useConfirm();
  const logs = useHabitLogs();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const done = logs.has(`${habit.id}|${date}`);
  const streak = streakOf(logs, habit.id, today);
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(date, i - 6)), [date]);

  const remove = async () => {
    setOpen(false);
    const ok = await confirm({
      title: `删除习惯「${habit.name}」？`,
      message: '所有打卡记录也会一并删除，无法恢复。',
      confirmLabel: '删除',
      danger: true,
    });
    if (ok) await deleteHabit(habit.id);
  };

  return (
    <div className={cn('habit-row', done && 'done')}>
      <button
        type="button"
        className={cn('habit-check', done && 'done')}
        style={{ ['--habit-color' as string]: habit.color }}
        aria-pressed={done}
        aria-label={`${done ? '取消打卡' : '打卡'}：${habit.name}`}
        onClick={() => void toggleHabit(habit.id, date)}
      >
        <span className="habit-icon">{habit.icon}</span>
      </button>
      <div className="habit-main" onClick={() => void toggleHabit(habit.id, date)}>
        <span className="habit-name">{habit.name}</span>
        <span className="habit-week" aria-hidden="true">
          {week.map((day) => (
            <i key={day} className={cn('habit-dot', logs.has(`${habit.id}|${day}`) && 'filled')} style={{ ['--habit-color' as string]: habit.color }} />
          ))}
        </span>
      </div>
      <span className={cn('habit-streak', streak > 0 && 'active')} title={`连续 ${streak} 天`}>
        <Flame size={13} />
        {streak}
      </span>
      <button ref={anchor} type="button" className="icon-btn icon-btn-sm row-menu" aria-label="习惯操作" onClick={() => setOpen((v) => !v)}>
        <Ellipsis size={14} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} align="end" autoFocus>
        <Menu>
          <MenuItem
            icon={<Pencil size={14} />}
            onSelect={() => {
              setOpen(false);
              setEditing(true);
            }}
          >
            编辑
          </MenuItem>
          <MenuItem icon={<Trash size={14} />} danger onSelect={() => void remove()}>
            删除
          </MenuItem>
        </Menu>
      </Popover>
      <HabitModal habit={habit} open={editing} onClose={() => setEditing(false)} />
    </div>
  );
}

function HabitModal({ habit, open, onClose }: { habit: Habit | null; open: boolean; onClose: () => void }) {
  const { createHabit, updateHabit, deleteHabit } = useStore();
  const confirm = useConfirm();
  const [name, setName] = useState(habit?.name ?? '');
  const [icon, setIcon] = useState(habit?.icon ?? HABIT_ICONS[0]);
  const [color, setColor] = useState(habit?.color ?? PROJECT_COLORS[0]);

  useEffect(() => {
    if (!open) return;
    setName(habit?.name ?? '');
    setIcon(habit?.icon ?? HABIT_ICONS[0]);
    setColor(habit?.color ?? PROJECT_COLORS[0]);
  }, [open, habit]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (habit) await updateHabit(habit.id, { name: trimmed, icon, color });
    else await createHabit({ name: trimmed, icon, color });
    onClose();
  };

  const remove = async () => {
    if (!habit) return;
    const ok = await confirm({
      title: `删除习惯「${habit.name}」？`,
      message: '所有打卡记录也会一并删除，无法恢复。',
      confirmLabel: '删除',
      danger: true,
    });
    if (ok) {
      await deleteHabit(habit.id);
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={habit ? '编辑习惯' : '新建习惯'}
      size="sm"
      footer={
        <>
          {habit && (
            <button type="button" className="btn btn-danger-ghost" onClick={() => void remove()}>
              删除
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" disabled={!name.trim()} onClick={() => void submit()}>
            保存
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">名称</span>
        <input
          className="input"
          data-autofocus
          value={name}
          placeholder="例如：冥想 10 分钟"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
          }}
        />
      </label>
      <div className="field">
        <span className="field-label">图标</span>
        <div className="icon-grid">
          {HABIT_ICONS.map((item) => (
            <button
              key={item}
              type="button"
              className={cn('icon-choice', item === icon && 'active')}
              onClick={() => setIcon(item)}
              aria-label={`图标 ${item}`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">颜色</span>
        <div className="swatches">
          {PROJECT_COLORS.map((item) => (
            <button
              key={item}
              type="button"
              className={cn('swatch', item === color && 'active')}
              style={{ background: item }}
              onClick={() => setColor(item)}
              aria-label={`颜色 ${item}`}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}

export function HabitList({ date }: { date: string }) {
  const { data } = useStore();
  const [adding, setAdding] = useState(false);
  const habits = (data?.habits ?? []).filter((h) => !h.archived);
  const doneCount = useHabitLogs();
  const completed = habits.filter((h) => doneCount.has(`${h.id}|${date}`)).length;

  return (
    <div className="habit-list">
      {habits.length === 0 && <div className="habit-empty">还没有习惯，添加一个每天想坚持的小事</div>}
      {habits.map((habit) => (
        <HabitRow key={habit.id} habit={habit} date={date} />
      ))}
      <div className="habit-foot">
        <span className="habit-progress">
          {habits.length > 0 ? `今日 ${completed}/${habits.length}` : ''}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
          <Plus size={14} />
          添加习惯
        </button>
      </div>
      <HabitModal habit={null} open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
