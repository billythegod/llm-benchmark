/* 主题：auto / light / dark，本地即时生效 */

const KEY = 'workbench.theme';
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false, addEventListener() {} };

export function storedTheme() {
  return localStorage.getItem(KEY) || 'auto';
}

export function resolvedTheme(theme = storedTheme()) {
  if (theme === 'light' || theme === 'dark') return theme;
  return media.matches ? 'dark' : 'light';
}

export function applyTheme(theme = storedTheme()) {
  const resolved = resolvedTheme(theme);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  localStorage.setItem(KEY, theme);
  return theme;
}

export function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const next = order[(order.indexOf(storedTheme()) + 1) % order.length];
  applyTheme(next);
  return next;
}

export function themeLabel(theme = storedTheme()) {
  return theme === 'light' ? '浅色' : theme === 'dark' ? '深色' : '跟随系统';
}

media.addEventListener?.('change', () => {
  if (storedTheme() === 'auto') applyTheme('auto');
});