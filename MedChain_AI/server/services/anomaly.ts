import type { Db } from "../db";
import type { AnomalyStatus, Severity } from "../generated/prisma/enums";
import { addDays, isoWeekKey } from "../utils/dates";
import { mean, n, quantile, round, std } from "../utils/num";
import { consumptionSeries } from "./consumption";
import { audit } from "./audit";
import { assertCan, assertFacility, scopeFacilities, type AuthUser } from "./permissions";
import { badRequest, notFound } from "../utils/http";

export const ANOMALY_MODEL = "mc-anomaly-stats-1.0";
export const ANOMALY_CONFIG = { baselineDays: 30, recentDays: 3, zThreshold: 3, minPct: 25, minBaselineMean: 1, lookbackDays: 14 };

const STEPS: Record<string, string[]> = {
  consumption_spike: [
    "Check whether admissions, procedures or a local outbreak explain the higher use.",
    "Compare issue records with dispensing or ward requisition records for the same days.",
    "Confirm no duplicate entries or wrongly keyed quantities were recorded.",
    "If the demand is genuine, review the reorder point and safety stock for this product.",
  ],
  consumption_drop: [
    "Check whether elective procedures were rescheduled or a ward was closed.",
    "Confirm that issues are still being recorded on time (missing entries look like low demand).",
    "Check for a substitute product that may have taken over this demand.",
  ],
  adjustment: [
    "Review the adjustment reasons and who recorded them.",
    "Run a physical count of the affected batches and compare with the system quantity.",
    "Check storage conditions and receiving records for the same period.",
  ],
  procurement_quantity: [
    "Confirm the quantity with the requester (unit-of-measure or typing errors are common).",
    "Compare with recent demand forecasts and current stock before approving.",
  ],
  transfer_size: [
    "Confirm the transfer was requested and received by the destination facility.",
    "Check whether the destination demand justifies the quantity.",
  ],
};

export function detectConsumptionAnomaly(series: number[]) {
  const { baselineDays: B, recentDays: R, zThreshold, minPct, minBaselineMean } = ANOMALY_CONFIG;
  if (series.length < B + R) return null;
  const baseline = series.slice(series.length - B - R, series.length - R);
  const recent = series.slice(-R);
  const mu = mean(baseline), sigma = std(baseline);
  if (mu < minBaselineMean) return null;
  const recentMean = mean(recent);
  const se = Math.max(sigma, 0.5) / Math.sqrt(R);
  const z = (recentMean - mu) / se;
  const pct = ((recentMean - mu) / mu) * 100;
  const q1 = quantile(baseline, 0.25), q3 = quantile(baseline, 0.75);
  const iqrUpper = q3 + 1.5 * (q3 - q1);
  const spike = z >= zThreshold && pct >= minPct;
  const drop = z <= -zThreshold && pct <= -minPct;
  if (!spike && !drop) return null;
  const severity: Severity = spike ? (pct >= 40 && z >= 4 ? "HIGH" : "MEDIUM") : pct <= -50 ? "MEDIUM" : "LOW";
  return { kind: spike ? "consumption_spike" : "consumption_drop", severity, observed: round(recentMean, 1), baseline: round(mu, 1), deviationPct: round(pct, 1), z: round(z, 1), exceedsIqr: recentMean > iqrUpper, sigma: round(sigma, 1) };
}

export async function analyzeAnomalies(db: Db, user: AuthUser, facilityId?: string | null) {
  assertCan(user, "anomaly:manage");
  const facilityIds = scopeFacilities(user, facilityId);
  const week = isoWeekKey(new Date());
  const windowDays = ANOMALY_CONFIG.baselineDays + ANOMALY_CONFIG.recentDays;
  const candidates: { fp: string; productId: string; facilityId: string; kind: string; severity: Severity; observed: number; baseline: number; deviationPct: number; method: string; explanation: string; series: number[] }[] = [];

  // 1. Consumption spikes / drops (moving baseline, z-score and IQR)
  const { series } = await consumptionSeries(db, { facilityIds, days: windowDays });
  const products = new Map((await db.product.findMany({ select: { id: true, name: true, unit: true } })).map((p) => [p.id, p]));
  for (const [k, s] of series) {
    const hit = detectConsumptionAnomaly(s);
    if (!hit) continue;
    const [productId, fid] = k.split("|");
    const p = products.get(productId)!;
    const dir = hit.kind === "consumption_spike" ? "higher" : "lower";
    candidates.push({
      fp: `${hit.kind}:${productId}:${fid}:${week}`, productId, facilityId: fid, kind: hit.kind, severity: hit.severity, observed: hit.observed, baseline: hit.baseline, deviationPct: hit.deviationPct,
      method: "z-score on 3-day mean vs 30-day baseline" + (hit.exceedsIqr ? " + IQR outlier" : ""),
      explanation: `Average daily use of ${p.name} over the last ${ANOMALY_CONFIG.recentDays} days was ${hit.observed} ${p.unit}/day, ${Math.abs(hit.deviationPct)}% ${dir} than the ${hit.baseline} ${p.unit}/day baseline of the previous ${ANOMALY_CONFIG.baselineDays} days (z = ${hit.z}). This is a statistical flag that needs a look, not evidence of a problem or of misconduct.`,
      series: s.slice(-21),
    });
  }

  // 2. Repeated or large stock adjustments
  const since = addDays(new Date(), -ANOMALY_CONFIG.lookbackDays);
  const adjustments = await db.inventoryTransaction.findMany({ where: { type: "ADJUSTMENT", occurredAt: { gte: since }, facilityId: { in: facilityIds } }, include: { batch: true } });
  const adjGroups = new Map<string, typeof adjustments>();
  for (const a of adjustments) adjGroups.set(`${a.productId}|${a.facilityId}`, [...(adjGroups.get(`${a.productId}|${a.facilityId}`) ?? []), a]);
  for (const [k, list] of adjGroups) {
    const total = list.reduce((s, a) => s + Math.abs(a.delta), 0);
    const base = list.reduce((s, a) => s + (a.batch?.initialQuantity ?? 0), 0) || 1;
    const share = (total / base) * 100;
    if (list.length >= 2 || (share >= 15 && total >= 10)) {
      const [productId, fid] = k.split("|");
      candidates.push({
        fp: `adjustment:${productId}:${fid}:${week}`, productId, facilityId: fid, kind: "adjustment", severity: list.length >= 3 || share >= 30 ? "HIGH" : "MEDIUM",
        observed: total, baseline: 0, deviationPct: round(share, 1), method: "adjustment count and size over 14 days",
        explanation: `${list.length} manual stock adjustment(s) totalling ${total} units (${round(share, 1)}% of the affected batches' received quantity) were recorded in the last ${ANOMALY_CONFIG.lookbackDays} days. Repeated discrepancies are worth a physical count; they do not by themselves indicate wrongdoing.`,
        series: list.map((a) => Math.abs(a.delta)),
      });
    }
  }

  // 3. Unusual purchase-order quantities (vs the product's own history)
  const recentItems = await db.purchaseOrderItem.findMany({ where: { order: { createdAt: { gte: since }, facilityId: { in: facilityIds } } }, include: { order: true } });
  for (const it of recentItems) {
    const prior = await db.purchaseOrderItem.findMany({ where: { productId: it.productId, order: { createdAt: { lt: since }, facilityId: it.order.facilityId } }, select: { quantity: true } });
    if (prior.length < 5) continue;
    const q = prior.map((x) => x.quantity), mu = mean(q), sd = std(q);
    if (it.quantity > mu + 3 * Math.max(sd, mu * 0.05) && it.quantity > 1.5 * mu) {
      candidates.push({
        fp: `procurement_quantity:${it.productId}:${it.order.facilityId}:${it.id}`, productId: it.productId, facilityId: it.order.facilityId, kind: "procurement_quantity", severity: it.quantity > 3 * mu ? "HIGH" : "MEDIUM",
        observed: it.quantity, baseline: round(mu, 0), deviationPct: round(((it.quantity - mu) / mu) * 100, 1), method: "order size vs historical mean + 3σ",
        explanation: `Order ${it.order.number} requests ${it.quantity} units, well above the usual ${round(mu, 0)} units per order for this product at this facility.`, series: q.slice(-12),
      });
    }
  }

  // 4. Unusually large transfers
  const transfers = await db.stockTransfer.findMany({ where: { createdAt: { gte: since }, fromFacilityId: { in: facilityIds } } });
  for (const t of transfers) {
    const prior = await db.stockTransfer.findMany({ where: { productId: t.productId, createdAt: { lt: since } }, select: { quantity: true } });
    if (prior.length < 4) continue;
    const q = prior.map((x) => x.quantity), mu = mean(q), sd = std(q);
    if (t.quantity > mu + 3 * Math.max(sd, mu * 0.05) && t.quantity > 1.5 * mu) {
      candidates.push({
        fp: `transfer_size:${t.productId}:${t.fromFacilityId}:${t.id}`, productId: t.productId, facilityId: t.fromFacilityId, kind: "transfer_size", severity: "MEDIUM",
        observed: t.quantity, baseline: round(mu, 0), deviationPct: round(((t.quantity - mu) / mu) * 100, 1), method: "transfer size vs historical mean + 3σ",
        explanation: `A transfer of ${t.quantity} units is much larger than the typical ${round(mu, 0)} units moved for this product.`, series: q.slice(-12),
      });
    }
  }

  let created = 0;
  for (const c of candidates) {
    const exists = await db.anomaly.findUnique({ where: { fingerprint: c.fp } });
    if (exists) continue;
    await db.anomaly.create({
      data: { fingerprint: c.fp, productId: c.productId, facilityId: c.facilityId, kind: c.kind, severity: c.severity, observed: c.observed, baseline: c.baseline, deviationPct: c.deviationPct, method: c.method, explanation: c.explanation, suggestedSteps: STEPS[c.kind] ?? [], series: c.series },
    });
    created++;
  }
  await db.aIAnalysisHistory.create({ data: { kind: "anomaly", userId: user.id, scope: { facilityId: facilityId ?? null }, modelVersion: ANOMALY_MODEL, summary: `${created} new anomalies from ${series.size} product/facility series` } });
  await audit(db, { userId: user.id, action: "analytics.anomaly_scan", entityType: "Anomaly", details: { created } });
  return { created, scannedSeries: series.size };
}

export async function listAnomalies(db: Db, user: AuthUser, q: { status?: AnomalyStatus[]; severity?: Severity[]; facilityId?: string | null; search?: string }) {
  assertCan(user, "analytics:run");
  const facilityIds = scopeFacilities(user, q.facilityId);
  const rows = await db.anomaly.findMany({
    where: { facilityId: { in: facilityIds }, ...(q.status?.length ? { status: { in: q.status } } : {}), ...(q.severity?.length ? { severity: { in: q.severity } } : {}), ...(q.search ? { product: { name: { contains: q.search, mode: "insensitive" } } } : {}) },
    include: { product: true, facility: true, notes: { orderBy: { createdAt: "asc" } } }, orderBy: [{ detectedAt: "desc" }], take: 200,
  });
  return rows.map((a) => ({
    id: a.id, kind: a.kind, severity: a.severity, status: a.status, detectedAt: a.detectedAt, resolvedAt: a.resolvedAt,
    product: { id: a.product.id, name: a.product.name, unit: a.product.unit }, facility: { id: a.facility.id, name: a.facility.name },
    observed: a.observed, baseline: a.baseline, deviationPct: a.deviationPct, method: a.method, explanation: a.explanation,
    suggestedSteps: a.suggestedSteps as string[], series: a.series as number[], notes: a.notes,
  }));
}

export async function updateAnomaly(db: Db, user: AuthUser, id: string, input: { status?: AnomalyStatus; note?: string }) {
  assertCan(user, "anomaly:manage");
  const a = await db.anomaly.findUnique({ where: { id } });
  if (!a) throw notFound("Anomaly not found");
  assertFacility(user, a.facilityId);
  if (!input.status && !input.note?.trim()) throw badRequest("Provide a status change or a note");
  if (input.status === "RESOLVED" && !input.note?.trim() && !(await db.anomalyNote.count({ where: { anomalyId: id } }))) throw badRequest("Add an investigation note before resolving");
  await db.$transaction(async (tx) => {
    if (input.note?.trim()) await tx.anomalyNote.create({ data: { anomalyId: id, userId: user.id, text: input.note.trim().slice(0, 2000) } });
    if (input.status) await tx.anomaly.update({ where: { id }, data: { status: input.status, resolvedAt: input.status === "RESOLVED" ? new Date() : null } });
    await audit(tx, { userId: user.id, action: "anomaly.updated", entityType: "Anomaly", entityId: id, facilityId: a.facilityId, details: { from: a.status, to: input.status, hasNote: Boolean(input.note) } });
  });
  return (await listAnomalies(db, user, {})).find((x) => x.id === id)!;
}
export { n };
