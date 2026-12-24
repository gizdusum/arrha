/*
 * Arrha theme, before the first paint: night (default) or dawn, as the reader last chose it.
 * A plain file on this origin, so it runs under a `script-src 'self'` policy. Loaded
 * synchronously in <head> (app/layout.tsx); src/components/site/theme.ts keeps the same names.
 * It also marks that scripts run (`data-js`), which the landing's counter scene needs to pin, and
 * opens the site's menu for a tap that comes before the page's own scripts do.
 */
(function () {
  var theme = "night";
  try {
    if (localStorage.getItem("arrha-theme") === "dawn") theme = "dawn";
  } catch {
    /* storage blocked: night */
  }
  var root = document.documentElement;
  root.setAttribute("data-js", "");
  root.setAttribute("data-theme", theme);
  // Motion the reader paused stays paused (src/lib/motion/pause.ts, same key).
  try {
    if (localStorage.getItem("arrha-motion") === "paused") {
      root.setAttribute("data-motion", "paused");
      root.setAttribute("data-landing-motion", "stopped");
    }
  } catch {
    /* storage blocked: motion on */
  }
  // A guided demo under way in this tab: its page must not start on the start screen (demo.css).
  try {
    if (sessionStorage.getItem("arrha.story")) root.setAttribute("data-story", "");
  } catch {
    /* storage blocked: no story is kept */
  }
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dawn" ? "#fafaf7" : "#0a0a0a");
  // The Menu button shows seconds before React runs on a slow line. The sheet is in the page
  // already, its links are plain links; React's own handlers (site-menu.tsx) then find it so.
  document.addEventListener(
    "click",
    function (e) {
      var button = e.target instanceof Element && e.target.closest("[data-menu]");
      var sheet = button && document.querySelector("dialog.menu-sheet");
      if (!sheet) return;
      if (button.getAttribute("data-menu") === "close") sheet.close();
      else if (!sheet.open) sheet.showModal();
    },
    true,
  );
})();
