import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Flag, FolderPlus, Plus, Search, X } from 'lucide-react';
import type { Priority } from '../types';
import { PRIORITY_LABEL } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { cn } from '../lib/utils';
import { Menu, MenuDivider, MenuItem, Popover } from '../lib/ui';

export function ProjectSelect({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { data } = useStore();
  const { openProjectModal } = useApp();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const projects = data?.projects ?? [];
  const current = projects.find((p) => p.id === value);
  return (
    <>
      <button ref={anchor} type="button" className="field-btn" onClick={() => setOpen((v) => !v)}>
        {current ? (
          <>
            <i className="dot" style={{ background: current.color }} />
            {current.name}
          </>
        ) : (
          <span className="muted">无项目</span>
        )}
        <ChevronDown size={13} className="field-caret" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} autoFocus>
        <Menu>
          <MenuItem
            selected={!value}
            onSelect={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            无项目
          </MenuItem>
          {projects.map((project) => (
            <MenuItem
              key={project.id}
              selected={project.id === value}
              icon={<i className="dot" style={{ background: project.color }} />}
              hint={project.archived ? '已归档' : undefined}
              onSelect={() => {
                onChange(project.id);
                setOpen(false);
              }}
            >
              {project.name}
            </MenuItem>
          ))}
          <MenuDivider />
          <MenuItem
            icon={<FolderPlus size={14} />}
            onSelect={() => {
              setOpen(false);
              openProjectModal(null);
            }}
          >
            新建项目…
          </MenuItem>
        </Menu>
      </Popover>
    </>
  );
}

export function TagPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { data, tagById, createTag } = useStore();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const anchor = useRef<HTMLButtonElement>(null);
  const tags = data?.tags ?? [];
  const q = query.trim().toLowerCase();
  const filtered = tags.filter((t) => !q || t.name.toLowerCase().includes(q));
  const exact = tags.find((t) => t.name.toLowerCase() === q);

  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  };
  const create = async () => {
    const name = query.trim().replace(/^#/, '');
    if (!name) return;
    const tag = await createTag(name);
    if (tag) {
      onChange([...value, tag.id]);
      setQuery('');
    }
  };

  return (
    <div className="tag-picker">
      {value.map((id) => {
        const tag = tagById.get(id);
        return tag ? (
          <span key={id} className="chip tag removable" style={{ ['--tag-color' as string]: tag.color }}>
            #{tag.name}
            <button type="button" aria-label={`移除标签 ${tag.name}`} onClick={() => onChange(value.filter((x) => x !== id))}>
              <X size={11} />
            </button>
          </span>
        ) : null;
      })}
      <button ref={anchor} type="button" className="field-btn ghost" onClick={() => setOpen((v) => !v)}>
        <Plus size={12} />
        标签
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} className="tag-popover">
        <div className="popover-search">
          <Search size={13} />
          <input
            data-autofocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索或新建标签"
            aria-label="搜索标签"
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (exact) toggle(exact.id);
              else void create();
            }}
          />
        </div>
        <Menu className="menu-scroll">
          {filtered.map((tag) => (
            <MenuItem
              key={tag.id}
              selected={value.includes(tag.id)}
              icon={<i className="dot" style={{ background: tag.color }} />}
              onSelect={() => toggle(tag.id)}
            >
              #{tag.name}
            </MenuItem>
          ))}
          {!exact && query.trim() && (
            <MenuItem icon={<Plus size={14} />} onSelect={() => void create()}>
              创建「{query.trim().replace(/^#/, '')}」
            </MenuItem>
          )}
          {filtered.length === 0 && !query.trim() && <div className="menu-empty">还没有标签，输入名称即可创建</div>}
        </Menu>
      </Popover>
    </div>
  );
}

export function PriorityPicker({ value, onChange }: { value: Priority; onChange: (value: Priority) => void }) {
  const options: Priority[] = [0, 1, 2, 3];
  return (
    <div className="priority-picker" role="radiogroup" aria-label="优先级">
      {options.map((priority) => (
        <button
          key={priority}
          type="button"
          role="radio"
          aria-checked={value === priority}
          className={cn('prio-btn', `prio-${priority}`, value === priority && 'active')}
          onClick={() => onChange(priority)}
        >
          {priority > 0 && <Flag size={12} />}
          {PRIORITY_LABEL[priority]}
        </button>
      ))}
    </div>
  );
}

export interface DateQuick {
  label: string;
  date: string;
}

export function DateField({
  value,
  onChange,
  quick = [],
  ariaLabel,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  quick?: DateQuick[];
  ariaLabel: string;
}) {
  return (
    <div className="date-field">
      <input
        type="date"
        className="input input-date"
        value={value ?? ''}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value || null)}
      />
      {quick.map((item) => (
        <button
          key={item.label}
          type="button"
          className={cn('chip-btn', value === item.date && 'active')}
          onClick={() => onChange(value === item.date ? null : item.date)}
        >
          {item.label}
        </button>
      ))}
      {value && (
        <button type="button" className="icon-btn icon-btn-sm" aria-label="清除日期" onClick={() => onChange(null)}>
          <X size={12} />
        </button>
      )}
    </div>
  );
}

export function useDateQuick(): { today: DateQuick; tomorrow: DateQuick; nextWeek: DateQuick } {
  const { today } = useStore();
  return useMemo(() => {
    const d = new Date(`${today}T00:00:00`);
    const day = d.getDay();
    const toNextMonday = ((8 - day) % 7) || 7;
    const fmt = (offset: number) => {
      const x = new Date(d);
      x.setDate(x.getDate() + offset);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    };
    return {
      today: { label: '今天', date: today },
      tomorrow: { label: '明天', date: fmt(1) },
      nextWeek: { label: '下周', date: fmt(toNextMonday) },
    };
  }, [today]);
}
