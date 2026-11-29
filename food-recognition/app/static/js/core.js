/* Shared helpers: API client, toasts, confirm dialog, theme, formatting. */
(function () {
  "use strict";

  const App = {};
  App.tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || "UTC";

  // ---------- DOM helpers ----------
  App.el = function (tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (value === null || value === undefined || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    });
    [].concat(children || []).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    });
    return node;
  };

  App.icon = function (name, cls) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ic " + (cls || ""));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "/static/images/icons.svg#i-" + name);
    svg.appendChild(use);
    return svg;
  };

  App.num = (value, digits) => Number(value).toLocaleString(undefined, {
    maximumFractionDigits: digits === undefined ? 0 : digits,
  });
  App.dateTime = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  App.pct = (score) => Math.round(score * 100) + "%";

  App.thumb = function (meal, large) {
    const box = App.el("div", { class: "thumb" + (large ? " lg" : "") });
    if (meal.image_url) box.append(App.el("img", { src: meal.image_url, alt: meal.food_name + " photo", loading: "lazy" }));
    else box.append(App.icon("utensils", large ? "ic-lg" : ""));
    return box;
  };

  // ---------- API ----------
  App.api = async function (path, options) {
    const opts = Object.assign({ headers: {} }, options || {});
    if (opts.json !== undefined) {
      opts.body = JSON.stringify(opts.json);
      opts.headers["Content-Type"] = "application/json";
      delete opts.json;
    }
    let response;
    try {
      response = await fetch(path, opts);
    } catch (networkError) {
      throw new Error("Cannot reach the server. Check that it is still running and try again.");
    }
    if (response.status === 204) return null;
    let data = null;
    try { data = await response.json(); } catch (e) { /* non-JSON body */ }
    if (!response.ok) {
      const detail = data && data.detail;
      throw new Error(typeof detail === "string" ? detail : "Request failed (" + response.status + ").");
    }
    return data;
  };

  // ---------- Toasts ----------
  App.toast = function (message, type) {
    const kind = type || "success";
    const container = document.getElementById("toasts");
    const icon = kind === "error" || kind === "warn" ? "triangle-alert" : kind === "success" ? "circle-check" : "info";
    const node = App.el("div", { class: "toast " + kind, role: kind === "error" ? "alert" : "status" },
      [App.icon(icon), App.el("span", { text: message })]);
    container.append(node);
    setTimeout(() => node.remove(), kind === "error" ? 7000 : 4200);
  };

  // ---------- Confirm dialog ----------
  App.confirm = function (opts) {
    const dialog = document.getElementById("confirm-dialog");
    document.getElementById("confirm-title").textContent = opts.title || "Are you sure?";
    document.getElementById("confirm-message").textContent = opts.message || "";
    const ok = document.getElementById("confirm-ok");
    ok.textContent = opts.confirmText || "Confirm";
    ok.className = "btn " + (opts.danger === false ? "" : "btn-danger");
    return new Promise((resolve) => {
      const cancel = document.getElementById("confirm-cancel");
      const done = (value) => {
        ok.removeEventListener("click", onOk);
        cancel.removeEventListener("click", onCancel);
        dialog.removeEventListener("close", onClose);
        if (dialog.open) dialog.close();
        resolve(value);
      };
      const onOk = () => done(true);
      const onCancel = () => done(false);
      const onClose = () => done(false);
      ok.addEventListener("click", onOk);
      cancel.addEventListener("click", onCancel);
      dialog.addEventListener("close", onClose);
      dialog.showModal();
      cancel.focus();
    });
  };

  // ---------- Theme ----------
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const effective = (pref) => (pref === "dark" || (pref === "system" && media.matches)) ? "dark" : "light";

  App.applyTheme = function (pref) {
    document.documentElement.dataset.theme = effective(pref);
    document.documentElement.dataset.themePref = pref;
    try { localStorage.setItem("sfa-theme", pref); } catch (e) { /* ignore */ }
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      const dark = effective(pref) === "dark";
      const iconHost = btn.querySelector("[data-theme-icon]");
      if (iconHost) iconHost.replaceChildren(App.icon(dark ? "sun" : "moon"));
      const label = btn.querySelector("[data-theme-label]");
      if (label) label.textContent = dark ? "Light mode" : "Dark mode";
    });
    document.querySelectorAll("[data-theme-value]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeValue === pref));
    });
    document.dispatchEvent(new CustomEvent("themechange", { detail: { pref: pref, theme: effective(pref) } }));
  };

  App.setTheme = async function (pref) {
    App.applyTheme(pref);
    try {
      const saved = await App.api("/api/settings", { method: "PUT", json: { theme: pref } });
      App._settings = saved;
    } catch (error) {
      App.toast("Theme changed, but it could not be saved: " + error.message, "warn");
    }
  };

  App.getSettings = function (force) {
    if (force || !App._settingsPromise) {
      App._settingsPromise = App.api("/api/settings").then((s) => { App._settings = s; return s; });
    }
    return App._settingsPromise;
  };

  media.addEventListener("change", () => {
    if ((document.documentElement.dataset.themePref || "system") === "system") App.applyTheme("system");
  });

  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      App.setTheme(current === "dark" ? "light" : "dark");
    });
  });
  App.applyTheme(document.documentElement.dataset.themePref || "system");

  // Keep the theme in sync with the saved preference (e.g. changed on another device or browser).
  App.getSettings().then((s) => {
    if (s.theme !== (document.documentElement.dataset.themePref || "system")) App.applyTheme(s.theme);
  }).catch(() => { /* theme falls back to the local value */ });

  // ---------- Goal alerts ----------
  App.notifyGoal = function (saved, settings) {
    if (!saved.goal_exceeded || !settings.notify_goal_alerts) return;
    const message = "You have logged " + App.num(saved.today_calories) + " kcal today, over your " +
      App.num(saved.daily_calorie_goal) + " kcal goal.";
    App.toast(message, "warn");
    if ("Notification" in window && Notification.permission === "granted") {
      try { new Notification("Calorie goal reached", { body: message, icon: "/static/images/favicon.svg" }); } catch (e) { /* ignore */ }
    }
  };

  window.App = App;
})();
