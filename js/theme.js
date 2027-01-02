// Day/Night theme override following system preference by default.
// Stored under ssh1-theme so Sushi never collides with sibling apps on GitHub Pages.
(function () {
  var KEY = 'ssh1-theme';
  var root = document.documentElement;
  var media = window.matchMedia('(prefers-color-scheme: dark)');

  var SUN = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>';

  function readSaved() {
    try {
      var v = window.localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch (_err) {
      return null;
    }
  }

  function writeSaved(val) {
    try {
      if (val === 'light' || val === 'dark') {
        window.localStorage.setItem(KEY, val);
      } else {
        window.localStorage.removeItem(KEY);
      }
    } catch (_err) {
      // Private browsing: override applies for this tab session.
    }
  }

  var stored = readSaved();
  var button = null;

  function renderedTheme() {
    return stored || (media.matches ? 'dark' : 'light');
  }

  function apply() {
    var theme = renderedTheme();
    var schemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (schemeMeta) schemeMeta.setAttribute('content', stored || 'light dark');
    root.setAttribute('data-theme', theme);
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', theme === 'dark' ? '#0D1526' : '#F9F8F4');
    if (button) {
      var label = theme === 'dark' ? 'Switch to day view' : 'Switch to night view';
      button.innerHTML = theme === 'dark' ? SUN : MOON;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
  }

  apply();

  // Never retroactively clear stored override when OS theme changes to match it.
  if (media.addEventListener) {
    media.addEventListener('change', function () {
      if (!stored) apply();
    });
  }

  window.addEventListener('storage', function (ev) {
    if (ev.key === KEY) {
      stored = ev.newValue === 'light' || ev.newValue === 'dark' ? ev.newValue : null;
      apply();
    }
  });

  document.addEventListener('DOMContentLoaded', function () {
    var mount = document.querySelector('[data-theme-mount]');
    if (!mount) return;
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn theme-toggle';
    button.addEventListener('click', function () {
      var sys = media.matches ? 'dark' : 'light';
      var next = renderedTheme() === 'dark' ? 'light' : 'dark';
      stored = next === sys ? null : next;
      writeSaved(stored);
      apply();
    });
    mount.appendChild(button);
    apply();
  });
})();
