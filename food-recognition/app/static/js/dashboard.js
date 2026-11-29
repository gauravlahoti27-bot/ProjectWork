/* Dashboard: every number is rendered from GET /api/dashboard (saved meals only). */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  let data = null;
  const charts = {};

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function baseOptions() {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 500 },
      plugins: { legend: { labels: { color: css("--ink-2"), usePointStyle: true, boxWidth: 8 } } },
      scales: {
        x: { ticks: { color: css("--ink-2") }, grid: { display: false }, border: { color: css("--line-strong") } },
        y: { beginAtZero: true, ticks: { color: css("--ink-2"), precision: 0 }, grid: { color: css("--line") }, border: { display: false } },
      },
    };
  }

  function draw(id, config) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart($(id), config);
  }

  function renderCharts() {
    if (!data || typeof Chart === "undefined") return;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    const labels = data.week.map((d) => d.label);

    // Calories per day (bars) with the daily goal as a reference line
    const calOptions = baseOptions();
    calOptions.plugins.tooltip = { callbacks: { label: (c) => c.dataset.label + ": " + App.num(c.parsed.y) + " kcal" } };
    draw("chart-calories", {
      type: "bar",
      data: {
        labels,
        datasets: [
          { label: "Calories", data: data.week.map((d) => d.calories), backgroundColor: css("--kcal"), borderRadius: 6, maxBarThickness: 38, order: 2 },
          { type: "line", label: "Daily goal", data: data.week.map(() => data.daily_calorie_goal), borderColor: css("--ink-3"),
            borderDash: [6, 5], borderWidth: 2, pointRadius: 0, order: 1 },
        ],
      },
      options: calOptions,
    });

    // Macros per day (grams)
    const macroOptions = baseOptions();
    macroOptions.plugins.tooltip = { callbacks: { label: (c) => c.dataset.label + ": " + App.num(c.parsed.y, 1) + " g" } };
    const line = (label, key, color) => ({ label, data: data.week.map((d) => d[key]), borderColor: color, backgroundColor: color, tension: 0.3, pointRadius: 3, borderWidth: 2.5 });
    draw("chart-macros", {
      type: "line",
      data: { labels, datasets: [line("Protein", "protein_g", css("--protein")), line("Carbs", "carbs_g", css("--carbs")), line("Fat", "fat_g", css("--fat"))] },
      options: macroOptions,
    });

    // Today's macro split (grams)
    const t = data.today;
    const hasToday = t.protein_g + t.carbs_g + t.fat_g > 0;
    $("today-empty").hidden = hasToday;
    $("today-chart-box").hidden = !hasToday;
    if (hasToday) {
      draw("chart-today", {
        type: "doughnut",
        data: {
          labels: ["Protein", "Carbs", "Fat"],
          datasets: [{ data: [t.protein_g, t.carbs_g, t.fat_g], backgroundColor: [css("--protein"), css("--carbs"), css("--fat")], borderColor: css("--surface"), borderWidth: 3 }],
        },
        options: {
          responsive: true, maintainAspectRatio: false, cutout: "62%",
          plugins: {
            legend: { position: "bottom", labels: { color: css("--ink-2"), usePointStyle: true, boxWidth: 8 } },
            tooltip: { callbacks: { label: (c) => c.label + ": " + App.num(c.parsed, 1) + " g" } },
          },
        },
      });
    } else if (charts["chart-today"]) { charts["chart-today"].destroy(); delete charts["chart-today"]; }
  }

  function renderStats() {
    $("s-total").textContent = App.num(data.total_meals);
    $("s-cal").textContent = App.num(data.today.calories);
    $("s-protein").textContent = App.num(data.today.protein_g, 1);
    $("s-carbs").textContent = App.num(data.today.carbs_g, 1);
    $("s-fat").textContent = App.num(data.today.fat_g, 1);

    const goal = data.daily_calorie_goal;
    const ratio = goal > 0 ? data.today.calories / goal : 0;
    $("goal-fill").style.width = Math.min(100, Math.round(ratio * 100)) + "%";
    $("goal-bar").classList.toggle("over", ratio > 1);
    $("goal-text").textContent = ratio > 1
      ? App.num(data.today.calories - goal) + " kcal over your " + App.num(goal) + " kcal goal"
      : App.num(Math.round(ratio * 100)) + "% of your " + App.num(goal) + " kcal goal";
  }

  function renderWeek() {
    const w = data.weekly_summary;
    const rows = [
      ["Meals", App.num(w.meals)],
      ["Days with meals", w.days_logged + " of 7"],
      ["Total calories", App.num(w.total.calories) + " kcal"],
      ["Average per day", App.num(w.average_per_day.calories) + " kcal"],
      ["Average protein / day", App.num(w.average_per_day.protein_g, 1) + " g"],
      ["Average carbs / day", App.num(w.average_per_day.carbs_g, 1) + " g"],
      ["Average fat / day", App.num(w.average_per_day.fat_g, 1) + " g"],
      ["Highest day", w.highest_day ? w.highest_day.label + ", " + App.num(w.highest_day.calories) + " kcal" : "None"],
    ];
    const dl = $("week-summary");
    dl.replaceChildren();
    rows.forEach(([k, v]) => dl.append(App.el("dt", { text: k }), App.el("dd", { text: v })));
  }

  function renderTopFoods() {
    const ul = $("top-foods");
    ul.replaceChildren();
    data.top_foods.forEach((food, index) => {
      ul.append(App.el("li", {}, [
        App.el("span", { text: food.food_name }),
        App.el("span", { class: index === 0 ? "badge" : "chip", text: food.count + (food.count === 1 ? " meal" : " meals") }),
      ]));
    });
  }

  function renderRecent() {
    const host = $("recent-meals");
    host.replaceChildren();
    data.recent_meals.forEach((meal) => {
      host.append(App.el("div", { class: "meal-row", style: "grid-template-columns:64px 1fr auto" }, [
        App.thumb(meal),
        App.el("div", {}, [
          App.el("div", { class: "meal-name", text: meal.food_name }),
          App.el("div", { class: "hint", text: App.dateTime(meal.created_at) + " · " + App.num(meal.serving_weight_g, 0) + " g" }),
        ]),
        App.el("div", { class: "meal-nums" }, [App.el("span", {}, [App.el("b", { text: App.num(meal.calories) }), " kcal"])]),
      ]));
    });
  }

  async function load() {
    try {
      data = await App.api("/api/dashboard?tz=" + encodeURIComponent(App.tz));
    } catch (error) {
      $("dash-error-text").textContent = error.message;
      $("dash-error").hidden = false;
      return;
    }
    if (data.total_meals === 0) {
      $("dash-empty").hidden = false;
      return;
    }
    $("dash-body").hidden = false;
    renderStats();
    renderWeek();
    renderTopFoods();
    renderRecent();
    renderCharts();
  }

  document.addEventListener("themechange", renderCharts);
  load();
})();
