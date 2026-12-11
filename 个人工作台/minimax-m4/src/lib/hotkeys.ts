// 全局快捷键：⌘K 搜索、N 新建任务、⇧N 新建笔记、G+字母 导航、? 帮助。
import { useEffect, useRef } from 'react';
import { useApp } from './app';
import { useRouter } from './router';
import { isTypingTarget } from './utils';

const NAV: Record<string, string> = {
  t: 'today',
  k: 'tasks',
  c: 'calendar',
  n: 'notes',
  r: 'review',
  x: 'trash',
  s: 'settings',
};

export function useGlobalHotkeys() {
  const { openNewTask, setPaletteOpen, setShortcutsOpen, paletteOpen, shortcutsOpen, newTaskOpen, projectModal, tagModal } =
    useApp();
  const { route, navigate } = useRouter();
  const pending = useRef<number>(0);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key;
      const lower = key.toLowerCase();

      if (mod && lower === 'k' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setPaletteOpen(!paletteOpen);
        return;
      }
      if (event.key === 'Escape' || mod || event.altKey) return;
      if (isTypingTarget(event.target)) return;

      const overlayOpen =
        paletteOpen || shortcutsOpen || newTaskOpen || projectModal.open || tagModal.open || !!route.params.get('task');
      if (overlayOpen) return;

      const now = Date.now();
      if (now - pending.current < 1200) {
        pending.current = 0;
        const target = NAV[lower];
        if (target) {
          event.preventDefault();
          navigate(target);
          return;
        }
      }
      if (lower === 'g' && !event.shiftKey) {
        pending.current = now;
        return;
      }
      if (key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (lower === 'n') {
        event.preventDefault();
        if (event.shiftKey) navigate('notes?new=1');
        else openNewTask();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    openNewTask,
    setPaletteOpen,
    setShortcutsOpen,
    paletteOpen,
    shortcutsOpen,
    newTaskOpen,
    projectModal.open,
    tagModal.open,
    route.params,
    navigate,
  ]);
}
