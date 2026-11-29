import type { Db } from "../db";
import { DAY, addDays, isoDay } from "../utils/dates";
import { mean, n, round } from "../utils/num";
import { aggregateByProduct, availableStock, consumptionSeries, incomingStock, key, trimLeadingZeros } from "./consumption";
import { forecastDemand, MIN_HISTORY_DAYS, MODEL_VERSION } from "./forecast-math";
import { audit } from "./audit";
import { assertCan, scopeFacilities, type AuthUser } from "./permissions";
import { notFound } from "../utils/http";

export const HORIZONS = [7, 14, 30, 90] as const;
const HISTORY_DAYS = 180;

/** Generate and store a forecast for one product over the facilities the user selected (or may see). */
export async function generateForecast(db: Db, user: AuthUser, p: { productId: string; facilityId?: string | null; horizonDays: number }) {
  assertCan(user, "analytics:run");
  const facilityIds = scopeFacilities(user, p.facilityId);
  const product = await db.product.findUnique({ where: { id: p.productId } });
  if (!product) throw notFound("Product not found");
  const { series, start, end } = await consumptionSeries(db, { facilityIds, productId: p.productId, days: HISTORY_DAYS });
  const daily = trimLeadingZeros(aggregateByProduct(series, HISTORY_DAYS).get(p.productId) ?? []);
  const result = forecastDemand(daily, p.horizonDays);
  const histDaily = daily.length ? mean(daily.slice(-p.horizonDays)) : 0;
  const startDay = new Date(end.getTime() - daily.length * DAY);
  const points = result.points.map((pt, i) => ({ date: isoDay(addDays(end, i)), yhat: round(pt.yhat, 1), lo: round(pt.lo, 1), hi: round(pt.hi, 1) }));
  const row = await db.demandForecast.create({
    data: {
      productId: p.productId, facilityId: p.facilityId ?? null, horizonDays: p.horizonDays,
      method: result.method, modelVersion: MODEL_VERSION, historyStart: daily.length ? startDay : start, historyEnd: end, historyDays: daily.length,
      historicalDaily: round(histDaily, 2), predictedTotal: round(points.reduce((s, x) => s + x.yhat, 0), 1),
      confidence: result.backtestAccuracy === null ? null : round(result.backtestAccuracy, 3),
      sufficientData: result.sufficient, note: result.note ?? null, series: points, generatedById: user.id,
    },
  });
  await db.aIAnalysisHistory.create({ data: { kind: "forecast", userId: user.id, scope: { productId: p.productId, facilityId: p.facilityId ?? null, horizonDays: p.horizonDays }, modelVersion: MODEL_VERSION, summary: result.sufficient ? `${result.method}; backtest accuracy ${round((result.backtestAccuracy ?? 0) * 100, 0)}%` : result.note ?? "insufficient data" } });
  await audit(db, { userId: user.id, action: "analytics.forecast_generated", entityType: "DemandForecast", entityId: row.id, facilityId: p.facilityId ?? null });
  return row;
}

export async function generateAllForecasts(db: Db, user: AuthUser, p: { facilityId?: string | null; horizonDays: number }) {
  assertCan(user, "analytics:run");
  const products = await db.product.findMany({ where: { archived: false }, select: { id: true } });
  let created = 0;
  for (const pr of products) { await generateForecast(db, user, { productId: pr.id, facilityId: p.facilityId, horizonDays: p.horizonDays }); created++; }
  return { created };
}

/** Latest stored forecast per product for the chosen scope and horizon, enriched for the table. */
export async function listForecasts(db: Db, user: AuthUser, q: { facilityId?: string | null; horizonDays: number; categoryId?: string; search?: string }) {
  assertCan(user, "analytics:run");
  const facilityIds = scopeFacilities(user, q.facilityId);
  const products = await db.product.findMany({
    where: { archived: false, ...(q.categoryId ? { categoryId: q.categoryId } : {}), ...(q.search ? { OR: [{ name: { contains: q.search, mode: "insensitive" } }, { sku: { contains: q.search, mode: "insensitive" } }] } : {}) },
    include: { category: true }, orderBy: { name: "asc" },
  });
  const latest = await db.demandForecast.findMany({
    where: { productId: { in: products.map((x) => x.id) }, horizonDays: q.horizonDays, facilityId: q.facilityId ?? null },
    orderBy: { generatedAt: "desc" },
  });
  const byProduct = new Map<string, (typeof latest)[number]>();
  for (const f of latest) if (!byProduct.has(f.productId)) byProduct.set(f.productId, f);
  const stock = await availableStock(db, facilityIds);
  const incoming = await incomingStock(db, facilityIds, ["APPROVED", "PARTIALLY_RECEIVED"]);
  const sum = (m: Map<string, number>, pid: string) => facilityIds.reduce((s, fid) => s + (m.get(key(pid, fid)) ?? 0), 0);
  const rows = products.map((pr) => {
    const f = byProduct.get(pr.id);
    const histTotal = f ? f.historicalDaily * f.horizonDays : null;
    const available = sum(stock, pr.id) + sum(incoming, pr.id);
    return {
      productId: pr.id, forecastId: f?.id ?? null, sku: pr.sku, name: pr.name, category: pr.category.name, unit: pr.unit, unitCost: n(pr.unitCost),
      generatedAt: f?.generatedAt ?? null, sufficientData: f?.sufficientData ?? null, note: f?.note ?? (f ? null : "No forecast generated yet"),
      method: f?.method ?? null, historyDays: f?.historyDays ?? 0,
      historicalTotal: histTotal === null ? null : round(histTotal, 0),
      forecastTotal: f?.sufficientData ? round(f.predictedTotal, 0) : null,
      variancePct: f?.sufficientData && histTotal ? round(((f.predictedTotal - histTotal) / histTotal) * 100, 1) : null,
      backtestAccuracy: f?.confidence ?? null,
      availableIncludingIncoming: available,
      shortfall: f?.sufficientData ? Math.max(0, Math.round(f.predictedTotal - available)) : null,
      canProcure: Boolean(f?.sufficientData && f.predictedTotal > available),
    };
  });
  const withData = rows.filter((r) => r.forecastTotal !== null);
  const accuracies = withData.map((r) => r.backtestAccuracy).filter((x): x is number => x !== null);
  const dailyTotals = new Map<string, number>();
  for (const pr of withData) {
    const f = byProduct.get(pr.productId)!;
    for (const pt of f.series as { date: string; yhat: number }[]) dailyTotals.set(pt.date, (dailyTotals.get(pt.date) ?? 0) + pt.yhat * pr.unitCost);
  }
  const peak = [...dailyTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    horizonDays: q.horizonDays, minHistoryDays: MIN_HISTORY_DAYS, modelVersion: MODEL_VERSION,
    rows,
    summary: {
      products: rows.length, forecastable: withData.length,
      avgBacktestAccuracy: accuracies.length ? round(mean(accuracies) * 100, 1) : null,
      projectedDemandValue: round(withData.reduce((s, r) => s + (r.forecastTotal ?? 0) * r.unitCost, 0), 0),
      peakDay: peak ? { date: peak[0], value: round(peak[1], 0) } : null,
      rising: withData.filter((r) => (r.variancePct ?? 0) >= 10).length,
    },
  };
}

export async function getForecast(db: Db, user: AuthUser, id: string) {
  assertCan(user, "analytics:run");
  const f = await db.demandForecast.findUnique({ where: { id }, include: { product: true } });
  if (!f) throw notFound("Forecast not found");
  const facilityIds = scopeFacilities(user, f.facilityId);
  const { series } = await consumptionSeries(db, { facilityIds, productId: f.productId, days: 90 });
  const history = aggregateByProduct(series, 90).get(f.productId) ?? Array(90).fill(0);
  const end = new Date(f.historyEnd);
  return {
    ...f, product: { id: f.product.id, name: f.product.name, unit: f.product.unit },
    history: history.map((v, i) => ({ date: isoDay(new Date(end.getTime() - (90 - i) * DAY)), value: v })),
  };
}
