// Pending autosaves are flushed when the page is hidden or closed, so the last words typed are not lost.

const flushers = new Set();

/** Registers a function that sends unsaved changes. Returns a function that unregisters it. */
export function registerFlush(fn) {
  flushers.add(fn);
  return () => flushers.delete(fn);
}

export function flushAllPending() {
  for (const fn of [...flushers]) {
    try {
      fn();
    } catch (err) {
      console.error(err);
    }
  }
}

export function installUnloadFlush() {
  window.addEventListener('pagehide', flushAllPending);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAllPending();
  });
}
