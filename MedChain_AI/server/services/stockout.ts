import type { Db } from "../db";
import type { RiskLevel } from "../generated/prisma/enums";
import { addDays, isoDay } from "../utils/dates";
import { clamp, mean, n, round, std } from "../utils/num";
import { availableStock, consumptionSeries, incomingStock, key } from "./consumption";
import { leadTimeForProduct } from "./suppliers";
import { assertCan, scopeFacilities, type AuthUser } from "./permissions";

export const RISK_MODEL_VERSION = "mc-stockout-1.0";
export const RISK_CONFIG = { criticalScore: 80, elevatedScore: 50, reviewBufferDays: 7, defaultSafetyDays: 2, lookbackDays: 30 };

export interface RiskInput { available: number; incoming: number; daily: number; cv: number; leadTime: number; safetyDays: number }
export interface RiskOutput { daysRemaining: number | null; effectiveDays: number | null; score: number; level: RiskLevel; reorderInDays: number | null; explanation: string }

/**
 * Transparent heuristic (not a statistical probability):
 *   effective days of cover = (available + confirmed incoming) / average daily consumption
 *   score is a piecewise-linear map of cover: 0 days -> 100, = supplier lead time -> 80, = lead time + 7-day review buffer -> 50,
 *   twice that -> 20, four times that -> 0; plus up to +10 when daily consumption is volatile.
 *   CRITICAL >= 80 (stock runs out before a new order could arrive), ELEVATED >= 50, otherwise NORMAL.
 */
export function assessRisk(i: RiskInput): RiskOutput {
  const { available, incoming, daily, cv, leadTime, safetyDays } = i;
  if (daily <= 0) {
    return { daysRemaining: null, effectiveDays: null, score: 0, level: "NORMAL", reorderInDays: null, explanation: "No consumption recorded in the last 30 days, so no depletion rate can be estimated." };
  }
  const daysRemaining = available / daily;
  const eff = (available + incoming) / daily;
  const L = leadTime, B = RISK_CONFIG.reviewBufferDays;
  const pts: [number, number][] = [[0, 100], [L, 80], [L + B, 50], [2 * (L + B), 20], [4 * (L + B), 0]];
  let base = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
    if (eff >= x0 && eff <= x1) { base = y0 + ((y1 - y0) * (eff - x0)) / (x1 - x0); break; }
  }
  const score = Math.round(clamp(base + Math.min(10, cv * 10), 0, 100));
  const level: RiskLevel = score >= RISK_CONFIG.criticalScore ? "CRITICAL" : score >= RISK_CONFIG.elevatedScore ? "ELEVATED" : "NORMAL";
  const reorderInDays = Math.max(0, Math.floor(eff - L - safetyDays));
  const parts = [`${round(daysRemaining, 1)} days of on-hand stock at ${round(daily, 1)} units/day`];
  if (incoming > 0) parts.push(`${incoming} units confirmed incoming raise cover to ${round(eff, 1)} days`);
  parts.push(`supplier lead time is about ${round(L, 1)} days`);
  if (eff < L) parts.push("stock is expected to run out before a new order could arrive");
  else if (eff < L + B) parts.push("cover is inside the lead time plus a 7-day review buffer");
  if (cv > 0.5) parts.push("daily consumption is volatile, which adds uncertainty");
  return { daysRemaining: round(daysRemaining, 1), effectiveDays: round(eff, 1), score, level, reorderInDays, explanation: parts.join("; ") + "." };
}

/** Recompute risk for every stocked product at the facilities in scope and store the latest result. */
export async function analyzeStockOut(db: Db, user: AuthUser, facilityId?: string | null, env = { defaultLeadTime: 7 }) {
  assertCan(user, "analytics:run");
  const facilityIds = scopeFacilities(user, facilityId);
  const lines = await db.facilityInventory.findMany({ where: { facilityId: { in: facilityIds }, product: { archived: false } }, include: { product: true } });
  const stock = await availableStock(db, facilityIds);
  const incoming = await incomingStock(db, facilityIds, ["APPROVED", "PARTIALLY_RECEIVED"]);
  const { series } = await consumptionSeries(db, { facilityIds, days: RISK_CONFIG.lookbackDays });
  const leadCache = new Map<string, number | null>();
  const now = new Date();
  let count = 0;
  for (const line of lines) {
    const k = key(line.productId, line.facilityId);
    const s = series.get(k) ?? Array(RISK_CONFIG.lookbackDays).fill(0);
    const daily = mean(s);
    const cv = daily > 0 ? std(s) / daily : 0;
    if (!leadCache.has(line.productId)) leadCache.set(line.productId, await leadTimeForProduct(db, line.productId));
    const leadTime = leadCache.get(line.productId) ?? env.defaultLeadTime;
    const safetyDays = daily > 0 && line.safetyStock > 0 ? Math.ceil(line.safetyStock / daily) : RISK_CONFIG.defaultSafetyDays;
    const available = stock.get(k) ?? 0;
    const inc = incoming.get(k) ?? 0;
    const r = assessRisk({ available, incoming: inc, daily, cv, leadTime, safetyDays });
    const data = {
      available, incoming: inc, dailyConsumption: round(daily, 2), daysRemaining: r.daysRemaining, leadTimeDays: Math.round(leadTime),
      riskScore: r.score, level: r.level, reorderBy: r.reorderInDays === null ? null : addDays(now, r.reorderInDays),
      explanation: leadCache.get(line.productId) === null ? r.explanation + " Lead time is a default assumption: no delivery history exists for this product." : r.explanation,
      modelVersion: RISK_MODEL_VERSION, analyzedAt: now,
    };
    await db.stockOutRisk.upsert({ where: { productId_facilityId: { productId: line.productId, facilityId: line.facilityId } }, create: { productId: line.productId, facilityId: line.facilityId, ...data }, update: data });
    count++;
  }
  await db.aIAnalysisHistory.create({ data: { kind: "stockout", userId: user.id, scope: { facilityId: facilityId ?? null }, modelVersion: RISK_MODEL_VERSION, summary: `${count} product/facility pairs analysed` } });
  return { analysed: count };
}

export async function listStockOut(db: Db, user: AuthUser, q: { facilityId?: string | null; levels?: RiskLevel[]; search?: string }, env = { defaultLeadTime: 7 }) {
  assertCan(user, "analytics:run");
  const facilityIds = scopeFacilities(user, q.facilityId);
  const newest = await db.stockOutRisk.findFirst({ where: { facilityId: { in: facilityIds } }, orderBy: { analyzedAt: "desc" } });
  if (!newest || Date.now() - newest.analyzedAt.getTime() > 15 * 60_000) await analyzeStockOut(db, user, q.facilityId, env);
  const rows = await db.stockOutRisk.findMany({
    where: { facilityId: { in: facilityIds }, ...(q.levels?.length ? { level: { in: q.levels } } : {}), ...(q.search ? { product: { OR: [{ name: { contains: q.search, mode: "insensitive" } }, { sku: { contains: q.search, mode: "insensitive" } }, { ndc: { contains: q.search } }] } } : {}) },
    include: { product: { include: { category: true } }, facility: true }, orderBy: [{ riskScore: "desc" }],
  });
  const all = await db.stockOutRisk.groupBy({ by: ["level"], where: { facilityId: { in: facilityIds } }, _count: true });
  const counts = { CRITICAL: 0, ELEVATED: 0, NORMAL: 0 } as Record<RiskLevel, number>;
  for (const g of all) counts[g.level] = g._count;
  return {
    counts, modelVersion: RISK_MODEL_VERSION, config: RISK_CONFIG,
    rows: rows.map((r) => ({
      id: r.id, productId: r.productId, facilityId: r.facilityId, name: r.product.name, sku: r.product.sku, ndc: r.product.ndc, category: r.product.category.name, unit: r.product.unit,
      facility: r.facility.name, available: r.available, incoming: r.incoming, dailyConsumption: r.dailyConsumption, daysRemaining: r.daysRemaining,
      leadTimeDays: r.leadTimeDays, riskScore: r.riskScore, level: r.level, reorderBy: r.reorderBy ? isoDay(r.reorderBy) : null, explanation: r.explanation, analyzedAt: r.analyzedAt,
    })),
  };
}
export { n };
