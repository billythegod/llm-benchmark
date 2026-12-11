import { useMemo } from 'react';
import type { MouseEvent } from 'react';
import { renderMarkdown } from '../lib/markdown';
import { cn } from '../lib/utils';

export function MarkdownView({
  content,
  onToggleTask,
  className,
}: {
  content: string;
  onToggleTask?: (index: number) => void;
  className?: string;
}) {
  const html = useMemo(() => renderMarkdown(content), [content]);
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!onToggleTask) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') return;
    const index = Number(target.dataset.taskIndex);
    if (Number.isInteger(index)) onToggleTask(index);
  };
  return (
    <div
      className={cn('markdown', onToggleTask && 'interactive', className)}
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
