import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import {
  ArrowLeft,
  Bold,
  Code,
  Columns2,
  Copy,
  Ellipsis,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  ListTodo,
  Minus,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  Quote,
  Search,
  SquareCode,
  Strikethrough,
  Table,
  Trash,
  X,
} from 'lucide-react';
import type { Note } from '../types';
import { useStore } from '../lib/store';
import { useApp } from '../lib/app';
import { useRouter } from '../lib/router';
import { useLocalStorageState, useMediaQuery } from '../lib/hooks';
import { toggleTaskAt } from '../lib/markdown';
import { cn, countWords, noteDisplayTitle, noteSnippet } from '../lib/utils';
import { formatRelativeTime } from '../lib/date';
import { EmptyState, Menu, MenuDivider, MenuItem, Popover, Segmented, useToast } from '../lib/ui';
import { MarkdownView } from '../components/MarkdownView';
import { ProjectSelect, TagPicker } from '../components/Pickers';

type Mode = 'edit' | 'split' | 'preview';
type Action =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'ul'
  | 'ol'
  | 'task'
  | 'quote'
  | 'link'
  | 'codeblock'
  | 'table'
  | 'hr';

interface FormatResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

const WRAPPERS: Partial<Record<Action, [string, string, string]>> = {
  bold: ['**', '**', '加粗文字'],
  italic: ['*', '*', '斜体文字'],
  strike: ['~~', '~~', '删除线文字'],
  code: ['`', '`', '代码'],
};

const LINE_PREFIXES: Partial<Record<Action, string>> = {
  h1: '# ',
  h2: '## ',
  h3: '### ',
  ul: '- ',
  task: '- [ ] ',
  quote: '> ',
};

function wrapSelection(value: string, start: number, end: number, [pre, suf, placeholder]: [string, string, string]): FormatResult {
  const selected = value.slice(start, end);
  if (selected.startsWith(pre) && selected.endsWith(suf) && selected.length >= pre.length + suf.length) {
    const inner = selected.slice(pre.length, selected.length - suf.length);
    return { value: value.slice(0, start) + inner + value.slice(end), selectionStart: start, selectionEnd: start + inner.length };
  }
  if (!selected && value.slice(Math.max(0, start - pre.length), start) === pre && value.slice(end, end + suf.length) === suf) {
    const next = value.slice(0, start - pre.length) + value.slice(end + suf.length);
    return { value: next, selectionStart: start - pre.length, selectionEnd: start - pre.length };
  }
  const text = selected || placeholder;
  return {
    value: value.slice(0, start) + pre + text + suf + value.slice(end),
    selectionStart: start + pre.length,
    selectionEnd: start + pre.length + text.length,
  };
}

function prefixLines(value: string, start: number, end: number, action: Action): FormatResult {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextBreak = value.indexOf('\n', end);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(lineStart, lineEnd).split('\n');
  let next: string[];
  if (action === 'ol') {
    const allNumbered = lines.every((line) => /^\d+[.)]\s/.test(line));
    next = allNumbered ? lines.map((line) => line.replace(/^\d+[.)]\s/, '')) : lines.map((line, i) => `${i + 1}. ${line}`);
  } else {
    const prefix = LINE_PREFIXES[action] as string;
    const allPrefixed = lines.every((line) => line.startsWith(prefix));
    next = allPrefixed ? lines.map((line) => line.slice(prefix.length)) : lines.map((line) => prefix + line);
  }
  const block = next.join('\n');
  return { value: value.slice(0, lineStart) + block + value.slice(lineEnd), selectionStart: lineStart, selectionEnd: lineStart + block.length };
}

export function formatMarkdown(value: string, start: number, end: number, action: Action): FormatResult {
  const wrapper = WRAPPERS[action];
  if (wrapper) return wrapSelection(value, start, end, wrapper);
  if (action in LINE_PREFIXES || action === 'ol') return prefixLines(value, start, end, action);

  const lineEnd = (() => {
    const idx = value.indexOf('\n', end);
    return idx === -1 ? value.length : idx;
  })();

  if (action === 'link') {
    const text = value.slice(start, end) || '链接文字';
    const urlStart = start + text.length + 3;
    return {
      value: value.slice(0, start) + `[${text}](https://)` + value.slice(end),
      selectionStart: urlStart,
      selectionEnd: urlStart + 8,
    };
  }
  if (action === 'codeblock') {
    const text = value.slice(start, end) || '// 代码';
    const lead = start > 0 && value[start - 1] !== '\n' ? '\n' : '';
    const pre = `${lead}\`\`\`\n`;
    return {
      value: value.slice(0, start) + pre + text + '\n```\n' + value.slice(end),
      selectionStart: start + pre.length,
      selectionEnd: start + pre.length + text.length,
    };
  }
  if (action === 'table') {
    const template = '\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |\n';
    const at = lineEnd;
    return { value: value.slice(0, at) + template + value.slice(at), selectionStart: at + template.length, selectionEnd: at + template.length };
  }
  // hr
  const rule = '\n---\n';
  return { value: value.slice(0, lineEnd) + rule + value.slice(lineEnd), selectionStart: lineEnd + rule.length, selectionEnd: lineEnd + rule.length };
}

const TOOLBAR: { action: Action; icon: ReactNode; title: string }[][] = [
  [
    { action: 'h1', icon: <Heading1 size={15} />, title: '一级标题' },
    { action: 'h2', icon: <Heading2 size={15} />, title: '二级标题' },
    { action: 'h3', icon: <Heading3 size={15} />, title: '三级标题' },
  ],
  [
    { action: 'bold', icon: <Bold size={15} />, title: '加粗（⌘B）' },
    { action: 'italic', icon: <Italic size={15} />, title: '斜体（⌘I）' },
    { action: 'strike', icon: <Strikethrough size={15} />, title: '删除线' },
    { action: 'code', icon: <Code size={15} />, title: '行内代码' },
  ],
  [
    { action: 'ul', icon: <List size={15} />, title: '无序列表' },
    { action: 'ol', icon: <ListOrdered size={15} />, title: '有序列表' },
    { action: 'task', icon: <ListChecks size={15} />, title: '任务清单' },
    { action: 'quote', icon: <Quote size={15} />, title: '引用' },
  ],
  [
    { action: 'link', icon: <Link size={15} />, title: '链接（⌘K）' },
    { action: 'codeblock', icon: <SquareCode size={15} />, title: '代码块' },
    { action: 'table', icon: <Table size={15} />, title: '表格' },
    { action: 'hr', icon: <Minus size={15} />, title: '分隔线' },
  ],
];

function NoteEditor({
  note,
  mode,
  onModeChange,
  onBack,
}: {
  note: Note;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  onBack: () => void;
}) {
  const { updateNote, deleteNote, createTask, today } = useStore();
  const { openTask } = useApp();
  const { toast } = useToast();
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [status, setStatus] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [menuOpen, setMenuOpen] = useState(false);
  const latest = useRef({ title, content });
  latest.current = { title, content };
  const timer = useRef<number | null>(null);
  const discarding = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const menuAnchor = useRef<HTMLButtonElement>(null);

  const save = useCallback(
    (next: { title: string; content: string }) => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      setStatus('saving');
      void updateNote(note.id, next).then((saved) => setStatus(saved ? 'saved' : 'dirty'));
    },
    [note.id, updateNote],
  );

  const schedule = (next: { title: string; content: string }) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    setStatus('dirty');
    timer.current = window.setTimeout(() => save(next), 800);
  };

  // 切换笔记或离开时，把未保存的内容写回
  useEffect(
    () => () => {
      if (timer.current === null || discarding.current) return;
      window.clearTimeout(timer.current);
      timer.current = null;
      void updateNote(note.id, latest.current);
    },
    [note.id, updateNote],
  );

  const replaceContent = (next: string, selection?: { start: number; end: number }) => {
    setContent(next);
    schedule({ title: latest.current.title, content: next });
    if (selection) {
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(selection.start, selection.end);
      });
    }
  };

  const applyFormat = (action: Action) => {
    const el = textareaRef.current;
    if (!el) return;
    const result = formatMarkdown(latest.current.content, el.selectionStart ?? 0, el.selectionEnd ?? 0, action);
    replaceContent(result.value, { start: result.selectionStart, end: result.selectionEnd });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod && key === 's') {
      event.preventDefault();
      save(latest.current);
      return;
    }
    if (mod && key === 'b') {
      event.preventDefault();
      applyFormat('bold');
      return;
    }
    if (mod && key === 'i') {
      event.preventDefault();
      applyFormat('italic');
      return;
    }
    if (mod && key === 'k') {
      event.preventDefault();
      applyFormat('link');
      return;
    }
    if (event.key === 'Enter' && !mod && !event.shiftKey && !event.nativeEvent.isComposing) {
      const el = event.currentTarget;
      const pos = el.selectionStart;
      if (pos !== el.selectionEnd) return;
      const value = latest.current.content;
      const lineStart = value.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
      const line = value.slice(lineStart, pos);
      const match = line.match(/^(\s*)([-*+]\s\[[ xX]\]\s|[-*+]\s|\d+[.)]\s|>\s)/);
      if (!match) return;
      event.preventDefault();
      if (!line.slice(match[0].length).trim()) {
        replaceContent(value.slice(0, lineStart) + value.slice(pos), { start: lineStart, end: lineStart });
        return;
      }
      let marker = match[2];
      if (/\[[xX]\]/.test(marker)) marker = marker.replace(/\[[xX]\]/, '[ ]');
      else if (/^\d+/.test(marker)) {
        const num = Number(marker.match(/^\d+/)?.[0] ?? 0) + 1;
        marker = `${num}${marker.match(/[.)]/)?.[0] ?? '.'} `;
      }
      const insert = `\n${match[1]}${marker}`;
      replaceContent(value.slice(0, pos) + insert + value.slice(pos), { start: pos + insert.length, end: pos + insert.length });
    }
  };

  const convertToTask = async () => {
    setMenuOpen(false);
    save(latest.current);
    const created = await createTask({
      title: noteDisplayTitle({ ...note, title: latest.current.title, content: latest.current.content }),
      notes: latest.current.content,
      projectId: note.projectId,
      tagIds: note.tagIds,
      scheduledDate: today,
      dueDate: today,
    });
    if (created) {
      toast('已转为任务并安排在今天', {
        type: 'success',
        action: { label: '查看', onClick: () => openTask(created.id) },
      });
    }
  };

  const copyMarkdown = async () => {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(latest.current.content);
      toast('已复制 Markdown 内容', { type: 'success' });
    } catch {
      toast('浏览器不允许访问剪贴板', { type: 'error' });
    }
  };

  const statusText = status === 'saving' ? '保存中…' : status === 'dirty' ? '未保存' : `已保存 · ${formatRelativeTime(note.updatedAt)}`;

  return (
    <div className={cn('note-editor', `mode-${mode}`)}>
      <header className="note-head">
        <button type="button" className="icon-btn mobile-only" aria-label="返回笔记列表" onClick={onBack}>
          <ArrowLeft size={17} />
        </button>
        <input
          className="note-title"
          value={title}
          placeholder="无标题"
          aria-label="笔记标题"
          onChange={(event) => {
            setTitle(event.target.value);
            schedule({ title: event.target.value, content: latest.current.content });
          }}
        />
      </header>

      <div className="note-meta">
        <ProjectSelect value={note.projectId} onChange={(id) => void updateNote(note.id, { projectId: id })} />
        <TagPicker value={note.tagIds} onChange={(ids) => void updateNote(note.id, { tagIds: ids })} />
        <span className="spacer" />
        <span className="note-info">
          {countWords(content)} 字 · {statusText}
        </span>
        <button
          type="button"
          className={cn('icon-btn', note.pinned && 'active')}
          aria-label={note.pinned ? '取消置顶' : '置顶'}
          title={note.pinned ? '取消置顶' : '置顶'}
          onClick={() => void updateNote(note.id, { pinned: !note.pinned })}
        >
          <Pin size={15} />
        </button>
        <button ref={menuAnchor} type="button" className="icon-btn" aria-label="更多操作" onClick={() => setMenuOpen((v) => !v)}>
          <Ellipsis size={16} />
        </button>
      </div>

      <div className="note-toolbar" role="toolbar" aria-label="格式工具栏">
        {mode !== 'preview' &&
          TOOLBAR.map((group, index) => (
            <div key={index} className="toolbar-group">
              {group.map((item) => (
                <button key={item.action} type="button" className="icon-btn icon-btn-sm" title={item.title} aria-label={item.title} onClick={() => applyFormat(item.action)}>
                  {item.icon}
                </button>
              ))}
            </div>
          ))}
        <span className="spacer" />
        <Segmented<Mode>
          size="sm"
          value={mode}
          onChange={onModeChange}
          options={[
            { value: 'edit', label: '编辑', icon: <Pencil size={13} />, title: '只编辑' },
            { value: 'split', label: '分屏', icon: <Columns2 size={13} />, title: '分屏预览' },
            { value: 'preview', label: '预览', icon: <Eye size={13} />, title: '只预览' },
          ]}
        />
      </div>

      <div className="note-body">
        {mode !== 'preview' && (
          <textarea
            ref={textareaRef}
            className="note-textarea"
            value={content}
            placeholder="开始写吧，支持 Markdown：# 标题、- 列表、- [ ] 待办、```代码块```…"
            aria-label="笔记内容"
            spellCheck={false}
            onChange={(event) => {
              setContent(event.target.value);
              schedule({ title: latest.current.title, content: event.target.value });
            }}
            onKeyDown={onKeyDown}
            onScroll={(event) => {
              const preview = previewRef.current;
              if (!preview) return;
              const el = event.currentTarget;
              const max = el.scrollHeight - el.clientHeight;
              if (max <= 0) return;
              preview.scrollTop = (el.scrollTop / max) * (preview.scrollHeight - preview.clientHeight);
            }}
          />
        )}
        {mode !== 'edit' && (
          <div className="note-preview" ref={previewRef}>
            {content.trim() ? (
              <MarkdownView
                content={content}
                onToggleTask={(index) => {
                  const next = toggleTaskAt(latest.current.content, index);
                  setContent(next);
                  save({ title: latest.current.title, content: next });
                }}
              />
            ) : (
              <div className="note-preview-empty">预览会显示在这里</div>
            )}
          </div>
        )}
      </div>

      <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuAnchor} align="end" autoFocus>
        <Menu>
          <MenuItem icon={<ListTodo size={14} />} onSelect={() => void convertToTask()}>
            转为任务
          </MenuItem>
          <MenuItem icon={<Copy size={14} />} onSelect={() => void copyMarkdown()}>
            复制 Markdown
          </MenuItem>
          <MenuDivider />
          <MenuItem
            icon={<Trash size={14} />}
            danger
            onSelect={() => {
              setMenuOpen(false);
              discarding.current = true; // 笔记即将删除，不再回写未保存的内容
              void deleteNote(note.id);
            }}
          >
            移到回收站
          </MenuItem>
        </Menu>
      </Popover>
    </div>
  );
}

export function NotesView() {
  const { route, navigate } = useRouter();
  const { data, createNote, tagById, projectById } = useStore();
  const narrow = useMediaQuery('(max-width: 900px)');
  const noteId = route.path;
  const notes = useMemo(() => (data?.notes ?? []).filter((n) => !n.deletedAt), [data?.notes]);
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [mode, setMode] = useLocalStorageState<Mode>('workbench.noteMode', 'split');
  const [mobileEditor, setMobileEditor] = useState(false);
  const creating = useRef(false);

  useEffect(() => {
    if (route.params.get('new') !== '1' || creating.current) return;
    creating.current = true;
    void createNote({}).then((note) => {
      creating.current = false;
      navigate(note ? `notes/${note.id}` : 'notes', { replace: true });
      setMobileEditor(true);
    });
  }, [route.params, createNote, navigate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes
      .filter((n) => {
        if (tagFilter !== 'all' && !n.tagIds.includes(tagFilter)) return false;
        if (projectFilter !== 'all' && n.projectId !== projectFilter) return false;
        if (q && !n.title.toLowerCase().includes(q) && !n.content.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  }, [notes, query, tagFilter, projectFilter]);

  const activeNote = noteId ? notes.find((n) => n.id === noteId) : undefined;
  const tags = data?.tags ?? [];
  const projects = (data?.projects ?? []).filter((p) => !p.archived);
  const filtersActive = query.trim() !== '' || tagFilter !== 'all' || projectFilter !== 'all';

  const create = async () => {
    const note = await createNote({ projectId: projectFilter !== 'all' ? projectFilter : null, tagIds: tagFilter !== 'all' ? [tagFilter] : [] });
    if (note) {
      navigate(`notes/${note.id}`);
      setMobileEditor(true);
    }
  };

  const open = (id: string) => {
    navigate(`notes/${id}`);
    setMobileEditor(true);
  };

  const effectiveMode: Mode = narrow && mode === 'split' ? 'edit' : mode;
  const showList = !narrow || !mobileEditor || !activeNote;

  return (
    <div className={cn('view notes-view', activeNote && 'has-note', narrow && 'narrow', !showList && 'editor-only')}>
      <aside className="notes-list" aria-label="笔记列表">
        <div className="notes-list-head">
          <span className="notes-count">{filtered.length} 篇</span>
          <span className="spacer" />
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void create()}>
            <Plus size={14} />
            新建
          </button>
        </div>
        <div className="notes-list-filters">
          <div className="toolbar-search">
            <Search size={14} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索标题和内容…" aria-label="搜索笔记" />
            {query && (
              <button type="button" className="icon-btn icon-btn-sm" aria-label="清除搜索" onClick={() => setQuery('')}>
                <X size={12} />
              </button>
            )}
          </div>
          {tags.length > 0 && (
            <select className="input input-select" value={tagFilter} aria-label="按标签筛选" onChange={(event) => setTagFilter(event.target.value)}>
              <option value="all">全部标签</option>
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  #{tag.name}
                </option>
              ))}
            </select>
          )}
          {projects.length > 0 && (
            <select className="input input-select" value={projectFilter} aria-label="按项目筛选" onChange={(event) => setProjectFilter(event.target.value)}>
              <option value="all">全部项目</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="notes-items">
          {filtered.length === 0 && (
            <div className="notes-empty">
              {filtersActive ? '没有匹配的笔记' : '还没有笔记'}
              {filtersActive ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setQuery('');
                    setTagFilter('all');
                    setProjectFilter('all');
                  }}
                >
                  清除筛选
                </button>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void create()}>
                  写第一篇
                </button>
              )}
            </div>
          )}
          {filtered.map((note, index) => {
            const project = note.projectId ? projectById.get(note.projectId) : undefined;
            const showPinnedHeader = note.pinned && (index === 0 || !filtered[index - 1].pinned);
            return (
              <div key={note.id}>
                {showPinnedHeader && <div className="notes-group">置顶</div>}
                <button type="button" className={cn('note-item', note.id === noteId && 'active')} onClick={() => open(note.id)}>
                  <div className="note-item-title">
                    <span>{noteDisplayTitle(note)}</span>
                    {note.pinned && <Pin size={11} />}
                  </div>
                  <div className="note-item-snippet">{noteSnippet(note)}</div>
                  <div className="note-item-meta">
                    <span>{formatRelativeTime(note.updatedAt)}</span>
                    {project && (
                      <span className="chip project">
                        <i className="dot" style={{ background: project.color }} />
                        {project.name}
                      </span>
                    )}
                    {note.tagIds.slice(0, 2).map((id) => {
                      const tag = tagById.get(id);
                      return tag ? (
                        <span key={id} className="chip tag" style={{ ['--tag-color' as string]: tag.color }}>
                          #{tag.name}
                        </span>
                      ) : null;
                    })}
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      <section className="note-editor-wrap">
        {activeNote ? (
          <NoteEditor
            key={activeNote.id}
            note={activeNote}
            mode={effectiveMode}
            onModeChange={setMode}
            onBack={() => {
              setMobileEditor(false);
              navigate('notes', { replace: true });
            }}
          />
        ) : (
          <EmptyState
            icon={<NotebookPen size={30} />}
            title={noteId ? '这篇笔记不存在或已被删除' : '选择一篇笔记'}
            description="笔记支持 Markdown、分屏预览、标签和置顶，也可以一键转成任务。"
            action={
              <button type="button" className="btn btn-primary" onClick={() => void create()}>
                <Plus size={15} />
                新建笔记
              </button>
            }
          />
        )}
      </section>
    </div>
  );
}
