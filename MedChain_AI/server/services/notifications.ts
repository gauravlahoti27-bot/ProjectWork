import type { Db } from "../db";
import type { Priority } from "../generated/prisma/enums";
import { analyzeAnomalies } from "./anomaly";
import { scanExpiry } from "./expiry";
import { ROLE_CAPS, type AuthUser, type Capability } from "./permissions";
import { analyzeStockOut } from "./stockout";
import { daysBetween, daysUntil, isoWeekKey } from "../utils/dates";
import { notFound } from "../utils/http";

/** Internal actor used by the scheduler: full access, never exposed to HTTP clients. */
export async function systemActor(db: Db): Promise<AuthUser> {
  const facilityIds = (await db.facility.findMany({ where: { active: true }, select: { id: true } })).map((f) => f.id);
  return { id: "system", email: "system@medchain.local", name: "System", role: "SYSTEM_ADMIN", supplierId: null, facilityIds, allFacilities: true };
}

interface Notice { facilityId?: string | null; capability: Capability; type: string; priority: Priority; title: string; body: string; entityType?: string; entityId?: string; dedupeKey: string }

export async function notifyEligible(db: Db, p: Notice) {
  const users = await db.user.findMany({ where: { active: true }, include: { facilities: true } });
  const eligible = users.filter((u) => ROLE_CAPS[u.role].includes(p.capability) && (u.role === "SYSTEM_ADMIN" || !p.facilityId || u.facilities.some((f) => f.facilityId === p.facilityId)));
  if (!eligible.length) return 0;
  const res = await db.notification.createMany({
    data: eligible.map((u) => ({ userId: u.id, facilityId: p.facilityId ?? null, type: p.type, priority: p.priority, title: p.title, body: p.body, entityType: p.entityType ?? null, entityId: p.entityId ?? null, dedupeKey: p.dedupeKey })),
    skipDuplicates: true, // unique (userId, dedupeKey): refreshing never repeats an alert
  });
  return res.count;
}

export async function scanAndNotify(db: Db, env: { defaultLeadTime: number }) {
  const actor = await systemActor(db);
  const week = isoWeekKey(new Date());
  let created = 0;
  await analyzeStockOut(db, actor, null, env);
  await analyzeAnomalies(db, actor, null);
  await scanExpiry(db);

  const risks = await db.stockOutRisk.findMany({ include: { product: true, facility: true } });
  const lines = await db.facilityInventory.findMany({ select: { productId: true, facilityId: true, reorderLevel: true } });
  const reorder = new Map(lines.map((l) => [`${l.productId}|${l.facilityId}`, l.reorderLevel]));
  for (const r of risks) {
    if (r.level === "CRITICAL") created += await notifyEligible(db, { facilityId: r.facilityId, capability: "analytics:run", type: "critical_stockout", priority: "HIGH", title: `Critical stock-out risk: ${r.product.name}`, body: `${r.facility.name}: ${r.daysRemaining ?? "?"} days of stock left (risk score ${r.riskScore}).`, entityType: "StockOutRisk", entityId: r.id, dedupeKey: `risk:${r.productId}:${r.facilityId}:${week}` });
    const rl = reorder.get(`${r.productId}|${r.facilityId}`) ?? 0;
    if (rl > 0 && r.available < rl) created += await notifyEligible(db, { facilityId: r.facilityId, capability: "inventory:read", type: "low_stock", priority: "MEDIUM", title: `Low stock: ${r.product.name}`, body: `${r.facility.name}: ${r.available} ${r.product.unit} on hand, below reorder level ${rl}.`, entityType: "Product", entityId: r.productId, dedupeKey: `low:${r.productId}:${r.facilityId}:${week}` });
  }

  const batches = await db.inventoryBatch.findMany({ where: { quantity: { gt: 0 }, expiryDate: { lte: new Date(Date.now() + 30 * 86_400_000) } }, include: { product: true, facility: true } });
  for (const b of batches) {
    const days = daysUntil(b.expiryDate);
    created += await notifyEligible(db, { facilityId: b.facilityId, capability: "inventory:read", type: days <= 0 ? "expired_batch" : "expiring_batch", priority: days <= 14 ? "HIGH" : "MEDIUM", title: days <= 0 ? `Expired stock: ${b.product.name}` : `Expiring soon: ${b.product.name}`, body: `${b.facility.name}, batch ${b.batchNumber}: ${b.quantity} ${b.product.unit} ${days <= 0 ? `expired${days < 0 ? ` ${-days} days ago` : " today"}` : `expire in ${days} days`}.`, entityType: "InventoryBatch", entityId: b.id, dedupeKey: `expiry:${b.id}:${days <= 0 ? "expired" : days <= 14 ? "14" : "30"}` });
  }

  for (const a of await db.anomaly.findMany({ where: { status: "ACTIVE", severity: "HIGH" }, include: { product: true, facility: true } })) {
    created += await notifyEligible(db, { facilityId: a.facilityId, capability: "anomaly:manage", type: "anomaly", priority: "HIGH", title: `Unusual pattern: ${a.product.name}`, body: `${a.facility.name}: ${a.kind.replace("_", " ")} flagged for review (${a.deviationPct}% deviation).`, entityType: "Anomaly", entityId: a.id, dedupeKey: `anomaly:${a.id}` });
  }
  for (const po of await db.purchaseOrder.findMany({ where: { status: "PENDING_APPROVAL" }, include: { supplier: true } })) {
    created += await notifyEligible(db, { facilityId: po.facilityId, capability: "procurement:approve", type: "pending_approval", priority: "MEDIUM", title: `Purchase order awaiting approval: ${po.number}`, body: `${po.supplier.name}, total ${po.totalCost}.`, entityType: "PurchaseOrder", entityId: po.id, dedupeKey: `po-pending:${po.id}` });
  }
  for (const po of await db.purchaseOrder.findMany({ where: { status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] }, expectedDate: { lt: new Date() } }, include: { supplier: true } })) {
    created += await notifyEligible(db, { facilityId: po.facilityId, capability: "procurement:create", type: "delivery_delay", priority: "HIGH", title: `Delivery overdue: ${po.number}`, body: `${po.supplier.name} was due ${po.expectedDate!.toISOString().slice(0, 10)}.`, entityType: "PurchaseOrder", entityId: po.id, dedupeKey: `po-late:${po.id}:${week}` });
  }
  for (const c of await db.supplierContract.findMany({ where: { active: true, endDate: { lte: new Date(Date.now() + 60 * 86_400_000) } }, include: { supplier: true } })) {
    const days = daysBetween(new Date(), c.endDate);
    created += await notifyEligible(db, { capability: "suppliers:write", type: "contract_expiry", priority: days < 0 || days <= 30 ? "HIGH" : "LOW", title: days < 0 ? `Contract expired: ${c.supplier.name}` : `Contract expiring: ${c.supplier.name}`, body: `${c.reference} ${days < 0 ? "ended" : "ends in " + days + " days"} (${c.endDate.toISOString().slice(0, 10)}).`, entityType: "Supplier", entityId: c.supplierId, dedupeKey: `contract:${c.id}:${days < 0 ? "x" : days <= 30 ? "30" : "60"}` });
  }
  // user-defined alert rules (days of cover below a threshold)
  for (const rule of await db.alert.findMany({ where: { active: true }, include: { product: true } })) {
    const hits = risks.filter((r) => r.productId === rule.productId && (!rule.facilityId || r.facilityId === rule.facilityId) && r.daysRemaining !== null && r.daysRemaining <= rule.thresholdDays);
    for (const r of hits) {
      const res = await db.notification.createMany({ data: [{ userId: rule.createdById, facilityId: r.facilityId, type: "alert_rule", priority: "HIGH", title: `Alert rule: ${rule.product.name}`, body: `${r.daysRemaining} days of cover left, at or below your ${rule.thresholdDays}-day threshold.`, entityType: "Product", entityId: rule.productId, dedupeKey: `rule:${rule.id}:${r.facilityId}:${week}` }], skipDuplicates: true });
      created += res.count;
    }
  }
  return { created };
}

export async function listNotifications(db: Db, user: AuthUser, unreadOnly = false) {
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id, ...(unreadOnly ? { readAt: null } : {}) }, orderBy: [{ createdAt: "desc" }], take: 50 }),
    db.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);
  return { unread, items };
}

export async function markRead(db: Db, user: AuthUser, id: string) {
  const r = await db.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
  if (!r.count && !(await db.notification.findFirst({ where: { id, userId: user.id } }))) throw notFound("Notification not found");
}
export const markAllRead = (db: Db, user: AuthUser) => db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
