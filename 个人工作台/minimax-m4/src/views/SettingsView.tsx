import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { Download, FileDown, HardDrive, Keyboard, Trash2, Upload } from 'lucide-react';
import type { Settings } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { applyTheme } from '../lib/theme';
import { cn, readFileAsText } from '../lib/utils';
import { Segmented, useConfirm, useToast } from '../lib/ui';

function Row({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-info">
        <div className="setting-title">{title}</div>
        {description && <div className="setting-desc">{description}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cn('switch', checked && 'on')}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

function NumberInput({
  value,
  onChange,
  min,
  max,
  suffix,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  suffix: string;
  label: string;
}) {
  // 输入过程中不做范围裁剪（否则无法清空重填），失焦或回车时再提交
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);

  const commit = () => {
    const next = Number(text);
    if (!text.trim() || !Number.isFinite(next)) {
      setText(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, Math.round(next)));
    setText(String(clamped));
    if (clamped !== value) onChange(clamped);
  };

  return (
    <div className="number-field">
      <input
        type="number"
        className="input input-number"
        value={text}
        min={min}
        max={max}
        aria-label={label}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      <span className="unit">{suffix}</span>
    </div>
  );
}

export function SettingsView() {
  const { settings, updateSettings, exportBackup, importBackup, data } = useStore();
  const { setShortcutsOpen } = useApp();
  const confirm = useConfirm();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    if (key === 'theme') applyTheme(value as Settings['theme']);
    void updateSettings({ [key]: value } as Partial<Settings>);
  };

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    let payload: unknown;
    try {
      payload = JSON.parse(await readFileAsText(file));
    } catch {
      toast('文件不是有效的 JSON 备份', { type: 'error' });
      return;
    }
    const ok = await confirm({
      title: '导入备份？',
      message: '导入会替换当前所有任务、笔记、习惯和设置。建议先导出一份当前数据作为备份。',
      confirmLabel: '导入并替换',
      danger: true,
    });
    if (ok) await importBackup(payload);
  };

  const wipe = async () => {
    const ok = await confirm({
      title: '清空所有数据？',
      message: '所有任务、笔记、习惯和记录都会被删除，无法恢复。请先导出备份。',
      confirmLabel: '清空所有数据',
      danger: true,
    });
    if (ok) await importBackup({ data: {} });
  };

  const counts = {
    tasks: (data?.tasks ?? []).filter((t) => !t.deletedAt).length,
    notes: (data?.notes ?? []).filter((n) => !n.deletedAt).length,
    habits: (data?.habits ?? []).length,
  };

  return (
    <div className="view settings-view">
      <header className="view-head">
        <div className="view-head-main">
          <p className="view-subtitle">所有设置都会自动保存到本机。</p>
        </div>
      </header>

      <section className="card">
        <header className="card-head">
          <h2 className="card-title">外观</h2>
        </header>
        <Row title="主题" description="跟随系统会随系统的浅色/深色模式自动切换。">
          <Segmented<Settings['theme']>
            value={settings.theme}
            onChange={(value) => set('theme', value)}
            options={[
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
              { value: 'system', label: '跟随系统' },
            ]}
          />
        </Row>
        <Row title="每周从哪天开始" description="影响日历、复盘和「本周」筛选。">
          <Segmented<'0' | '1'>
            value={String(settings.weekStartsOn) as '0' | '1'}
            onChange={(value) => set('weekStartsOn', value === '1' ? 1 : 0)}
            options={[
              { value: '1', label: '周一' },
              { value: '0', label: '周日' },
            ]}
          />
        </Row>
        <Row title="启动时打开" description="打开工作台后默认进入的视图。">
          <select
            className="input input-select"
            value={settings.startView}
            aria-label="启动时打开"
            onChange={(event) => set('startView', event.target.value as Settings['startView'])}
          >
            <option value="today">今日</option>
            <option value="tasks">任务</option>
            <option value="calendar">日历</option>
            <option value="notes">笔记</option>
          </select>
        </Row>
        <Row title="今日视图显示已完成" description="关闭后，今日待办下方不再列出当天完成的任务。">
          <Switch
            label="今日视图显示已完成"
            checked={settings.showCompletedInToday}
            onChange={(value) => set('showCompletedInToday', value)}
          />
        </Row>
      </section>

      <section className="card">
        <header className="card-head">
          <h2 className="card-title">专注计时</h2>
        </header>
        <Row title="专注时长">
          <NumberInput label="专注时长" value={settings.pomodoroWork} min={1} max={180} suffix="分钟" onChange={(value) => set('pomodoroWork', value)} />
        </Row>
        <Row title="短休息">
          <NumberInput label="短休息时长" value={settings.pomodoroShortBreak} min={1} max={60} suffix="分钟" onChange={(value) => set('pomodoroShortBreak', value)} />
        </Row>
        <Row title="长休息">
          <NumberInput label="长休息时长" value={settings.pomodoroLongBreak} min={1} max={90} suffix="分钟" onChange={(value) => set('pomodoroLongBreak', value)} />
        </Row>
        <Row title="长休息间隔" description="每完成几个专注时段后进入长休息。">
          <NumberInput label="长休息间隔" value={settings.longBreakInterval} min={1} max={12} suffix="个" onChange={(value) => set('longBreakInterval', value)} />
        </Row>
        <Row title="专注结束后自动开始休息">
          <Switch label="专注结束后自动开始休息" checked={settings.autoStartBreak} onChange={(value) => set('autoStartBreak', value)} />
        </Row>
        <Row title="提示音" description="计时结束时播放提示音。">
          <Switch label="提示音" checked={settings.soundEnabled} onChange={(value) => set('soundEnabled', value)} />
        </Row>
      </section>

      <section className="card">
        <header className="card-head">
          <h2 className="card-title">数据与备份</h2>
          <span className="card-hint">
            当前：{counts.tasks} 个任务 · {counts.notes} 篇笔记 · {counts.habits} 个习惯
          </span>
        </header>
        <Row title="导出备份" description="把全部数据导出为 JSON 文件，便于迁移和存档。">
          <button type="button" className="btn" onClick={() => void exportBackup()}>
            <Download size={15} />
            导出 JSON
          </button>
        </Row>
        <Row title="导入备份" description="从 JSON 备份恢复，会替换当前所有数据。">
          <>
            <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={(event) => void onImport(event)} />
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
              <Upload size={15} />
              选择备份文件
            </button>
          </>
        </Row>
        <Row title="下载数据库" description="直接下载 SQLite 数据库文件，可以用其他工具打开查看。">
          <a className="btn" href="/api/backup/db" download>
            <HardDrive size={15} />
            下载 .db 文件
          </a>
        </Row>
        <Row title="数据位置" description="数据保存在项目目录的 data/workbench.db，服务只监听本机地址。">
          <code className="setting-code">
            <FileDown size={13} /> data/workbench.db
          </code>
        </Row>
        <Row title="清空所有数据" description="删除全部任务、笔记、习惯和记录，无法恢复。">
          <button type="button" className="btn btn-danger-ghost" onClick={() => void wipe()}>
            <Trash2 size={15} />
            清空数据
          </button>
        </Row>
      </section>

      <section className="card">
        <header className="card-head">
          <h2 className="card-title">关于</h2>
        </header>
        <Row title="个人工作台" description="任务、日常待办与笔记的一体化工具，本地运行，离线可用。">
          <button type="button" className="btn" onClick={() => setShortcutsOpen(true)}>
            <Keyboard size={15} />
            查看快捷键
          </button>
        </Row>
      </section>
    </div>
  );
}
