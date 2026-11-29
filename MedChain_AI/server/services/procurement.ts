import type { Db } from "../db";
import type { PoStatus } from "../generated/prisma/enums";
import { audit } from "./audit";
import { availableStock, consumptionSeries, incomingStock, key } from "./consumption";
import { receiveIntoBatch } from "./inventory";
import { assertCan, assertFacility, scopeFacilities, type AuthUser } from "./permissions";
import { listStockOut, RISK_CONFIG } from "./stockout";
import { computeMetrics, metricsWindowStart } from "./suppliers";
import { addDays, isoDay, startOfUtcDay } from "../utils/dates";
import { badRequest, conflict, forbidden, notFound } from "../utils/http";
import { mean, n, round } from "../utils/num";

export const TARGET_COVER_DAYS = 30; // how many days of demand to hold after a delivery arrives

export async function recommendations(db: Db, user: AuthUser, facilityId: string | null | undefined, defaultLeadTime: number) {
  assertCan(user, "procurement:read");
  assertCan(user, "analytics:run");
  const facilityIds = scopeFacilities(user, facilityId);
  const risk = await listStockOut(db, user, { facilityId }, { defaultLeadTime });
  const pending = await incomingStock(db, facilityIds, ["DRAFT", "PENDING_APPROVAL"]);
  const lines = await db.facilityInventory.findMany({ where: { facilityId: { in: facilityIds } }, include: { product: { include: { category: true } } } });
  const lineMap = new Map(lines.map((l) => [key(l.productId, l.facilityId), l]));
  const { series } = await consumptionSeries(db, { facilityIds, days: 30 });
  const supplierCache = new Map<string, Awaited<ReturnType<typeof rankSuppliers>>>();
  const out = [];
  for (const r of risk.rows) {
    const line = lineMap.get(key(r.productId, r.facilityId));
    if (!line) continue;
    const daily = r.dailyConsumption;
    const lowVsReorder = r.available + r.incoming <= line.reorderLevel && line.reorderLevel > 0;
    if (r.level === "NORMAL" && !lowVsReorder) continue;
    const safety = line.safetyStock;
    const target = line.maxStock > 0 ? line.maxStock : Math.ceil(daily * (r.leadTimeDays + TARGET_COVER_DAYS) + safety);
    const projected = r.available + r.incoming - daily * r.leadTimeDays; // current + confirmed incoming - expected use before delivery
    const already = pending.get(key(r.productId, r.facilityId)) ?? 0;
    let qty = Math.ceil(target - projected - already);
    if (qty <= 0) continue;
    const moq = Math.max(1, line.product.minOrderQty);
    qty = Math.ceil(qty / moq) * moq;
    if (!supplierCache.has(r.productId)) supplierCache.set(r.productId, await rankSuppliers(db, r.productId));
    const suppliers = supplierCache.get(r.productId)!;
    const s = series.get(key(r.productId, r.facilityId)) ?? [];
    const recent = mean(s.slice(-7)), prior = mean(s.slice(0, -7));
    const trend = prior > 0 && recent > prior * 1.15 ? "up" : prior > 0 && recent < prior * 0.85 ? "down" : "flat";
    const unitCost = n(line.product.unitCost);
    out.push({
      key: `${r.productId}:${r.facilityId}`, productId: r.productId, facilityId: r.facilityId, facility: r.facility,
      sku: r.sku, name: r.name, category: r.category, unit: r.unit, level: r.level,
      suggestedQty: qty, unitCost, estCost: round(qty * unitCost, 2), triggerDate: r.riskScore >= RISK_CONFIG.criticalScore ? "Immediate" : r.reorderBy,
      burnRate: round(daily, 1), burnTrend: trend,
      available: r.available, incoming: r.incoming, pendingOrders: already, targetStock: target, projectedAvailable: Math.round(projected),
      reasoning: `Target stock ${target} − projected available ${Math.round(projected)} (on hand ${r.available} + incoming ${r.incoming} − ${round(daily * r.leadTimeDays, 0)} expected use over the ${r.leadTimeDays}-day lead time)` + (already ? ` − ${already} already on draft/pending orders` : "") + (moq > 1 ? `, rounded up to a multiple of ${moq}` : "") + ".",
      suppliers, recommendedSupplier: suppliers[0] ?? null,
    });
  }
  out.sort((a, b) => (a.level === b.level ? 0 : a.level === "CRITICAL" ? -1 : b.level === "CRITICAL" ? 1 : 0));
  return out;
}

/** Suppliers that have actually supplied this product, ranked by their calculated reliability. */
async function rankSuppliers(db: Db, productId: string) {
  const fromBatches = await db.inventoryBatch.findMany({ where: { productId, supplierId: { not: null } }, select: { supplierId: true }, distinct: ["supplierId"] });
  const fromPo = await db.purchaseOrder.findMany({ where: { items: { some: { productId } } }, select: { supplierId: true }, distinct: ["supplierId"] });
  const ids = [...new Set([...fromBatches.map((b) => b.supplierId!), ...fromPo.map((p) => p.supplierId)])];
  if (!ids.length) return [];
  const suppliers = await db.supplier.findMany({ where: { id: { in: ids }, active: true }, include: { deliveries: { where: { createdAt: { gte: metricsWindowStart() } } } } });
  return suppliers.map((s) => ({ id: s.id, name: s.name, metrics: computeMetrics(s.deliveries) }))
    .sort((a, b) => (b.metrics.reliability ?? -1) - (a.metrics.reliability ?? -1));
}

// ------------------------------------------------------------------ purchase orders
function poNumber() {
  return `PO-${isoDay(new Date()).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
}

const poInclude = {
  supplier: true, facility: true, items: { include: { product: true } },
  approvals: { orderBy: { createdAt: "asc" as const } }, receipts: { include: { items: true } },
};

function poOut(po: any) {
  return {
    id: po.id, number: po.number, status: po.status as PoStatus, source: po.source, notes: po.notes,
    facility: { id: po.facility.id, name: po.facility.name }, supplier: { id: po.supplier.id, name: po.supplier.name },
    totalCost: n(po.totalCost), expectedDate: po.expectedDate, createdAt: po.createdAt, createdById: po.createdById, submittedAt: po.submittedAt,
    approvedAt: po.approvedAt, approvedById: po.approvedById, rejectionReason: po.rejectionReason,
    items: po.items.map((i: any) => ({ id: i.id, productId: i.productId, sku: i.product.sku, name: i.product.name, unit: i.product.unit, quantity: i.quantity, receivedQty: i.receivedQty, unitCost: n(i.unitCost) })),
    approvals: po.approvals, receipts: po.receipts,
  };
}

export async function listPurchaseOrders(db: Db, user: AuthUser, q: { status?: PoStatus[]; facilityId?: string | null }) {
  assertCan(user, "procurement:read");
  const where = user.role === "VENDOR"
    ? { supplierId: user.supplierId ?? "none", status: { in: q.status?.length ? q.status : (["APPROVED", "PARTIALLY_RECEIVED", "COMPLETED"] as PoStatus[]) } }
    : { facilityId: { in: scopeFacilities(user, q.facilityId) }, ...(q.status?.length ? { status: { in: q.status } } : {}) };
  const rows = await db.purchaseOrder.findMany({ where, include: poInclude, orderBy: { createdAt: "desc" }, take: 200 });
  return rows.map(poOut);
}

export async function getPurchaseOrder(db: Db, user: AuthUser, id: string) {
  assertCan(user, "procurement:read");
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: poInclude });
  if (!po) throw notFound("Purchase order not found");
  if (user.role === "VENDOR") { if (po.supplierId !== user.supplierId || !["APPROVED", "PARTIALLY_RECEIVED", "COMPLETED"].includes(po.status)) throw notFound("Purchase order not found"); }
  else assertFacility(user, po.facilityId);
  return poOut(po);
}

export async function createPurchaseOrder(db: Db, user: AuthUser, input: { facilityId: string; supplierId: string; items: { productId: string; quantity: number; unitCost?: number }[]; expectedDate?: Date | null; notes?: string; source?: string }) {
  assertCan(user, "procurement:create");
  assertFacility(user, input.facilityId);
  if (!input.items.length) throw badRequest("A purchase order needs at least one item");
  if (new Set(input.items.map((i) => i.productId)).size !== input.items.length) throw badRequest("Each product can appear only once per purchase order");
  const supplier = await db.supplier.findUnique({ where: { id: input.supplierId } });
  if (!supplier || !supplier.active) throw notFound("Supplier not found or inactive");
  const products = await db.product.findMany({ where: { id: { in: input.items.map((i) => i.productId) }, archived: false } });
  if (products.length !== input.items.length) throw notFound("One or more products were not found");
  const priced = input.items.map((i) => ({ ...i, unitCost: i.unitCost ?? n(products.find((p) => p.id === i.productId)!.unitCost) }));
  const total = priced.reduce((s, i) => s + i.quantity * i.unitCost, 0);
  return db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.create({
      data: {
        number: poNumber(), facilityId: input.facilityId, supplierId: input.supplierId, status: "DRAFT", source: input.source ?? "manual",
        createdById: user.id, totalCost: round(total, 2), expectedDate: input.expectedDate ?? null, notes: input.notes ?? null,
        items: { create: priced.map((i) => ({ productId: i.productId, quantity: i.quantity, unitCost: i.unitCost })) },
      },
      include: poInclude,
    });
    await audit(tx, { userId: user.id, action: "procurement.po_created", entityType: "PurchaseOrder", entityId: po.id, facilityId: po.facilityId, details: { number: po.number, total: round(total, 2), source: po.source } });
    return poOut(po);
  });
}

type Action = "submit" | "approve" | "reject" | "cancel";
const TRANSITIONS: Record<Action, { from: PoStatus[]; to: PoStatus }> = {
  submit: { from: ["DRAFT"], to: "PENDING_APPROVAL" },
  approve: { from: ["PENDING_APPROVAL"], to: "APPROVED" },
  reject: { from: ["PENDING_APPROVAL"], to: "REJECTED" },
  cancel: { from: ["DRAFT", "PENDING_APPROVAL", "APPROVED"], to: "CANCELLED" },
};

export async function transitionPurchaseOrder(db: Db, user: AuthUser, id: string, action: Action, comment?: string) {
  const rule = TRANSITIONS[action];
  assertCan(user, action === "approve" || action === "reject" ? "procurement:approve" : "procurement:create");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${id} FOR UPDATE`;
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!po) throw notFound("Purchase order not found");
    assertFacility(user, po.facilityId);
    if (!rule.from.includes(po.status)) throw conflict(`Cannot ${action} a purchase order that is ${po.status.toLowerCase().replace("_", " ")}`);
    if (action === "cancel" && po.status === "APPROVED" && po.items.some((i) => i.receivedQty > 0)) throw conflict("Goods have already been received against this order");
    let selfApproved = false;
    if (action === "approve") {
      if (po.createdById === user.id) {
        if (user.role !== "SYSTEM_ADMIN") throw conflict("Separation of duties: you cannot approve a purchase order you created. Ask another approver.");
        selfApproved = true;
      }
    }
    if (action === "reject" && !comment?.trim()) throw badRequest("A reason is required to reject a purchase order");
    const now = new Date();
    const updated = await tx.purchaseOrder.update({
      where: { id },
      data: {
        status: rule.to,
        ...(action === "submit" ? { submittedAt: now } : {}),
        ...(action === "approve" ? { approvedAt: now, approvedById: user.id } : {}),
        ...(action === "reject" ? { rejectionReason: comment } : {}),
        ...(po.expectedDate || action !== "approve" ? {} : { expectedDate: addDays(now, 7) }),
      },
      include: poInclude,
    });
    if (action === "approve" || action === "reject") {
      await tx.procurementApproval.create({ data: { orderId: id, approverId: user.id, decision: action === "approve" ? "APPROVED" : "REJECTED", comment: comment ?? null } });
    }
    await audit(tx, { userId: user.id, action: `procurement.po_${action}`, entityType: "PurchaseOrder", entityId: id, facilityId: po.facilityId, details: { from: po.status, to: rule.to, comment, selfApproved } });
    return poOut(updated);
  });
}

export async function receiveGoods(db: Db, user: AuthUser, id: string, input: { notes?: string; items: { poItemId: string; quantity: number; batchNumber: string; expiryDate: Date; manufactureDate?: Date | null }[] }) {
  assertCan(user, "procurement:receive");
  if (!input.items.length) throw badRequest("Nothing to receive");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${id} FOR UPDATE`;
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!po) throw notFound("Purchase order not found");
    assertFacility(user, po.facilityId);
    if (po.status !== "APPROVED" && po.status !== "PARTIALLY_RECEIVED") throw conflict(`Goods can only be received against approved orders (this one is ${po.status.toLowerCase().replace("_", " ")})`);
    if (new Set(input.items.map((i) => i.poItemId)).size !== input.items.length) throw badRequest("Each order line can appear only once per receipt");
    const receipt = await tx.goodsReceipt.create({ data: { orderId: id, receivedById: user.id, notes: input.notes ?? null } });
    let orderedNow = 0, receivedNow = 0;
    for (const line of input.items) {
      const item = po.items.find((i) => i.id === line.poItemId);
      if (!item) throw badRequest("Receipt line does not belong to this purchase order");
      const outstanding = item.quantity - item.receivedQty;
      if (line.quantity > outstanding) throw conflict(`Cannot receive ${line.quantity}: only ${outstanding} outstanding on this line`);
      if (line.expiryDate <= startOfUtcDay(new Date())) throw badRequest("A received batch cannot already be expired");
      const { batch } = await receiveIntoBatch(tx, {
        productId: item.productId, facilityId: po.facilityId, batchNumber: line.batchNumber, expiryDate: line.expiryDate, manufactureDate: line.manufactureDate,
        quantity: line.quantity, unitCost: item.unitCost.toString(), supplierId: po.supplierId, reason: `Goods receipt for ${po.number}`, userId: user.id, referenceType: "purchase_order", referenceId: po.id,
      });
      await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { receivedQty: { increment: line.quantity } } });
      await tx.goodsReceiptItem.create({ data: { receiptId: receipt.id, poItemId: item.id, batchId: batch.id, quantity: line.quantity } });
      orderedNow += outstanding; receivedNow += line.quantity;
    }
    const items = await tx.purchaseOrderItem.findMany({ where: { orderId: id } });
    const complete = items.every((i) => i.receivedQty >= i.quantity);
    await tx.purchaseOrder.update({ where: { id }, data: { status: complete ? "COMPLETED" : "PARTIALLY_RECEIVED" } });
    await tx.supplierDelivery.create({
      data: { supplierId: po.supplierId, purchaseOrderId: po.id, createdAt: po.approvedAt ?? po.createdAt, expectedDate: po.expectedDate ?? addDays(po.approvedAt ?? po.createdAt, 7), deliveredDate: new Date(), orderedQty: orderedNow, receivedQty: receivedNow },
    });
    await audit(tx, { userId: user.id, action: "procurement.goods_received", entityType: "PurchaseOrder", entityId: id, facilityId: po.facilityId, details: { receiptId: receipt.id, received: receivedNow, complete } });
    const final = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: poInclude });
    return poOut(final);
  });
}
