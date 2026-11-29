import { Router } from "express";
import { z } from "zod";
import type { Db } from "../db";
import { requireCap, user } from "../middleware/auth";
import { parseBody, parseQuery } from "../middleware/validate";
import { audit } from "../services/audit";
import { getSupplier, listSuppliers, supplierPerformance } from "../services/suppliers";
import { notFound, ok, wrap } from "../utils/http";
import { assessmentSchema, supplierCreate, supplierPatch } from "../validators/schemas";

export function supplierRoutes(db: Db) {
  const r = Router();
  r.get("/suppliers", requireCap("suppliers:read"), wrap(async (req, res) => ok(res, await listSuppliers(db, user(req), parseQuery(z.object({ search: z.string().max(80).optional() }), req).search))));
  r.post("/suppliers", requireCap("suppliers:write"), wrap(async (req, res) => {
    const b = parseBody(supplierCreate, req);
    const s = await db.$transaction(async (tx) => {
      const created = await tx.supplier.create({ data: { code: b.code.toUpperCase(), name: b.name, category: b.category, tier: b.tier, contacts: b.contact ? { create: { ...b.contact, isPrimary: true } } : undefined, contracts: b.contract ? { create: b.contract } : undefined } });
      await audit(tx, { userId: user(req).id, action: "supplier.created", entityType: "Supplier", entityId: created.id, details: { name: created.name } });
      return created;
    });
    return ok(res, s, "Supplier created", 201);
  }));
  r.get("/suppliers/:id", requireCap("suppliers:read"), wrap(async (req, res) => ok(res, await getSupplier(db, user(req), req.params.id))));
  r.patch("/suppliers/:id", requireCap("suppliers:write"), wrap(async (req, res) => {
    const b = parseBody(supplierPatch, req);
    if (!(await db.supplier.findUnique({ where: { id: req.params.id } }))) throw notFound("Supplier not found");
    const s = await db.supplier.update({ where: { id: req.params.id }, data: b });
    await audit(db, { userId: user(req).id, action: "supplier.updated", entityType: "Supplier", entityId: s.id, details: { changed: Object.keys(b) } });
    return ok(res, s);
  }));
  r.get("/suppliers/:id/performance", requireCap("suppliers:read"), wrap(async (req, res) => ok(res, await supplierPerformance(db, user(req), req.params.id))));
  // Manually entered scorecard (separate from the calculated delivery metrics)
  r.post("/suppliers/:id/assessments", requireCap("suppliers:write"), wrap(async (req, res) => {
    const b = parseBody(assessmentSchema, req);
    if (!(await db.supplier.findUnique({ where: { id: req.params.id } }))) throw notFound("Supplier not found");
    const a = await db.supplierAssessment.create({ data: { supplierId: req.params.id, assessorId: user(req).id, ...b } });
    await audit(db, { userId: user(req).id, action: "supplier.assessed", entityType: "Supplier", entityId: req.params.id, details: { grade: b.grade } });
    return ok(res, a, "Assessment recorded", 201);
  }));
  return r;
}
