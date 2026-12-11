// Global keyboard shortcuts. Typing in a field never triggers single-key shortcuts.

import { isTypingTarget } from './dom.js';
import { hasOverlay } from './feedback.js';
import { NEW_ITEM_EVENT } from './events.js';
import { openSearch } from '../components/search.js';

export function installShortcuts() {
  document.addEventListener('keydown', (event) => {
    const mod = event.metaKey || event.ctrlKey;

    if (mod && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
      return;
    }

    if (event.defaultPrevented || mod || event.altKey || hasOverlay() || isTypingTarget(event.target)) return;

    if (event.key === '/') {
      event.preventDefault();
      openSearch();
    } else if (event.key.toLowerCase() === 'n') {
      event.preventDefault();
      window.dispatchEvent(new CustomEvent(NEW_ITEM_EVENT));
    }
  });
}
