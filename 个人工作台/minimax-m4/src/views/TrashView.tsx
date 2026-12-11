import { FileText, ListTodo, RotateCcw, Trash, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { noteDisplayTitle, noteSnippet } from '../lib/utils';
import { formatRelativeTime } from '../lib/date';
import { EmptyState, useConfirm } from '../lib/ui';

export function TrashView() {
  const { data, restoreTask, deleteTask, restoreNote, deleteNote, emptyTrash } = useStore();
  const confirm = useConfirm();
  const tasks = (data?.tasks ?? [])
    .filter((t) => t.deletedAt)
    .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''));
  const notes = (data?.notes ?? [])
    .filter((n) => n.deletedAt)
    .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''));
  const total = tasks.length + notes.length;

  const clear = async () => {
    const ok = await confirm({
      title: '清空回收站？',
      message: `将彻底删除 ${total} 项内容，删除后无法恢复。`,
      confirmLabel: '清空回收站',
      danger: true,
    });
    if (ok) await emptyTrash();
  };

  const removeTask = async (id: string, title: string) => {
    const ok = await confirm({
      title: `彻底删除「${title}」？`,
      message: '删除后无法恢复。',
      confirmLabel: '彻底删除',
      danger: true,
    });
    if (ok) await deleteTask(id, true);
  };

  const removeNote = async (id: string, title: string) => {
    const ok = await confirm({
      title: `彻底删除「${title}」？`,
      message: '删除后无法恢复。',
      confirmLabel: '彻底删除',
      danger: true,
    });
    if (ok) await deleteNote(id, true);
  };

  return (
    <div className="view trash-view">
      <header className="view-head">
        <div className="view-head-main">
          <p className="view-subtitle">这里的内容不会出现在任何视图中，可以随时恢复或彻底删除。</p>
        </div>
        {total > 0 && (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => void clear()}>
            <Trash2 size={14} />
            清空回收站
          </button>
        )}
      </header>

      {total === 0 ? (
        <EmptyState icon={<Trash size={30} />} title="回收站是空的" description="删除的任务和笔记会先放到这里。" />
      ) : (
        <>
          {tasks.length > 0 && (
            <section className="card">
              <header className="card-head">
                <h2 className="card-title">
                  <ListTodo size={16} />
                  任务
                </h2>
                <span className="card-hint">{tasks.length} 项</span>
              </header>
              <div className="trash-list">
                {tasks.map((task) => (
                  <div key={task.id} className="trash-row">
                    <div className="trash-main">
                      <span className="trash-title">{task.title}</span>
                      <span className="trash-meta">
                        {task.parentId ? '子任务 · ' : ''}删除于 {formatRelativeTime(task.deletedAt as string)}
                      </span>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void restoreTask(task.id)}>
                      <RotateCcw size={14} />
                      恢复
                    </button>
                    <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => void removeTask(task.id, task.title)}>
                      <Trash2 size={14} />
                      彻底删除
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {notes.length > 0 && (
            <section className="card">
              <header className="card-head">
                <h2 className="card-title">
                  <FileText size={16} />
                  笔记
                </h2>
                <span className="card-hint">{notes.length} 篇</span>
              </header>
              <div className="trash-list">
                {notes.map((note) => (
                  <div key={note.id} className="trash-row">
                    <div className="trash-main">
                      <span className="trash-title">{noteDisplayTitle(note)}</span>
                      <span className="trash-meta">
                        {noteSnippet(note, 60)} · 删除于 {formatRelativeTime(note.deletedAt as string)}
                      </span>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void restoreNote(note.id)}>
                      <RotateCcw size={14} />
                      恢复
                    </button>
                    <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => void removeNote(note.id, noteDisplayTitle(note))}>
                      <Trash2 size={14} />
                      彻底删除
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
