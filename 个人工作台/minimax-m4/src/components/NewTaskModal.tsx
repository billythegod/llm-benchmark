import { useApp } from '../lib/app';
import { Modal, useToast } from '../lib/ui';
import { QuickAdd } from './QuickAdd';

export function NewTaskModal() {
  const { newTaskOpen, newTaskDefaults, closeNewTask, openTask } = useApp();
  const { toast } = useToast();
  return (
    <Modal open={newTaskOpen} onClose={closeNewTask} title="新建任务" size="md" className="new-task-modal">
      <QuickAdd
        autoFocus
        defaults={newTaskDefaults ?? undefined}
        placeholder="要做什么？可以直接写日期、时间和优先级"
        onCreated={(task) => {
          closeNewTask();
          toast(`已创建「${task.title}」`, {
            type: 'success',
            action: { label: '查看', onClick: () => openTask(task.id) },
          });
        }}
      />
    </Modal>
  );
}
