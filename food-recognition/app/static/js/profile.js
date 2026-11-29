/* Profile page: name, email and optional photo, stored via /api/profile. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const els = {
    form: $("profile-form"), name: $("p-name"), email: $("p-email"), nameErr: $("p-name-err"), emailErr: $("p-email-err"),
    save: $("p-save"), avatar: $("p-avatar"), upload: $("av-upload"), remove: $("av-remove"), input: $("av-input"),
    avError: $("av-error"), meals: $("p-meals"), since: $("p-since"),
  };
  const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

  function initials(name) {
    const parts = (name || "").trim().split(/\s+/).filter(Boolean);
    return parts.length ? (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() : "";
  }

  function render(profile) {
    els.name.value = profile.full_name || "";
    els.email.value = profile.email || "";
    els.meals.textContent = App.num(profile.total_meals);
    els.since.textContent = new Date(profile.member_since).toLocaleDateString(undefined, { dateStyle: "medium" });
    els.avatar.replaceChildren();
    if (profile.avatar_url) els.avatar.append(App.el("img", { src: profile.avatar_url + "?t=" + Date.now(), alt: "" }));
    else if (initials(profile.full_name)) els.avatar.textContent = initials(profile.full_name);
    else els.avatar.append(App.icon("user", "ic-lg"));
    els.remove.hidden = !profile.avatar_url;
  }

  function clearErrors() {
    els.nameErr.textContent = els.emailErr.textContent = els.avError.textContent = "";
    els.name.removeAttribute("aria-invalid");
    els.email.removeAttribute("aria-invalid");
  }

  els.form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearErrors();
    els.save.disabled = true;
    try {
      render(await App.api("/api/profile", { method: "PUT", json: { full_name: els.name.value, email: els.email.value } }));
      App.toast("Profile saved.");
    } catch (error) {
      const field = /^(email|full_name):/.exec(error.message);
      if (field && field[1] === "email") { els.emailErr.textContent = error.message.replace(/^email:\s*/, ""); els.email.setAttribute("aria-invalid", "true"); els.email.focus(); }
      else if (field) { els.nameErr.textContent = error.message.replace(/^full_name:\s*/, ""); els.name.setAttribute("aria-invalid", "true"); els.name.focus(); }
      else App.toast("Could not save the profile: " + error.message, "error");
    } finally {
      els.save.disabled = false;
    }
  });

  els.upload.addEventListener("click", () => els.input.click());
  els.input.addEventListener("change", async () => {
    const file = els.input.files[0];
    els.input.value = "";
    if (!file) return;
    clearErrors();
    if (!ALLOWED.includes(file.type)) { els.avError.textContent = "Please choose a JPG, PNG or WebP image."; return; }
    if (file.size > 4 * 1024 * 1024) { els.avError.textContent = "Profile photos can be up to 4 MB."; return; }
    els.upload.disabled = true;
    try {
      const form = new FormData();
      form.append("file", file);
      render(await App.api("/api/profile/avatar", { method: "POST", body: form }));
      App.toast("Profile photo updated.");
    } catch (error) {
      els.avError.textContent = error.message;
    } finally {
      els.upload.disabled = false;
    }
  });

  els.remove.addEventListener("click", async () => {
    try {
      render(await App.api("/api/profile/avatar", { method: "DELETE" }));
      App.toast("Profile photo removed.");
    } catch (error) {
      App.toast(error.message, "error");
    }
  });

  App.api("/api/profile").then(render).catch((error) => App.toast("Could not load the profile: " + error.message, "error"));
})();
