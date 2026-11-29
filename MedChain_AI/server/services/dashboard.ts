import type { Db } from "../db";
import { n, round } from "../utils/num";
import { listBatches } from "./expiry";
import { availableStock } from "./consumption";
import { scopeFacilities, type AuthUser } from "./permissions";
import { computeMetrics, metricsWindowStart } from "./suppliers";

export async function dashboardSummary(db: Db, user: AuthUser, facilityId?: string | null) {
  const facilityIds = scopeFacilities(user, facilityId);
  const [products, batches, lines, risks, pending, anomalies, deliveries, unread, expiry] = await Promise.all([
    db.product.count({ where: { archived: false } }),
    db.inventoryBatch.findMany({ where: { facilityId: { in: facilityIds }, quantity: { gt: 0 } }, select: { quantity: true, unitCost: true } }),
    db.facilityInventory.findMany({ where: { facilityId: { in: facilityIds } } }),
    db.stockOutRisk.groupBy({ by: ["level"], where: { facilityId: { in: facilityIds } }, _count: true }),
    db.purchaseOrder.aggregate({ where: { facilityId: { in: facilityIds }, status: "PENDING_APPROVAL" }, _count: true, _sum: { totalCost: true } }),
    db.anomaly.count({ where: { facilityId: { in: facilityIds }, status: { in: ["ACTIVE", "INVESTIGATING"] } } }),
    db.supplierDelivery.findMany({ where: { createdAt: { gte: metricsWindowStart() } } }),
    db.notification.count({ where: { userId: user.id, readAt: null } }),
    listBatches(db, user, { facilityId, withinDays: 90 }),
  ]);
  const stock = await availableStock(db, facilityIds);
  const low = lines.filter((l) => l.reorderLevel > 0 && (stock.get(`${l.productId}|${l.facilityId}`) ?? 0) < l.reorderLevel).length;
  const sm = computeMetrics(deliveries);
  return {
    totalProducts: products,
    totalUnits: batches.reduce((s, b) => s + b.quantity, 0),
    inventoryValue: round(batches.reduce((s, b) => s + b.quantity * n(b.unitCost), 0), 0),
    lowStockProducts: low,
    criticalRisks: risks.find((r) => r.level === "CRITICAL")?._count ?? 0,
    elevatedRisks: risks.find((r) => r.level === "ELEVATED")?._count ?? 0,
    nearExpiryBatches: expiry.summary.batchesNearExpiry,
    expiryValueAtRisk: expiry.summary.valueAtRisk,
    pendingPurchaseOrders: { count: pending._count, value: n(pending._sum.totalCost) },
    activeAnomalies: anomalies,
    supplierReliability: sm.reliability,
    unreadNotifications: unread,
  };
}
