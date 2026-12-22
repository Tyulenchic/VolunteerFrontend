// Тема ставится до первой отрисовки, чтобы при тёмной теме страница не мигала светлым.
// Подключается из index.html обычным <script> до бандла; логика переключателя — src/utils/theme.ts.
(function () {
  var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  function pick(key) { try { var v = localStorage.getItem(key); return v === 'light' || v === 'dark' ? v : dark; } catch (e) { return dark; } }
  var root = document.documentElement, site = pick('vol-theme');
  root.setAttribute('data-theme', site);
  root.setAttribute('data-admin-theme', pick('vol-admin-theme'));
  if (site === 'dark') document.querySelector('meta[name="theme-color"]').setAttribute('content', '#0B1220');
})();
