import { describe, expect, it } from "vitest";
import { detectConsumptionAnomaly } from "../../server/services/anomaly";
import { forecastDemand, MIN_HISTORY_DAYS } from "../../server/services/forecast-math";
import { toCsv } from "../../server/services/reports";
import { assessRisk } from "../../server/services/stockout";
import { computeMetrics, gradeFor } from "../../server/services/suppliers";
import { detectIntents, deterministicAnswer } from "../../server/services/copilot";
import { loadEnv } from "../../server/config/env";

const weekly = (days: number, base = 100) => Array.from({ length: days }, (_, i) => Math.round(base * [1, 1.1, 1.1, 1.05, 1, 0.7, 0.6][i % 7]));

describe("demand forecasting", () => {
  it("refuses to forecast with too little history", () => {
    const r = forecastDemand(weekly(20), 30);
    expect(r.sufficient).toBe(false);
    expect(r.points).toHaveLength(0);
    expect(r.note).toMatch(/not enough history/i);
    expect(forecastDemand(weekly(MIN_HISTORY_DAYS - 1), 7).sufficient).toBe(false);
  });
  it("refuses to forecast near-zero sporadic demand", () => {
    expect(forecastDemand(Array(100).fill(0), 30).sufficient).toBe(false);
  });
  it("forecasts a stable weekly pattern accurately and with ordered intervals", () => {
    const r = forecastDemand(weekly(120), 14);
    expect(r.sufficient).toBe(true);
    expect(r.points).toHaveLength(14);
    expect(r.backtestAccuracy).toBeGreaterThan(0.9);
    const avg = r.points.reduce((s, p) => s + p.yhat, 0) / 14;
    expect(avg).toBeGreaterThan(80);
    expect(avg).toBeLessThan(110);
    for (const p of r.points) { expect(p.lo).toBeLessThanOrEqual(p.yhat); expect(p.hi).toBeGreaterThanOrEqual(p.yhat); expect(p.lo).toBeGreaterThanOrEqual(0); }
  });
  it("uses the non-seasonal model when history is short, and picks seasonal when it helps", () => {
    expect(forecastDemand(weekly(60), 7).method).toBe("weighted-moving-average");
    expect(["holt-winters-weekly", "weighted-moving-average"]).toContain(forecastDemand(weekly(150), 7).method);
  });
});

describe("stock-out risk score", () => {
  const base = { available: 100, incoming: 0, daily: 10, cv: 0, leadTime: 5, safetyDays: 2 };
  it("is critical when stock runs out before a new order could arrive", () => {
    const r = assessRisk({ ...base, available: 30 }); // 3 days of cover < 5-day lead time
    expect(r.level).toBe("CRITICAL");
    expect(r.daysRemaining).toBe(3);
    expect(r.explanation).toMatch(/run out before/);
  });
  it("is elevated inside lead time + review buffer, normal with ample cover", () => {
    expect(assessRisk({ ...base, available: 80 }).level).toBe("ELEVATED"); // 8 days
    expect(assessRisk({ ...base, available: 1000 }).level).toBe("NORMAL");
  });
  it("counts confirmed incoming stock and volatility", () => {
    const without = assessRisk({ ...base, available: 30 });
    const withIncoming = assessRisk({ ...base, available: 30, incoming: 200 });
    expect(withIncoming.score).toBeLessThan(without.score);
    expect(assessRisk({ ...base, available: 80, cv: 1 }).score).toBeGreaterThan(assessRisk({ ...base, available: 80, cv: 0 }).score);
  });
  it("does not invent a risk when there is no consumption", () => {
    const r = assessRisk({ ...base, daily: 0 });
    expect(r.level).toBe("NORMAL");
    expect(r.daysRemaining).toBeNull();
  });
  it("score is monotone: less cover never lowers the score", () => {
    let prev = -1;
    for (const avail of [2000, 800, 400, 200, 120, 80, 40, 10, 0]) { const s = assessRisk({ ...base, available: avail }).score; expect(s).toBeGreaterThanOrEqual(prev); prev = s; }
  });
});

describe("anomaly detection", () => {
  const steady = () => Array.from({ length: 30 }, (_, i) => 100 + (i % 2 ? 4 : -4));
  it("flags a sustained spike and reports baseline, deviation and method inputs", () => {
    const hit = detectConsumptionAnomaly([...steady(), 190, 200, 210])!;
    expect(hit.kind).toBe("consumption_spike");
    expect(hit.severity).toBe("HIGH");
    expect(hit.deviationPct).toBeGreaterThan(80);
    expect(hit.baseline).toBeCloseTo(100, 0);
  });
  it("flags an unusual drop but at lower severity", () => {
    expect(detectConsumptionAnomaly([...steady(), 40, 35, 38])!.kind).toBe("consumption_drop");
  });
  it("ignores normal variation and tiny baselines", () => {
    expect(detectConsumptionAnomaly([...steady(), 104, 98, 107])).toBeNull();
    expect(detectConsumptionAnomaly([...Array(30).fill(0.2), 5, 5, 5])).toBeNull();
    expect(detectConsumptionAnomaly(steady())).toBeNull(); // not enough points
  });
});

describe("supplier metrics (calculated from deliveries)", () => {
  const d = (ordered: number, expected: number, delivered: number | null, oq = 100, rq = 100, ret = 0) => ({
    createdAt: new Date(2026, 0, 1 + ordered), expectedDate: new Date(2026, 0, 1 + expected), deliveredDate: delivered === null ? null : new Date(2026, 0, 1 + delivered), orderedQty: oq, receivedQty: rq, returnedQty: ret,
  });
  it("computes on-time, delay, lead time, fulfilment and returns", () => {
    const m = computeMetrics([d(0, 5, 5), d(0, 5, 4), d(0, 5, 8), d(0, 5, 5, 100, 90, 9)]);
    expect(m.deliveries).toBe(4);
    expect(m.onTimeRate).toBe(75);
    expect(m.avgDelayDays).toBe(0.8);
    expect(m.avgLeadTimeDays).toBe(5.5);
    expect(m.fulfilmentRate).toBe(97.5);
    expect(m.reliability).toBe(0.6 * 75 + 0.4 * 97.5);
  });
  it("returns nulls, not invented numbers, when there is no history", () => {
    const m = computeMetrics([d(0, 5, null)]);
    expect(m.deliveries).toBe(0);
    expect(m.onTimeRate).toBeNull();
    expect(m.grade).toBeNull();
  });
  it("grades by documented thresholds", () => {
    expect([98, 93, 86, 70].map(gradeFor)).toEqual(["A+", "A", "B", "C"]);
  });
});

describe("report CSV export", () => {
  it("escapes quotes/commas and neutralises spreadsheet formulas", () => {
    const csv = toCsv({ title: "t", columns: ["a", "b"], rows: [["=HYPERLINK(\"x\")", "has, comma"], [null, 5]], generatedAt: "", filters: {} });
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('"has, comma"');
    expect(csv.split("\r\n")[2]).toBe(",5");
  });
});

describe("environment and copilot helpers", () => {
  it("validates configuration and treats empty values as unset", () => {
    expect(() => loadEnv({ NODE_ENV: "production", DATABASE_URL: "postgresql://x/y" } as any)).toThrow(/SESSION_SECRET/);
    const e = loadEnv({ NODE_ENV: "development", DATABASE_URL: "postgresql://x/y", GEMINI_API_KEY: "", GEMINI_MODEL: "" } as any);
    expect(e.geminiEnabled).toBe(false);
    expect(e.CURRENCY_CODE).toBe("INR");
    expect(loadEnv({ DATABASE_URL: "postgresql://x/y", CORS_ORIGINS: "*, https://a.example" } as any).corsOrigins).toEqual(["https://a.example"]);
  });
  it("detects intents and falls back to the active tab", () => {
    expect(detectIntents("which batches expire soon?")).toContain("expiry");
    expect(detectIntents("which supplier is most reliable")).toContain("supplier");
    expect(detectIntents("hello", "ai-anomaly-detection")).toEqual(["anomaly"]);
  });
  it("deterministic answers are labelled and never claim to be AI", () => {
    const env = loadEnv({ DATABASE_URL: "postgresql://x/y" } as any);
    const a = deterministicAnswer(env, { asOf: "2026-01-01T00:00:00Z", summary: { totalProducts: 3, totalUnits: 10, inventoryValue: 100 } }, ["inventory"], [], "AI is not configured");
    expect(a.limitations[0]).toMatch(/not configured/);
    expect(a.explanation).toMatch(/without a language model/);
  });
});
