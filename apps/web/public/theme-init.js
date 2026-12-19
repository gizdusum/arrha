/*
 * Arrha theme, before the first paint: night (default) or dawn, as the reader last chose it.
 * A plain file on this origin, so it runs under a `script-src 'self'` policy. Loaded
 * synchronously in <head> (app/layout.tsx); src/components/site/theme.ts keeps the same names.
 */
(function () {
  var theme = "night";
  try {
    if (localStorage.getItem("arrha-theme") === "dawn") theme = "dawn";
  } catch (e) {
    /* storage blocked: night */
  }
  var root = document.documentElement;
  root.setAttribute("data-theme", theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dawn" ? "#f2ede4" : "#050b12");
})();
