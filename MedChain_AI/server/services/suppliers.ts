import type { Db } from "../db";
import { DAY, addDays, daysBetween } from "../utils/dates";
import { mean, n, round } from "../utils/num";
import { assertCan, type AuthUser } from "./permissions";
import { forbidden, notFound } from "../utils/http";

export interface SupplierMetrics {
  deliveries: number;
  onTimeRate: number | null;       // % of completed deliveries on or before the promised date
  avgDelayDays: number | null;     // mean days late (0 when on time)
  avgLeadTimeDays: number | null;  // order date -> delivery date
  fulfilmentRate: number | null;   // received / ordered
  returnRate: number | null;       // returned / received
  reliability: number | null;      // 60% on-time + 40% fulfilment (documented formula)
  grade: "A+" | "A" | "B" | "C" | null;
  monthlyOnTime: { month: string; onTimeRate: number }[];
}

export const gradeFor = (reliability: number | null) =>
  reliability === null ? null : reliability >= 97 ? "A+" : reliability >= 92 ? "A" : reliability >= 85 ? "B" : "C";

type Delivery = { createdAt: Date; expectedDate: Date; deliveredDate: Date | null; orderedQty: number; receivedQty: number; returnedQty: number };

export function computeMetrics(rows: Delivery[]): SupplierMetrics {
  const done = rows.filter((d) => d.deliveredDate);
  if (!done.length) return { deliveries: 0, onTimeRate: null, avgDelayDays: null, avgLeadTimeDays: null, fulfilmentRate: null, returnRate: null, reliability: null, grade: null, monthlyOnTime: [] };
  const late = (d: Delivery) => Math.max(0, (d.deliveredDate!.getTime() - d.expectedDate.getTime()) / DAY);
  const onTime = done.filter((d) => d.deliveredDate! <= addDays(d.expectedDate, 0)).length / done.length * 100;
  const ordered = done.reduce((s, d) => s + d.orderedQty, 0);
  const received = done.reduce((s, d) => s + d.receivedQty, 0);
  const returned = done.reduce((s, d) => s + d.returnedQty, 0);
  const fulfil = ordered ? (received / ordered) * 100 : 0;
  const reliability = 0.6 * onTime + 0.4 * Math.min(100, fulfil);
  const byMonth = new Map<string, { ok: number; all: number }>();
  for (const d of done) {
    const m = d.deliveredDate!.toISOString().slice(0, 7);
    const cur = byMonth.get(m) ?? { ok: 0, all: 0 };
    cur.all++; if (d.deliveredDate! <= d.expectedDate) cur.ok++;
    byMonth.set(m, cur);
  }
  return {
    deliveries: done.length,
    onTimeRate: round(onTime, 1),
    avgDelayDays: round(mean(done.map(late)), 1),
    avgLeadTimeDays: round(mean(done.map((d) => (d.deliveredDate!.getTime() - d.createdAt.getTime()) / DAY)), 1),
    fulfilmentRate: round(fulfil, 1),
    returnRate: received ? round((returned / received) * 100, 2) : 0,
    reliability: round(reliability, 1),
    grade: gradeFor(reliability),
    monthlyOnTime: [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-6).map(([month, v]) => ({ month, onTimeRate: round((v.ok / v.all) * 100, 0) })),
  };
}

export const metricsWindowStart = () => addDays(new Date(), -365);

function visibleSupplierWhere(user: AuthUser) {
  return user.role === "VENDOR" ? { id: user.supplierId ?? "none" } : {};
}

export async function listSuppliers(db: Db, user: AuthUser, search?: string) {
  assertCan(user, "suppliers:read");
  const suppliers = await db.supplier.findMany({
    where: { ...visibleSupplierWhere(user), ...(search ? { name: { contains: search, mode: "insensitive" as const } } : {}) },
    include: { contacts: true, contracts: true, assessments: { orderBy: { createdAt: "desc" } }, deliveries: { where: { createdAt: { gte: metricsWindowStart() } } } },
    orderBy: { name: "asc" },
  });
  const now = new Date();
  return suppliers.map((s) => {
    const m = computeMetrics(s.deliveries);
    const active = s.contracts.filter((c) => c.active && c.endDate > now);
    const nextExpiry = [...s.contracts].filter((c) => c.active).sort((a, b) => a.endDate.getTime() - b.endDate.getTime())[0];
    const primary = s.contacts.find((c) => c.isPrimary) ?? s.contacts[0];
    const latest = s.assessments[0];
    return {
      id: s.id, code: s.code, name: s.name, category: s.category, tier: s.tier, active: s.active,
      metrics: m,
      activeContracts: active.length,
      contractExpiry: nextExpiry?.endDate ?? null,
      contractExpiresInDays: nextExpiry ? daysBetween(now, nextExpiry.endDate) : null,
      primaryContact: primary ? { name: primary.name, email: primary.email, phone: primary.phone } : null,
      // Manually entered, kept separate from the calculated metrics above.
      assessment: latest ? { reliabilityScore: latest.reliabilityScore, complianceScore: latest.complianceScore, grade: latest.grade, notes: latest.notes, at: latest.createdAt } : null,
      assessmentHistory: [...s.assessments].reverse().slice(-6).map((a) => a.complianceScore),
    };
  });
}

export async function getSupplier(db: Db, user: AuthUser, id: string) {
  assertCan(user, "suppliers:read");
  if (user.role === "VENDOR" && user.supplierId !== id) throw forbidden("Vendors can only view their own supplier record");
  const s = await db.supplier.findUnique({ where: { id }, include: { contacts: true, contracts: { orderBy: { endDate: "asc" } }, assessments: { orderBy: { createdAt: "desc" }, take: 10 } } });
  if (!s) throw notFound("Supplier not found");
  const deliveries = await db.supplierDelivery.findMany({ where: { supplierId: id }, orderBy: { expectedDate: "desc" }, take: 50 });
  return { ...s, deliveries };
}

export async function supplierPerformance(db: Db, user: AuthUser, id: string) {
  assertCan(user, "suppliers:read");
  if (user.role === "VENDOR" && user.supplierId !== id) throw forbidden("Vendors can only view their own supplier record");
  const s = await db.supplier.findUnique({ where: { id } });
  if (!s) throw notFound("Supplier not found");
  const rows = await db.supplierDelivery.findMany({ where: { supplierId: id, createdAt: { gte: metricsWindowStart() } } });
  return { supplierId: id, windowDays: 365, calculated: computeMetrics(rows), formula: "reliability = 0.6 × on-time % + 0.4 × fulfilment %; grade A+ ≥97, A ≥92, B ≥85, else C" };
}

/** Average order-to-delivery days for suppliers that supplied a product, or null when there is no history. */
export async function leadTimeForProduct(db: Db, productId: string): Promise<number | null> {
  const supplierIds = (await db.inventoryBatch.findMany({ where: { productId, supplierId: { not: null } }, select: { supplierId: true }, distinct: ["supplierId"] })).map((b) => b.supplierId!);
  if (!supplierIds.length) return null;
  const rows = await db.supplierDelivery.findMany({ where: { supplierId: { in: supplierIds }, deliveredDate: { not: null } }, orderBy: { createdAt: "desc" }, take: 20 });
  const m = computeMetrics(rows).avgLeadTimeDays;
  return m;
}

export { n };
