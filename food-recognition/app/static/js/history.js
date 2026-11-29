/* Meal history: search, date filter, details, edit, delete. All data from /api/meals. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const PAGE = 20;

  const els = {
    q: $("f-q"), from: $("f-from"), to: $("f-to"), clear: $("f-clear"), filters: $("filters"),
    loading: $("list-loading"), error: $("list-error"), errorText: $("list-error-text"),
    empty: $("list-empty"), emptyTitle: $("empty-title"), emptyText: $("empty-text"), emptyCta: $("empty-cta"),
    list: $("meal-list"), count: $("list-count"), more: $("load-more"),
    dialog: $("meal-dialog"), mdTitle: $("md-title"), mdTime: $("md-time"), mdPhoto: $("md-photo"),
    mdCal: $("md-cal"), mdProtein: $("md-protein"), mdCarbs: $("md-carbs"), mdFat: $("md-fat"),
    mdAi: $("md-ai"), mdFood: $("md-food"), mdServing: $("md-serving"), mdError: $("md-error"),
    mdSave: $("md-save"), mdDelete: $("md-delete"), mdClose: $("md-close"),
  };

  let items = [];
  let total = 0;
  let foods = [];
  let current = null;       // meal open in the dialog
  let searchTimer = null;
  let requestSeq = 0;

  const filtersActive = () => Boolean(els.q.value.trim() || els.from.value || els.to.value);

  function query(offset) {
    const params = new URLSearchParams({ limit: PAGE, offset: offset, tz: App.tz });
    if (els.q.value.trim()) params.set("q", els.q.value.trim());
    if (els.from.value) params.set("date_from", els.from.value);
    if (els.to.value) params.set("date_to", els.to.value);
    return "/api/meals?" + params.toString();
  }

  async function load(reset) {
    const seq = ++requestSeq;
    if (reset) {
      items = [];
      els.list.replaceChildren();
      els.loading.hidden = false;
      els.empty.hidden = true;
      els.more.hidden = true;
    }
    els.error.hidden = true;
    els.more.disabled = true;
    try {
      const page = await App.api(query(items.length));
      if (seq !== requestSeq) return;
      items = items.concat(page.items);
      total = page.total;
    } catch (error) {
      if (seq !== requestSeq) return;
      els.loading.hidden = true;
      els.errorText.textContent = error.message;
      els.error.hidden = false;
      els.more.disabled = false;
      return;
    }
    els.loading.hidden = true;
    render();
  }

  function render() {
    els.list.replaceChildren();
    els.count.textContent = total ? total + (total === 1 ? " meal" : " meals") + (filtersActive() ? " match" : "") : "";
    els.empty.hidden = items.length > 0;
    if (!items.length) {
      if (filtersActive()) {
        els.emptyTitle.textContent = "No meals match these filters";
        els.emptyText.textContent = "Try a different name or widen the date range.";
        els.emptyCta.hidden = true;
      } else {
        els.emptyTitle.textContent = "No meals saved yet";
        els.emptyText.textContent = "Analyze a meal and save it. It will show up here.";
        els.emptyCta.hidden = false;
      }
    }
    items.forEach((meal) => els.list.append(row(meal)));
    els.more.hidden = items.length >= total;
    els.more.disabled = false;
  }

  function row(meal) {
    const open = () => openDialog(meal.id);
    return App.el("div", { class: "meal-row" }, [
      App.thumb(meal),
      App.el("div", {}, [
        App.el("div", { class: "meal-name" }, [meal.food_name, meal.user_corrected ? App.el("span", { class: "badge badge-warn", text: "Corrected" }) : null]),
        App.el("div", { class: "hint", text: App.dateTime(meal.created_at) }),
      ]),
      App.el("div", { class: "meal-nums" }, [
        App.el("span", {}, [App.el("b", { text: App.num(meal.calories) }), " kcal"]),
        App.el("span", {}, [App.el("b", { text: App.num(meal.protein_g, 1) }), " g protein"]),
        App.el("span", {}, [App.el("b", { text: App.num(meal.carbs_g, 1) }), " g carbs"]),
        App.el("span", {}, [App.el("b", { text: App.num(meal.fat_g, 1) }), " g fat"]),
        App.el("span", { class: "muted", text: App.num(meal.serving_weight_g, 0) + " g serving" }),
      ]),
      App.el("div", { class: "meal-actions" }, [
        App.el("button", { class: "btn btn-secondary btn-sm", type: "button", onclick: open, "aria-label": "View " + meal.food_name + " details" }, [App.icon("chevron-right"), "Details"]),
        App.el("button", { class: "btn btn-ghost btn-sm btn-icon", type: "button", onclick: () => remove(meal), "aria-label": "Delete " + meal.food_name }, [App.icon("trash-2")]),
      ]),
    ]);
  }

  // ---------------------------------------------------------------- dialog
  async function ensureFoods() {
    if (foods.length) return;
    foods = (await App.api("/api/foods")).foods;
    foods.forEach((f) => els.mdFood.append(App.el("option", { value: f.key, text: f.name })));
  }

  function fillDialog(meal) {
    current = meal;
    els.mdTitle.textContent = meal.food_name;
    els.mdTime.textContent = App.dateTime(meal.created_at);
    els.mdPhoto.replaceChildren();
    if (meal.image_url) els.mdPhoto.append(App.el("img", { src: meal.image_url, alt: meal.food_name + " photo" }));
    else els.mdPhoto.append(App.icon("utensils", "ic-lg"));
    els.mdCal.textContent = App.num(meal.calories);
    els.mdProtein.textContent = App.num(meal.protein_g, 1) + " g";
    els.mdCarbs.textContent = App.num(meal.carbs_g, 1) + " g";
    els.mdFat.textContent = App.num(meal.fat_g, 1) + " g";
    if (meal.predicted_food_key) {
      const guess = meal.predicted_food_key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      const score = meal.confidence !== null ? " (model score " + App.pct(meal.confidence) + ")" : "";
      els.mdAi.textContent = "AI suggestion: " + guess + score + ". " +
        (meal.user_corrected ? "You corrected it to " + meal.food_name + "." : "You confirmed it.") +
        " Nutrition values are estimates.";
    } else {
      els.mdAi.textContent = "Food chosen manually. Nutrition values are estimates.";
    }
    els.mdFood.value = meal.food_key;
    els.mdServing.value = meal.serving_weight_g;
    els.mdError.textContent = "";
  }

  async function openDialog(id) {
    try {
      await ensureFoods();
      fillDialog(await App.api("/api/meals/" + id));
      els.dialog.showModal();
    } catch (error) {
      App.toast(error.message, "error");
    }
  }

  async function saveChanges() {
    if (!current) return;
    const grams = parseFloat(els.mdServing.value);
    if (!Number.isFinite(grams)) { els.mdError.textContent = "Enter the serving weight in grams."; return; }
    els.mdSave.disabled = true;
    els.mdError.textContent = "";
    try {
      const updated = await App.api("/api/meals/" + current.id, { method: "PUT", json: { food_key: els.mdFood.value, serving_weight_g: grams } });
      const index = items.findIndex((m) => m.id === updated.id);
      if (index >= 0) items[index] = updated;
      fillDialog(updated);
      render();
      App.toast("Meal updated.");
    } catch (error) {
      els.mdError.textContent = error.message;
    } finally {
      els.mdSave.disabled = false;
    }
  }

  async function remove(meal) {
    const ok = await App.confirm({
      title: "Delete this meal?",
      message: meal.food_name + " (" + App.num(meal.calories) + " kcal) will be permanently removed, including its photo.",
      confirmText: "Delete meal",
    });
    if (!ok) return;
    try {
      await App.api("/api/meals/" + meal.id, { method: "DELETE" });
      items = items.filter((m) => m.id !== meal.id);
      total = Math.max(0, total - 1);
      if (els.dialog.open) els.dialog.close();
      render();
      App.toast("Meal deleted.");
      if (items.length < PAGE && items.length < total) load(false);
    } catch (error) {
      App.toast("Could not delete the meal: " + error.message, "error");
    }
  }

  els.mdSave.addEventListener("click", saveChanges);
  els.mdDelete.addEventListener("click", () => current && remove(current));
  els.mdClose.addEventListener("click", () => els.dialog.close());
  els.dialog.addEventListener("click", (e) => { if (e.target === els.dialog) els.dialog.close(); });

  // ---------------------------------------------------------------- filters
  els.filters.addEventListener("submit", (e) => e.preventDefault());
  els.q.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => load(true), 250); });
  [els.from, els.to].forEach((input) => input.addEventListener("change", () => {
    if (els.from.value && els.to.value && els.from.value > els.to.value) {
      App.toast("The start date must not be after the end date.", "warn");
      return;
    }
    load(true);
  }));
  els.clear.addEventListener("click", () => { els.q.value = ""; els.from.value = ""; els.to.value = ""; load(true); });
  els.more.addEventListener("click", () => load(false));

  load(true);
})();
