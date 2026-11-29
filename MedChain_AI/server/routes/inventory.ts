import { Router } from "express";
import type { Db } from "../db";
import { requireCap, user } from "../middleware/auth";
import { parseBody, parseQuery } from "../middleware/validate";
import { availableStock, key } from "../services/consumption";
import { CSV_TEMPLATE, commitCsv, previewCsv } from "../services/csvImport";
import { listBatches, listExpiryAlerts, redistributionTargets } from "../services/expiry";
import { addStock, adjustBatch, deductStock, recordWastage, transferStock } from "../services/inventory";
import { assertFacility, scopeFacilities } from "../services/permissions";
import { notFound, ok, wrap } from "../utils/http";
import { n } from "../utils/num";
import { addStockSchema, adjustSchema, csvBody, deductSchema, expiryQuery, facilityQuery, transferSchema, txnQuery, wastageSchema } from "../validators/schemas";
import { z } from "zod";

export function inventoryRoutes(db: Db) {
  const r = Router();

  r.get("/inventory", requireCap("inventory:read"), wrap(async (req, res) => {
    const u = user(req);
    const { facilityId } = parseQuery(facilityQuery, req);
    const facilityIds = scopeFacilities(u, facilityId);
    const lines = await db.facilityInventory.findMany({ where: { facilityId: { in: facilityIds }, product: { archived: false } }, include: { product: { include: { category: true } }, facility: true }, orderBy: { product: { name: "asc" } } });
    const stock = await availableStock(db, facilityIds);
    return ok(res, lines.map((l) => {
      const units = stock.get(key(l.productId, l.facilityId)) ?? 0;
      return { productId: l.productId, facilityId: l.facilityId, sku: l.product.sku, name: l.product.name, category: l.product.category.name, facility: l.facility.name, unit: l.product.unit, usableStock: units, minStock: l.minStock, maxStock: l.maxStock, reorderLevel: l.reorderLevel, value: units * n(l.product.unitCost), status: units === 0 ? "OUT" : l.reorderLevel > 0 && units < l.reorderLevel ? "LOW" : "OK" };
    }));
  }));

  r.post("/inventory/add", requireCap("inventory:write"), wrap(async (req, res) => ok(res, await addStock(db, user(req), parseBody(addStockSchema, req)), "Stock added", 201)));
  r.post("/inventory/deduct", requireCap("inventory:write"), wrap(async (req, res) => ok(res, await deductStock(db, user(req), parseBody(deductSchema, req)), "Stock deducted")));
  r.post("/inventory/adjust", requireCap("inventory:adjust"), wrap(async (req, res) => ok(res, await adjustBatch(db, user(req), parseBody(adjustSchema, req)), "Stock adjusted")));
  r.post("/inventory/transfers", requireCap("inventory:transfer"), wrap(async (req, res) => ok(res, await transferStock(db, user(req), parseBody(transferSchema, req)), "Transfer completed", 201)));
  r.post("/inventory/wastage", requireCap("inventory:wastage"), wrap(async (req, res) => ok(res, await recordWastage(db, user(req), parseBody(wastageSchema, req)), "Wastage recorded", 201)));

  r.get("/inventory/transactions", requireCap("inventory:read"), wrap(async (req, res) => {
    const u = user(req);
    const q = parseQuery(txnQuery, req);
    const where = { facilityId: { in: scopeFacilities(u, q.facilityId) }, ...(q.productId ? { productId: q.productId } : {}), ...(q.type ? { type: q.type } : {}) };
    const [items, total] = await Promise.all([
      db.inventoryTransaction.findMany({ where, include: { product: true, facility: true, batch: true }, orderBy: { occurredAt: "desc" }, take: q.limit, skip: q.offset }),
      db.inventoryTransaction.count({ where }),
    ]);
    return ok(res, { total, items: items.map((t) => ({ id: t.id, type: t.type, delta: t.delta, reason: t.reason, occurredAt: t.occurredAt, product: t.product.name, sku: t.product.sku, facility: t.facility.name, batchNumber: t.batch?.batchNumber ?? null, referenceType: t.referenceType })) });
  }));

  r.get("/inventory/import/template", requireCap("inventory:import"), (_req, res) => {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="inventory-import-template.csv"');
    res.send(CSV_TEMPLATE);
  });
  r.post("/inventory/import/preview", requireCap("inventory:import"), wrap(async (req, res) => ok(res, await previewCsv(db, user(req), parseBody(csvBody, req).csv))));
  r.post("/inventory/import/commit", requireCap("inventory:import"), wrap(async (req, res) => ok(res, await commitCsv(db, user(req), parseBody(csvBody, req).csv), "Import completed", 201)));

  // ---------------- batches
  r.get("/batches", requireCap("inventory:read"), wrap(async (req, res) => ok(res, await listBatches(db, user(req), parseQuery(expiryQuery, req)))));
  r.get("/batches/:id", requireCap("inventory:read"), wrap(async (req, res) => {
    const u = user(req);
    const b = await db.inventoryBatch.findUnique({ where: { id: req.params.id }, include: { product: true, facility: true, supplier: true, transactions: { orderBy: { occurredAt: "desc" }, take: 50 } } });
    if (!b) throw notFound("Batch not found");
    assertFacility(u, b.facilityId);
    return ok(res, b);
  }));
  r.patch("/batches/:id", requireCap("inventory:write"), wrap(async (req, res) => {
    const u = user(req);
    const body = parseBody(z.object({ manufactureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), supplierId: z.string().max(40).nullable().optional(), unitCost: z.number().nonnegative().optional() }), req);
    const b = await db.inventoryBatch.findUnique({ where: { id: req.params.id } });
    if (!b) throw notFound("Batch not found");
    assertFacility(u, b.facilityId);
    const updated = await db.inventoryBatch.update({ where: { id: b.id }, data: { ...(body.manufactureDate !== undefined ? { manufactureDate: body.manufactureDate ? new Date(`${body.manufactureDate}T00:00:00Z`) : null } : {}), ...(body.supplierId !== undefined ? { supplierId: body.supplierId } : {}), ...(body.unitCost !== undefined ? { unitCost: body.unitCost } : {}) } });
    return ok(res, updated);
  }));

  // ---------------- expiry
  r.get("/expiry/batches", requireCap("inventory:read"), wrap(async (req, res) => ok(res, await listBatches(db, user(req), parseQuery(expiryQuery, req)))));
  r.get("/expiry/alerts", requireCap("inventory:read"), wrap(async (req, res) => ok(res, await listExpiryAlerts(db, user(req), parseQuery(facilityQuery, req).facilityId))));
  r.get("/expiry/batches/:id/targets", requireCap("inventory:transfer"), wrap(async (req, res) => ok(res, await redistributionTargets(db, user(req), req.params.id))));
  return r;
}
