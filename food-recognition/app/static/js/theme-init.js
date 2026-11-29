// Runs in <head> before first paint so the page never flashes the wrong theme.
(function () {
  try {
    var pref = localStorage.getItem("sfa-theme") || "system";
    var dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.themePref = pref;
  } catch (e) { /* storage unavailable: keep the default light theme */ }
})();
