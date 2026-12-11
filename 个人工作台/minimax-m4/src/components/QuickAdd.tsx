import { useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode, Ref } from 'react';
import { AlertCircle, AtSign, Calendar, Clock, Flag, Hash, Hourglass, Plus, Repeat } from 'lucide-react';
import type { Task } from '../types';
import type { TaskInput } from '../lib/api';
import { useStore } from '../lib/store';
import { parseTaskInput, QUICK_ADD_HINTS } from '../lib/nlp';
import type { TokenKind } from '../lib/nlp';
import { cn } from '../lib/utils';

const TOKEN_ICON: Record<TokenKind, ReactNode> = {
  date: <Calendar size={12} />,
  time: <Clock size={12} />,
  duration: <Hourglass size={12} />,
  priority: <Flag size={12} />,
  tag: <Hash size={12} />,
  project: <AtSign size={12} />,
  repeat: <Repeat size={12} />,
};

export interface QuickAddHandle {
  focus: () => void;
  insert: (text: string) => void;
}

export interface QuickAddProps {
  defaults?: Partial<TaskInput>;
  placeholder?: string;
  onCreated?: (task: Task) => void;
  autoFocus?: boolean;
  className?: string;
  ref?: Ref<QuickAddHandle>;
  showHints?: boolean;
  /** 紧凑模式：隐藏「添加」按钮 */
  compact?: boolean;
}

export function QuickAdd({
  defaults,
  placeholder = '添加任务，回车保存',
  onCreated,
  autoFocus,
  className,
  ref,
  showHints = true,
  compact = false,
}: QuickAddProps) {
  const { createTask, createTag, data, today } = useStore();
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const internalRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => internalRef.current?.focus(),
      insert: (text: string) => {
        setValue((current) => (current ? `${current} ${text}` : text));
        internalRef.current?.focus();
      },
    }),
    [],
  );

  const parsed = useMemo(() => parseTaskInput(value, today), [value, today]);
  const projects = data?.projects ?? [];
  const tags = data?.tags ?? [];
  const project = parsed.projectName
    ? projects.find((p) => p.name.toLowerCase() === parsed.projectName?.toLowerCase())
    : undefined;
  const projectMissing = !!parsed.projectName && !project;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || !parsed.title) return;
    setBusy(true);
    try {
      const tagIds: string[] = [...(defaults?.tagIds ?? [])];
      for (const name of parsed.tagNames) {
        const existing = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          if (!tagIds.includes(existing.id)) tagIds.push(existing.id);
        } else {
          const created = await createTag(name);
          if (created) tagIds.push(created.id);
        }
      }
      const input: TaskInput = {
        ...defaults,
        title: parsed.title,
        dueDate: parsed.date ?? defaults?.dueDate ?? null,
        scheduledDate: parsed.date ?? defaults?.scheduledDate ?? null,
        startTime: parsed.startTime ?? defaults?.startTime ?? null,
        estimateMinutes: parsed.estimateMinutes ?? defaults?.estimateMinutes ?? null,
        priority: parsed.priority ?? defaults?.priority ?? 0,
        recurrence: parsed.recurrence ?? defaults?.recurrence ?? null,
        projectId: parsed.projectName ? (project?.id ?? null) : (defaults?.projectId ?? null),
        tagIds,
      };
      const created = await createTask(input);
      if (created) {
        setValue('');
        onCreated?.(created);
      }
    } finally {
      setBusy(false);
      internalRef.current?.focus();
    }
  };

  const showTokens = parsed.tokens.length > 0 || projectMissing;

  return (
    <form className={cn('quick-add', focused && 'focused', compact && 'compact', className)} onSubmit={submit}>
      <div className="quick-add-row">
        <Plus size={16} className="quick-add-icon" />
        <input
          ref={internalRef}
          className="quick-add-input"
          value={value}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-label="添加任务"
          onChange={(event) => setValue(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.currentTarget.blur();
          }}
        />
        {!compact && (
          <button type="submit" className="btn btn-primary btn-sm" disabled={!parsed.title || busy}>
            添加
          </button>
        )}
      </div>
      {showTokens && (
        <div className="quick-add-tokens">
          {parsed.tokens.map((token, index) => (
            <span
              key={`${token.kind}-${index}`}
              className={cn('token', `token-${token.kind}`, token.kind === 'priority' && `token-prio-${token.value}`)}
            >
              {TOKEN_ICON[token.kind]}
              {token.label}
            </span>
          ))}
          {projectMissing && (
            <span className="token token-missing">
              <AlertCircle size={12} />
              未找到项目「{parsed.projectName}」
            </span>
          )}
        </div>
      )}
      {showHints && focused && !value && (
        <div className="quick-add-hints">
          <span className="hint-label">可以直接写</span>
          {QUICK_ADD_HINTS.map((hint) => (
            <button
              key={hint}
              type="button"
              className="chip-btn"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setValue((current) => (current ? `${current} ${hint}` : hint));
                internalRef.current?.focus();
              }}
            >
              {hint}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
