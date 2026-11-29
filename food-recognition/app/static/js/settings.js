/* Settings page: every control calls the real API. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const els = {
    goal: $("s-goal"), goalSave: $("s-goal-save"), goalErr: $("s-goal-err"),
    alerts: $("s-goal-alerts"), confirmSave: $("s-save-confirm"),
    notifBtn: $("notif-btn"), notifStatus: $("notif-status"),
    clear: $("clear-history"), reset: $("reset-all"), about: $("about"),
  };

  async function update(patch) {
    const saved = await App.api("/api/settings", { method: "PUT", json: patch });
    App._settings = saved;
    App._settingsPromise = Promise.resolve(saved);
    return saved;
  }

  function fill(s) {
    els.goal.value = s.daily_calorie_goal;
    els.alerts.checked = s.notify_goal_alerts;
    els.confirmSave.checked = s.notify_save_confirmations;
    App.applyTheme(s.theme);
  }

  // Theme
  document.querySelectorAll("[data-theme-value]").forEach((btn) => {
    btn.addEventListener("click", () => App.setTheme(btn.dataset.themeValue));
  });

  // Goal
  els.goalSave.addEventListener("click", async () => {
    els.goalErr.textContent = "";
    const value = parseInt(els.goal.value, 10);
    if (!Number.isFinite(value) || value < 500 || value > 10000) {
      els.goalErr.textContent = "Enter a goal between 500 and 10,000 kcal.";
      return;
    }
    try { fill(await update({ daily_calorie_goal: value })); App.toast("Daily goal saved."); }
    catch (error) { els.goalErr.textContent = error.message; }
  });

  // Toggles
  [[els.alerts, "notify_goal_alerts"], [els.confirmSave, "notify_save_confirmations"]].forEach(([input, field]) => {
    input.addEventListener("change", async () => {
      try { await update({ [field]: input.checked }); }
      catch (error) { input.checked = !input.checked; App.toast("Could not save: " + error.message, "error"); }
    });
  });

  // Browser notifications
  function renderNotifState() {
    if (!("Notification" in window)) {
      els.notifBtn.disabled = true;
      els.notifStatus.textContent = "This browser does not support system notifications. Goal alerts still appear inside the app.";
      return;
    }
    const state = Notification.permission;
    if (state === "granted") { els.notifBtn.disabled = true; els.notifBtn.textContent = "Allowed"; els.notifStatus.textContent = "System notifications are allowed for goal alerts while this app is open."; }
    else if (state === "denied") { els.notifBtn.disabled = true; els.notifBtn.textContent = "Blocked"; els.notifStatus.textContent = "Notifications are blocked in your browser settings for this site. Goal alerts still appear inside the app."; }
  }
  els.notifBtn.addEventListener("click", async () => { await Notification.requestPermission(); renderNotifState(); });
  renderNotifState();

  // Data
  els.clear.addEventListener("click", async () => {
    const ok = await App.confirm({ title: "Clear meal history?", message: "All saved meals and their photos will be permanently deleted. Your profile and settings stay.", confirmText: "Delete all meals" });
    if (!ok) return;
    try { const r = await App.api("/api/meals?confirm=true", { method: "DELETE" }); App.toast(r.deleted + (r.deleted === 1 ? " meal deleted." : " meals deleted.")); }
    catch (error) { App.toast("Could not clear history: " + error.message, "error"); }
  });

  els.reset.addEventListener("click", async () => {
    const ok = await App.confirm({ title: "Reset all data?", message: "This deletes every meal and photo and resets your profile and settings. It cannot be undone.", confirmText: "Reset everything" });
    if (!ok) return;
    try {
      await App.api("/api/account/data?confirm=true", { method: "DELETE" });
      fill(await App.getSettings(true));
      App.toast("All data was reset.");
    } catch (error) { App.toast("Could not reset data: " + error.message, "error"); }
  });

  // About (live from /health)
  App.api("/health").then((h) => {
    els.about.replaceChildren();
    const m = h.model || {};
    [["Model", m.name ? m.name + " (" + m.pretrained + ")" : "Not loaded"],
     ["Model status", h.model && h.model.ready ? "Ready on " + m.device : "Not loaded" + (m.error ? ": " + m.error : "")],
     ["Database", h.database ? "Connected" : "Unavailable"],
     ["App version", h.version]].forEach(([k, v]) => els.about.append(App.el("dt", { text: k }), App.el("dd", { text: v })));
  }).catch(() => {});

  App.getSettings().then(fill).catch((error) => App.toast("Could not load settings: " + error.message, "error"));
})();
