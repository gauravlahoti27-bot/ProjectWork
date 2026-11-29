/* Analyzer page: upload, analyze with the real backend, correct, scale, save. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const MAX_MB = parseFloat(document.body.dataset.maxUploadMb || "8");
  const ALLOWED = ["image/jpeg", "image/png", "image/webp"];
  const PRESETS = [50, 100, 150, 200, 250, 300];

  const els = {
    dropzone: $("dropzone"), fileInput: $("file-input"), previewWrap: $("preview-wrap"),
    previewBox: $("preview-box"), previewImg: $("preview-img"), scanline: $("scanline"),
    analyzeBtn: $("analyze-btn"), replaceBtn: $("replace-btn"), removeBtn: $("remove-btn"),
    uploadError: $("upload-error"),
    empty: $("result-empty"), loading: $("result-loading"), error: $("result-error"),
    errorTitle: $("error-title"), errorText: $("error-text"), body: $("result-body"),
    banner: $("result-banner"), message: $("result-message"), badge: $("ai-badge"),
    predictions: $("predictions"), foodSelect: $("food-select"), serving: $("serving-input"),
    presets: $("serving-presets"), servingError: $("serving-error"),
    nCal: $("n-cal"), nProtein: $("n-protein"), nCarbs: $("n-carbs"), nFat: $("n-fat"),
    caption: $("nutrition-caption"), note: $("nutrition-note"),
    saveBtn: $("save-btn"), historyLink: $("history-link"), anotherBtn: $("another-btn"),
  };

  let file = null;
  let objectUrl = null;
  let analysis = null;       // last /api/analyze response
  let foods = [];            // /api/foods
  let basisG = 100;
  let saved = false;
  let estimateTimer = null;
  let estimateSeq = 0;

  // ---------------------------------------------------------------- upload
  function showUploadError(message) { els.uploadError.textContent = message || ""; }

  function validate(candidate) {
    if (!ALLOWED.includes(candidate.type)) return "Unsupported file type. Please choose a JPG, PNG or WebP image.";
    if (candidate.size === 0) return "That file is empty.";
    if (candidate.size > MAX_MB * 1024 * 1024) return "That image is larger than " + MAX_MB + " MB. Please choose a smaller one.";
    return null;
  }

  function setFile(candidate) {
    showUploadError("");
    const problem = validate(candidate);
    if (problem) { showUploadError(problem); return; }
    file = candidate;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(candidate);
    els.previewImg.src = objectUrl;
    els.dropzone.hidden = true;
    els.previewWrap.hidden = false;
    resetResult();
  }

  function clearFile() {
    file = null;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    els.previewImg.removeAttribute("src");
    els.fileInput.value = "";
    els.previewWrap.hidden = true;
    els.dropzone.hidden = false;
    showUploadError("");
    resetResult();
  }

  els.dropzone.addEventListener("click", () => els.fileInput.click());
  els.dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); els.fileInput.click(); }
  });
  ["dragenter", "dragover"].forEach((type) => els.dropzone.addEventListener(type, (e) => {
    e.preventDefault(); els.dropzone.classList.add("dragover");
  }));
  ["dragleave", "drop"].forEach((type) => els.dropzone.addEventListener(type, (e) => {
    e.preventDefault(); els.dropzone.classList.remove("dragover");
  }));
  els.dropzone.addEventListener("drop", (e) => {
    const dropped = e.dataTransfer && e.dataTransfer.files;
    if (dropped && dropped.length) setFile(dropped[0]);
  });
  els.fileInput.addEventListener("change", () => { if (els.fileInput.files[0]) setFile(els.fileInput.files[0]); });
  els.replaceBtn.addEventListener("click", () => els.fileInput.click());
  els.removeBtn.addEventListener("click", clearFile);

  // ---------------------------------------------------------------- result panel states
  function show(panel) {
    ["empty", "loading", "error", "body"].forEach((name) => { els[name].hidden = name !== panel; });
    els.badge.hidden = panel !== "body";
  }

  function resetResult() {
    analysis = null;
    saved = false;
    show("empty");
  }

  function showError(title, text) {
    els.errorTitle.textContent = title;
    els.errorText.textContent = text;
    show("error");
  }

  // ---------------------------------------------------------------- analyze
  async function analyze() {
    if (!file) { showUploadError("Choose a photo first."); return; }
    setBusy(true);
    show("loading");
    try {
      const form = new FormData();
      form.append("file", file);
      analysis = await App.api("/api/analyze", { method: "POST", body: form });
      saved = false;
      renderResult();
    } catch (error) {
      showError("Could not analyze this photo", error.message);
    } finally {
      setBusy(false);
    }
  }

  function setBusy(busy) {
    els.analyzeBtn.disabled = busy;
    els.analyzeBtn.setAttribute("aria-busy", String(busy));
    els.analyzeBtn.querySelector(".btn-label").textContent = busy ? "Analyzing" : "Analyze food";
    els.analyzeBtn.firstElementChild.replaceWith(busy ? App.el("span", { class: "spinner" }) : App.icon("scan-search"));
    els.replaceBtn.disabled = busy;
    els.removeBtn.disabled = busy;
    els.scanline.hidden = !busy;
    els.previewBox.classList.toggle("busy", busy);
  }

  els.analyzeBtn.addEventListener("click", analyze);

  // ---------------------------------------------------------------- render
  function renderResult() {
    basisG = analysis.nutrition_basis_g;
    els.message.textContent = analysis.message;
    els.banner.className = "banner" + (!analysis.supported ? " banner-danger" : analysis.low_confidence ? " banner-warn" : "");
    els.banner.replaceChild(App.icon(analysis.supported && !analysis.low_confidence ? "info" : "triangle-alert"), els.banner.firstElementChild);

    // Top-3 predictions (clickable: choose that food)
    els.predictions.replaceChildren();
    analysis.predictions.forEach((p, index) => {
      const row = App.el("button", { type: "button", class: "prediction", "data-food": p.food_key, "aria-pressed": "false" }, [
        App.el("span", { class: "name", text: (index + 1) + ". " + p.food_name }),
        App.el("span", { class: "pct", text: App.pct(p.score) }),
        App.el("span", { class: "bar" }, [App.el("i", { style: "width:" + Math.max(2, Math.round(p.score * 100)) + "%" })]),
      ]);
      row.addEventListener("click", () => selectFood(p.food_key));
      els.predictions.append(row);
    });

    // Food list for manual correction
    els.foodSelect.replaceChildren();
    if (!analysis.supported) els.foodSelect.append(App.el("option", { value: "", text: "Choose a food" }));
    foods.forEach((food) => els.foodSelect.append(App.el("option", { value: food.key, text: food.name })));

    // Serving presets
    els.presets.replaceChildren();
    PRESETS.forEach((grams) => {
      const chip = App.el("button", { type: "button", class: "chip", "data-grams": grams, "aria-pressed": "false", text: grams + " g" });
      chip.addEventListener("click", () => { els.serving.value = grams; syncPresets(); scheduleEstimate(); });
      els.presets.append(chip);
    });

    els.serving.value = basisG;
    els.saveBtn.disabled = false;
    els.saveBtn.querySelector("span").textContent = "Save meal";
    els.historyLink.hidden = true;
    els.anotherBtn.hidden = true;
    show("body");

    if (analysis.supported) selectFood(analysis.predictions[0].food_key);
    else { els.foodSelect.value = ""; clearNutrition(); }
    syncPresets();
  }

  function selectFood(key) {
    els.foodSelect.value = key;
    els.predictions.querySelectorAll(".prediction").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.food === key));
    });
    scheduleEstimate();
  }

  function syncPresets() {
    const value = parseFloat(els.serving.value);
    els.presets.querySelectorAll(".chip").forEach((chip) => {
      chip.setAttribute("aria-pressed", String(parseFloat(chip.dataset.grams) === value));
    });
  }

  function clearNutrition() {
    els.nCal.textContent = "0";
    els.nProtein.textContent = els.nCarbs.textContent = els.nFat.textContent = "0 g";
    els.caption.textContent = "Choose a food to see an estimate.";
    els.note.textContent = "";
    els.saveBtn.disabled = true;
  }

  // ---------------------------------------------------------------- nutrition estimate (server-side scaling)
  function scheduleEstimate() {
    clearTimeout(estimateTimer);
    estimateTimer = setTimeout(updateEstimate, 150);
  }

  async function updateEstimate() {
    const key = els.foodSelect.value;
    const grams = parseFloat(els.serving.value);
    els.servingError.textContent = "";
    els.serving.removeAttribute("aria-invalid");
    if (!key) { clearNutrition(); return; }
    if (!Number.isFinite(grams)) {
      els.servingError.textContent = "Enter the serving weight in grams.";
      els.serving.setAttribute("aria-invalid", "true");
      els.saveBtn.disabled = true;
      return;
    }
    const seq = ++estimateSeq;
    try {
      const n = await App.api("/api/nutrition?food=" + encodeURIComponent(key) + "&grams=" + encodeURIComponent(grams));
      if (seq !== estimateSeq) return;  // a newer request superseded this one
      els.nCal.textContent = App.num(n.calories, 0);
      els.nProtein.textContent = App.num(n.protein_g, 1) + " g";
      els.nCarbs.textContent = App.num(n.carbs_g, 1) + " g";
      els.nFat.textContent = App.num(n.fat_g, 1) + " g";
      els.caption.textContent = "Estimated nutrition for " + App.num(n.serving_weight_g, 1) + " g of " + n.food_name;
      els.note.textContent = "Estimate scaled from reference values per " + App.num(basisG) + " g. Your real portion and recipe will differ.";
      els.saveBtn.disabled = saved;
    } catch (error) {
      if (seq !== estimateSeq) return;
      els.servingError.textContent = error.message;
      els.serving.setAttribute("aria-invalid", "true");
      els.saveBtn.disabled = true;
    }
  }

  els.foodSelect.addEventListener("change", () => selectFood(els.foodSelect.value));
  els.serving.addEventListener("input", () => { syncPresets(); scheduleEstimate(); });

  // ---------------------------------------------------------------- save
  async function saveMeal() {
    const key = els.foodSelect.value;
    const grams = parseFloat(els.serving.value);
    if (!analysis || !key || !Number.isFinite(grams)) return;
    els.saveBtn.disabled = true;
    els.saveBtn.setAttribute("aria-busy", "true");
    try {
      const top = analysis.supported ? analysis.predictions[0] : null;
      const result = await App.api("/api/meals?tz=" + encodeURIComponent(App.tz), {
        method: "POST",
        json: {
          food_key: key,
          serving_weight_g: grams,
          predicted_food_key: top ? top.food_key : null,
          confidence: top ? top.score : null,
          image_token: analysis.image_token,
        },
      });
      saved = true;
      els.saveBtn.querySelector("span").textContent = "Saved";
      els.historyLink.hidden = false;
      els.anotherBtn.hidden = false;
      const settings = await App.getSettings().catch(() => ({}));
      if (settings.notify_save_confirmations !== false) {
        App.toast(result.meal.food_name + " saved: " + App.num(result.meal.calories) + " kcal.");
      }
      App.notifyGoal(result, settings);
    } catch (error) {
      els.saveBtn.disabled = false;
      App.toast("Could not save the meal: " + error.message, "error");
    } finally {
      els.saveBtn.removeAttribute("aria-busy");
    }
  }

  els.saveBtn.addEventListener("click", saveMeal);
  els.anotherBtn.addEventListener("click", clearFile);

  // ---------------------------------------------------------------- init
  App.api("/api/foods").then((data) => { foods = data.foods; basisG = data.basis_g; })
    .catch((error) => showUploadError("Could not load the food list: " + error.message));
})();
