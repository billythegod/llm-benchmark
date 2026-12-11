import { Modal } from '../lib/ui';
import { useApp } from '../lib/app';

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: '全局',
    items: [
      ['⌘ / Ctrl + K', '搜索与命令'],
      ['N', '新建任务'],
      ['⇧ + N', '新建笔记'],
      ['?', '显示快捷键'],
      ['Esc', '关闭弹窗或面板'],
    ],
  },
  {
    title: '导航（先按 G，再按字母）',
    items: [
      ['G T', '今日'],
      ['G K', '任务'],
      ['G C', '日历'],
      ['G N', '笔记'],
      ['G R', '复盘'],
      ['G X', '回收站'],
      ['G S', '设置'],
    ],
  },
  {
    title: '任务详情',
    items: [
      ['⌘ / Ctrl + Enter', '完成 / 取消完成'],
      ['Esc', '关闭详情'],
    ],
  },
  {
    title: '笔记编辑',
    items: [
      ['⌘ / Ctrl + S', '立即保存'],
      ['⌘ / Ctrl + B', '加粗'],
      ['⌘ / Ctrl + I', '斜体'],
      ['⌘ / Ctrl + K', '插入链接'],
    ],
  },
];

export function ShortcutsModal() {
  const { shortcutsOpen, setShortcutsOpen } = useApp();
  return (
    <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="快捷键" size="md" className="shortcuts-modal">
      <div className="shortcuts-grid">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.items.map(([keys, label]) => (
                <div key={keys} className="shortcut-row">
                  <dt>
                    {keys.split(' ').map((part, index) =>
                      part === '/' || part === '+' ? (
                        <span key={index} className="shortcut-sep">
                          {part}
                        </span>
                      ) : (
                        <kbd key={index} className="kbd">
                          {part}
                        </kbd>
                      ),
                    )}
                  </dt>
                  <dd>{label}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="shortcuts-note">在输入框中输入时，单字母快捷键不会触发。</p>
    </Modal>
  );
}
