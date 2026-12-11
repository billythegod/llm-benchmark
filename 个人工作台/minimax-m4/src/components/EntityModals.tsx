import { useEffect, useState } from 'react';
import { PROJECT_COLORS, TAG_COLORS } from '../types';
import type { Project, Tag } from '../types';
import { useApp } from '../lib/app';
import { useStore } from '../lib/store';
import { cn } from '../lib/utils';
import { Modal, useConfirm } from '../lib/ui';

function ColorSwatches({ value, onChange, colors }: { value: string; onChange: (color: string) => void; colors: string[] }) {
  return (
    <div className="swatches">
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          className={cn('swatch', color === value && 'active')}
          style={{ background: color }}
          aria-label={`颜色 ${color}`}
          aria-pressed={color === value}
          onClick={() => onChange(color)}
        />
      ))}
    </div>
  );
}

export function ProjectModal() {
  const { projectModal, closeProjectModal } = useApp();
  const { createProject, updateProject, deleteProject } = useStore();
  const confirm = useConfirm();
  const project: Project | null = projectModal.project;
  const [name, setName] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);

  useEffect(() => {
    if (!projectModal.open) return;
    setName(project?.name ?? '');
    setColor(project?.color ?? PROJECT_COLORS[0]);
  }, [projectModal.open, project]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (project) await updateProject(project.id, { name: trimmed, color });
    else await createProject({ name: trimmed, color });
    closeProjectModal();
  };

  const remove = async () => {
    if (!project) return;
    const ok = await confirm({
      title: `删除项目「${project.name}」？`,
      message: '项目下的任务和笔记会保留，但不再属于任何项目。',
      confirmLabel: '删除项目',
      danger: true,
    });
    if (ok) {
      await deleteProject(project.id);
      closeProjectModal();
    }
  };

  return (
    <Modal
      open={projectModal.open}
      onClose={closeProjectModal}
      title={project ? '编辑项目' : '新建项目'}
      size="sm"
      footer={
        <>
          {project && (
            <button type="button" className="btn btn-danger-ghost" onClick={() => void remove()}>
              删除
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={closeProjectModal}>
            取消
          </button>
          <button type="button" className="btn btn-primary" disabled={!name.trim()} onClick={() => void submit()}>
            {project ? '保存' : '创建'}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">项目名称</span>
        <input
          className="input"
          data-autofocus
          value={name}
          placeholder="例如：产品迭代"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
          }}
        />
      </label>
      <div className="field">
        <span className="field-label">颜色</span>
        <ColorSwatches value={color} onChange={setColor} colors={PROJECT_COLORS} />
      </div>
    </Modal>
  );
}

export function TagModal() {
  const { tagModal, closeTagModal } = useApp();
  const { createTag, updateTag, deleteTag } = useStore();
  const confirm = useConfirm();
  const tag: Tag | null = tagModal.tag;
  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0]);

  useEffect(() => {
    if (!tagModal.open) return;
    setName(tag?.name ?? '');
    setColor(tag?.color ?? TAG_COLORS[0]);
  }, [tagModal.open, tag]);

  const submit = async () => {
    const trimmed = name.trim().replace(/^#/, '');
    if (!trimmed) return;
    if (tag) await updateTag(tag.id, { name: trimmed, color });
    else await createTag(trimmed, color);
    closeTagModal();
  };

  const remove = async () => {
    if (!tag) return;
    const ok = await confirm({
      title: `删除标签「#${tag.name}」？`,
      message: '标签会从所有任务和笔记上移除，其他内容不受影响。',
      confirmLabel: '删除标签',
      danger: true,
    });
    if (ok) {
      await deleteTag(tag.id);
      closeTagModal();
    }
  };

  return (
    <Modal
      open={tagModal.open}
      onClose={closeTagModal}
      title={tag ? '编辑标签' : '新建标签'}
      size="sm"
      footer={
        <>
          {tag && (
            <button type="button" className="btn btn-danger-ghost" onClick={() => void remove()}>
              删除
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={closeTagModal}>
            取消
          </button>
          <button type="button" className="btn btn-primary" disabled={!name.trim()} onClick={() => void submit()}>
            {tag ? '保存' : '创建'}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">标签名称</span>
        <input
          className="input"
          data-autofocus
          value={name}
          placeholder="例如：等待回复"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
          }}
        />
      </label>
      <div className="field">
        <span className="field-label">颜色</span>
        <ColorSwatches value={color} onChange={setColor} colors={TAG_COLORS} />
      </div>
    </Modal>
  );
}
