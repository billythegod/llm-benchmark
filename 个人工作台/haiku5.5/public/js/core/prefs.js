// Browser-side preferences (theme, view modes). Stored in localStorage on this computer only.

export const PREFS_KEY = 'workbench:prefs';
const DEFAULTS = { theme: 'system', taskView: 'board', showDone: false, editorMode: 'split' };

let prefs = null;

export function getPrefs() {
  if (!prefs) {
    try {
      prefs = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
    } catch {
      prefs = { ...DEFAULTS };
    }
  }
  return prefs;
}

export function setPref(key, value) {
  getPrefs()[key] = value;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable (private mode, quota). The preference then lasts for this page only.
  }
}

const systemDark = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function resolvedTheme() {
  const theme = getPrefs().theme;
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  return systemDark?.matches ? 'dark' : 'light';
}

export function applyTheme() {
  const theme = resolvedTheme();
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

systemDark?.addEventListener?.('change', () => {
  if (getPrefs().theme === 'system') applyTheme();
});
