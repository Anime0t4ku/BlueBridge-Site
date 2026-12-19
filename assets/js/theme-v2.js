(function () {
  const key = 'mister-companion-theme';
  let theme = 'dark';
  try { if (localStorage.getItem(key) === 'light') theme = 'light'; } catch (_) {}
  function apply() {
    const light = theme === 'light';
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = light ? '#f5f1fb' : '#0d0a14';
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    toggle.setAttribute('aria-pressed', String(light));
    toggle.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
    toggle.querySelector('.theme-toggle-icon').textContent = light ? '☾' : '☀';
    toggle.querySelector('.theme-toggle-label').textContent = light ? 'Dark mode' : 'Light mode';
    document.querySelector('.brand img').src = light ? 'assets/images/mister-companion-logo-light.png' : 'assets/images/mister-companion-logo.png';
  }
  apply();
  function initialize() {
    apply();
    document.getElementById('themeToggle').addEventListener('click', function () {
      theme = theme === 'light' ? 'dark' : 'light';
      apply();
      try { localStorage.setItem(key, theme); } catch (_) {}
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, {once:true});
  else initialize();
})();
