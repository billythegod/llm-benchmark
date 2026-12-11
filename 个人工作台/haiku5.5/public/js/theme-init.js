// Runs before the stylesheet loads, so the page never flashes the wrong theme.
// Keep the logic in step with core/prefs.js.
(function () {
  try {
    var prefs = JSON.parse(localStorage.getItem('workbench:prefs') || '{}');
    var theme = prefs.theme || 'system';
    var dark =
      theme === 'dark' ||
      (theme !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  } catch (err) {
    document.documentElement.dataset.theme = 'light';
  }
})();
