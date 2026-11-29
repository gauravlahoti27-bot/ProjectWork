import type { Db } from "../db";
import { addDays, daysBetween, daysUntil } from "../utils/dates";
import { n, round } from "../utils/num";
import { consumptionSeries, key } from "./consumption";
import { MIN_SHELF_LIFE_DAYS_FOR_TRANSFER } from "./inventory";
import { assertCan, scopeFacilities, type AuthUser } from "./permissions";
import { notFound } from "../utils/http";
import { mean } from "../utils/num";

export const EXPIRY_LEVELS = { critical: 30, warning: 60, watch: 90 };
export const levelFor = (days: number) => days <= 0 ? "EXPIRED" : days <= 30 ? "CRITICAL" : days <= 60 ? "WARNING" : days <= 90 ? "WATCH" : "OK";

const haversineKm = (a: { latitude: number | null; longitude: number | null }, b: { latitude: number | null; longitude: number | null }) => {
  if (a.latitude === null || a.longitude === null || b.latitude === null || b.longitude === null) return null;
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude), dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/**
 * Batches with FEFO-based "quantity at risk": earlier-expiring batches consume the forecast demand first,
 * so a batch is only at risk for what the expected demand (recent daily use x days to expiry) cannot absorb.
 */
export async function listBatches(db: Db, user: AuthUser, q: { facilityId?: string | null; withinDays?: number; search?: string; includeExpired?: boolean }) {
  assertCan(user, "inventory:read");
  const facilityIds = scopeFacilities(user, q.facilityId);
  const now = new Date();
  const batches = await db.inventoryBatch.findMany({
    where: { facilityId: { in: facilityIds }, quantity: { gt: 0 }, ...(q.search ? { OR: [{ product: { name: { contains: q.search, mode: "insensitive" } } }, { batchNumber: { contains: q.search, mode: "insensitive" } }] } : {}) },
    include: { product: { include: { category: true } }, facility: true }, orderBy: { expiryDate: "asc" },
  });
  const { series } = await consumptionSeries(db, { facilityIds, days: 30 });
  const cumulative = new Map<string, number>();
  const rows = batches.map((b) => {
    const days = daysUntil(b.expiryDate, now);
    const k = key(b.productId, b.facilityId);
    const daily = mean(series.get(k) ?? []);
    const earlier = cumulative.get(k) ?? 0;
    const demandUntilExpiry = days > 0 ? daily * days : 0;
    const atRisk = days <= 0 ? b.quantity : Math.max(0, Math.round(b.quantity - Math.max(0, demandUntilExpiry - earlier)));
    if (days > 0) cumulative.set(k, earlier + b.quantity);
    const unitCost = n(b.unitCost);
    return {
      id: b.id, productId: b.productId, sku: b.product.sku, name: b.product.name, category: b.product.category.name, unit: b.product.unit, storage: b.product.storage,
      batchNumber: b.batchNumber, facilityId: b.facilityId, facility: b.facility.name, manufactureDate: b.manufactureDate, expiryDate: b.expiryDate,
      daysToExpiry: days, level: levelFor(days), quantity: b.quantity, unitCost, value: round(b.quantity * unitCost, 2),
      dailyConsumption: round(daily, 1), quantityAtRisk: atRisk, valueAtRisk: round(atRisk * unitCost, 2),
      slowMoving: daily > 0 ? b.quantity / daily > Math.max(days, 1) * 2 : b.quantity > 0 && days <= EXPIRY_LEVELS.watch,
      canRedistribute: days >= MIN_SHELF_LIFE_DAYS_FOR_TRANSFER && atRisk > 0,
    };
  });
  const visible = rows.filter((r) => (q.includeExpired ? true : r.daysToExpiry > 0) && (q.withinDays === undefined || r.daysToExpiry <= q.withinDays));
  const live = rows.filter((r) => r.daysToExpiry > 0 && r.daysToExpiry <= EXPIRY_LEVELS.watch);
  return {
    rows: visible,
    summary: {
      valueAtRisk: round(live.reduce((s, r) => s + r.valueAtRisk, 0), 2),
      batchesNearExpiry: live.length,
      critical: rows.filter((r) => r.level === "CRITICAL").length,
      expiredBatches: rows.filter((r) => r.level === "EXPIRED").length,
      expiredValue: round(rows.filter((r) => r.level === "EXPIRED").reduce((s, r) => s + r.value, 0), 2),
      slowMoving: rows.filter((r) => r.slowMoving && r.daysToExpiry > 0).length,
    },
  };
}

/** Candidate destination facilities for a batch, with demand, capability checks and an allocation that never exceeds the batch. */
export async function redistributionTargets(db: Db, user: AuthUser, batchId: string) {
  assertCan(user, "inventory:transfer");
  const batch = await db.inventoryBatch.findUnique({ where: { id: batchId }, include: { product: true, facility: true } });
  if (!batch) throw notFound("Batch not found");
  scopeFacilities(user, batch.facilityId);
  const days = daysUntil(batch.expiryDate);
  const others = await db.facility.findMany({ where: { active: true, id: { not: batch.facilityId } } });
  const { series } = await consumptionSeries(db, { facilityIds: others.map((f) => f.id), productId: batch.productId, days: 30 });
  const stock = await db.inventoryBatch.groupBy({ by: ["facilityId"], where: { productId: batch.productId, facilityId: { in: others.map((f) => f.id) }, quantity: { gt: 0 }, expiryDate: { gt: new Date() } }, _sum: { quantity: true } });
  const have = new Map(stock.map((s) => [s.facilityId, s._sum.quantity ?? 0]));
  const needsCold = /cold|refrigerat|frozen/i.test(batch.product.storage);
  let remaining = batch.quantity;
  const targets = others.map((f) => {
    const daily = mean(series.get(key(batch.productId, f.id)) ?? []);
    const distance = haversineKm(batch.facility, f);
    const usableDays = Math.max(0, Math.min(days - MIN_SHELF_LIFE_DAYS_FOR_TRANSFER, 30));
    const deficit = Math.max(0, Math.ceil(daily * usableDays - (have.get(f.id) ?? 0)));
    const reason = needsCold && !f.coldChain ? "No cold-chain storage at this facility" : deficit === 0 ? "No projected demand gap before this batch expires" : null;
    return { facilityId: f.id, name: f.name, type: f.type, distanceKm: distance === null ? null : round(distance, 0), travelMinutesEstimate: distance === null ? null : Math.round((distance / 45) * 60), dailyConsumption: round(daily, 1), currentStock: have.get(f.id) ?? 0, deficitUnits: deficit, eligible: reason === null, ineligibleReason: reason, recommendedTransfer: 0 };
  }).sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.deficitUnits - a.deficitUnits);
  for (const t of targets) if (t.eligible) { t.recommendedTransfer = Math.min(t.deficitUnits, remaining); remaining -= t.recommendedTransfer; }
  return { batch: { id: batch.id, name: batch.product.name, batchNumber: batch.batchNumber, quantity: batch.quantity, daysToExpiry: days, storage: batch.product.storage, facility: batch.facility.name }, targets, note: "Distances are straight-line estimates. Check handling, transport and authorisation before confirming a transfer." };
}

/** Create alert rows for batches crossing the 90/60/30-day or expired thresholds (one per batch per level). */
export async function scanExpiry(db: Db, facilityIds?: string[]) {
  const batches = await db.inventoryBatch.findMany({ where: { quantity: { gt: 0 }, ...(facilityIds ? { facilityId: { in: facilityIds } } : {}) } });
  let created = 0;
  for (const b of batches) {
    const days = daysUntil(b.expiryDate);
    const level = levelFor(days);
    if (level === "OK") continue;
    const fingerprint = `${b.id}:${level}`;
    if (await db.expiryAlert.findUnique({ where: { fingerprint } })) continue;
    await db.expiryAlert.create({ data: { fingerprint, batchId: b.id, level, daysToExpiry: days } });
    created++;
  }
  return { created };
}

export async function listExpiryAlerts(db: Db, user: AuthUser, facilityId?: string | null) {
  assertCan(user, "inventory:read");
  const facilityIds = scopeFacilities(user, facilityId);
  await scanExpiry(db, facilityIds);
  const rows = await db.expiryAlert.findMany({ where: { batch: { facilityId: { in: facilityIds }, quantity: { gt: 0 } } }, include: { batch: { include: { product: true, facility: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
  // only the most severe current level per batch
  const seen = new Set<string>();
  return rows.filter((a) => (seen.has(a.batchId) ? false : (seen.add(a.batchId), true))).map((a) => ({
    id: a.id, level: levelFor(daysUntil(a.batch.expiryDate)), daysToExpiry: daysUntil(a.batch.expiryDate), createdAt: a.createdAt,
    batch: { id: a.batchId, batchNumber: a.batch.batchNumber, quantity: a.batch.quantity, product: a.batch.product.name, facility: a.batch.facility.name, expiryDate: a.batch.expiryDate },
  }));
}
export { addDays };
