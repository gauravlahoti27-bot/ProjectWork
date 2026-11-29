import bcrypt from "bcryptjs";
import { Router } from "express";
import type { Db } from "../db";
import { requireCap, user } from "../middleware/auth";
import { parseBody, parseQuery } from "../middleware/validate";
import { audit } from "../services/audit";
import { availableStock, key } from "../services/consumption";
import { assertFacility, scopeFacilities } from "../services/permissions";
import { conflict, notFound, ok, wrap } from "../utils/http";
import { n } from "../utils/num";
import { facilityCreate, facilityPatch, levelsSchema, productCreate, productUpdate, userCreate, userPatch } from "../validators/schemas";
import { z } from "zod";

export function catalogRoutes(db: Db) {
  const r = Router();

  // ---------------- facilities
  r.get("/facilities", wrap(async (req, res) => {
    const u = user(req);
    const rows = await db.facility.findMany({ where: { id: { in: u.facilityIds } }, orderBy: { name: "asc" } });
    return ok(res, rows);
  }));
  r.post("/facilities", requireCap("facilities:manage"), wrap(async (req, res) => {
    const u = user(req);
    const body = parseBody(facilityCreate, req);
    const f = await db.$transaction(async (tx) => {
      const created = await tx.facility.create({ data: body });
      if (!u.allFacilities) await tx.userFacilityAccess.create({ data: { userId: u.id, facilityId: created.id } });
      await audit(tx, { userId: u.id, action: "facility.created", entityType: "Facility", entityId: created.id, facilityId: created.id, details: { code: created.code } });
      return created;
    });
    return ok(res, f, "Facility created", 201);
  }));
  r.patch("/facilities/:id", requireCap("facilities:manage"), wrap(async (req, res) => {
    const u = user(req);
    assertFacility(u, req.params.id);
    const f = await db.facility.update({ where: { id: req.params.id }, data: parseBody(facilityPatch, req) });
    await audit(db, { userId: u.id, action: "facility.updated", entityType: "Facility", entityId: f.id, facilityId: f.id });
    return ok(res, f);
  }));

  // ---------------- users (system administrators only)
  r.get("/users", requireCap("users:manage"), wrap(async (_req, res) => {
    const rows = await db.user.findMany({ include: { facilities: true }, orderBy: { name: "asc" } });
    return ok(res, rows.map((x) => ({ id: x.id, email: x.email, name: x.name, role: x.role, active: x.active, supplierId: x.supplierId, facilityIds: x.facilities.map((f) => f.facilityId), lastLoginAt: x.lastLoginAt })));
  }));
  r.post("/users", requireCap("users:manage"), wrap(async (req, res) => {
    const body = parseBody(userCreate, req);
    if (body.role === "VENDOR" && !body.supplierId) throw conflict("Vendor accounts must be linked to a supplier");
    const created = await db.$transaction(async (tx) => {
      const x = await tx.user.create({ data: { email: body.email, name: body.name, role: body.role, supplierId: body.supplierId, passwordHash: await bcrypt.hash(body.password, 12), facilities: { create: body.facilityIds.map((facilityId) => ({ facilityId })) } } });
      await audit(tx, { userId: user(req).id, action: "user.created", entityType: "User", entityId: x.id, details: { role: x.role, facilityIds: body.facilityIds } });
      return x;
    });
    return ok(res, { id: created.id, email: created.email, role: created.role }, "User created", 201);
  }));
  r.patch("/users/:id", requireCap("users:manage"), wrap(async (req, res) => {
    const body = parseBody(userPatch, req);
    const existing = await db.user.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("User not found");
    if (existing.id === user(req).id && (body.active === false || (body.role && body.role !== existing.role))) throw conflict("You cannot deactivate or change the role of your own account");
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: existing.id }, data: { name: body.name, role: body.role, active: body.active, ...(body.password ? { passwordHash: await bcrypt.hash(body.password, 12) } : {}) } });
      if (body.facilityIds) {
        await tx.userFacilityAccess.deleteMany({ where: { userId: existing.id } });
        await tx.userFacilityAccess.createMany({ data: body.facilityIds.map((facilityId) => ({ userId: existing.id, facilityId })) });
      }
      if (body.active === false || body.password || body.role) await tx.userSession.deleteMany({ where: { userId: existing.id } }); // force re-login after permission changes
      await audit(tx, { userId: user(req).id, action: "user.updated", entityType: "User", entityId: existing.id, details: { changed: Object.keys(body).filter((k) => k !== "password"), passwordChanged: Boolean(body.password) } });
    });
    return ok(res, { id: existing.id });
  }));

  // ---------------- categories & products
  r.get("/products/categories", requireCap("inventory:read"), wrap(async (_req, res) => ok(res, await db.productCategory.findMany({ orderBy: { name: "asc" } }))));
  r.post("/products/categories", requireCap("products:write"), wrap(async (req, res) => {
    const { name } = parseBody(z.object({ name: z.string().trim().min(2).max(60) }), req);
    return ok(res, await db.productCategory.create({ data: { name } }), "Category created", 201);
  }));

  r.get("/products", requireCap("inventory:read"), wrap(async (req, res) => {
    const u = user(req);
    const q = parseQuery(z.object({ search: z.string().max(80).optional(), categoryId: z.string().max(40).optional(), archived: z.enum(["true", "false"]).default("false"), facilityId: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(200).default(100), offset: z.coerce.number().int().min(0).default(0) }), req);
    const where = { archived: q.archived === "true", ...(q.categoryId ? { categoryId: q.categoryId } : {}), ...(q.search ? { OR: [{ name: { contains: q.search, mode: "insensitive" as const } }, { sku: { contains: q.search, mode: "insensitive" as const } }, { genericName: { contains: q.search, mode: "insensitive" as const } }] } : {}) };
    const [rows, total] = await Promise.all([db.product.findMany({ where, include: { category: true }, orderBy: { name: "asc" }, take: q.limit, skip: q.offset }), db.product.count({ where })]);
    const facilityIds = scopeFacilities(u, q.facilityId);
    const stock = await availableStock(db, facilityIds);
    return ok(res, { total, items: rows.map((p) => ({ id: p.id, sku: p.sku, name: p.name, genericName: p.genericName, ndc: p.ndc, category: p.category.name, categoryId: p.categoryId, unit: p.unit, storage: p.storage, unitCost: n(p.unitCost), minOrderQty: p.minOrderQty, archived: p.archived, usableStock: facilityIds.reduce((s, f) => s + (stock.get(key(p.id, f)) ?? 0), 0) })) });
  }));
  r.post("/products", requireCap("products:write"), wrap(async (req, res) => {
    const u = user(req);
    const body = parseBody(productCreate, req);
    const p = await db.$transaction(async (tx) => {
      const created = await tx.product.create({ data: body });
      await audit(tx, { userId: u.id, action: "product.created", entityType: "Product", entityId: created.id, details: { sku: created.sku } });
      return created;
    });
    return ok(res, p, "Product created", 201);
  }));
  r.get("/products/:id", requireCap("inventory:read"), wrap(async (req, res) => {
    const u = user(req);
    const p = await db.product.findUnique({ where: { id: req.params.id }, include: { category: true, inventory: { where: { facilityId: { in: u.facilityIds } }, include: { facility: true } }, batches: { where: { facilityId: { in: u.facilityIds }, quantity: { gt: 0 } }, orderBy: { expiryDate: "asc" }, include: { facility: true } } } });
    if (!p) throw notFound("Product not found");
    return ok(res, p);
  }));
  r.patch("/products/:id", requireCap("products:write"), wrap(async (req, res) => {
    const body = parseBody(productUpdate, req);
    const p = await db.product.update({ where: { id: req.params.id }, data: body });
    await audit(db, { userId: user(req).id, action: "product.updated", entityType: "Product", entityId: p.id, details: { changed: Object.keys(body) } });
    return ok(res, p);
  }));
  r.post("/products/:id/archive", requireCap("products:write"), wrap(async (req, res) => {
    const { archived } = parseBody(z.object({ archived: z.boolean().default(true) }), req);
    const p = await db.product.update({ where: { id: req.params.id }, data: { archived } });
    await audit(db, { userId: user(req).id, action: archived ? "product.archived" : "product.restored", entityType: "Product", entityId: p.id });
    return ok(res, p);
  }));
  r.put("/products/:id/levels", requireCap("products:write"), wrap(async (req, res) => {
    const u = user(req);
    const body = parseBody(levelsSchema, req);
    assertFacility(u, body.facilityId);
    const { facilityId, ...levels } = body;
    const row = await db.facilityInventory.upsert({ where: { productId_facilityId: { productId: req.params.id, facilityId } }, create: { productId: req.params.id, facilityId, ...levels }, update: levels });
    await audit(db, { userId: u.id, action: "inventory.levels_set", entityType: "FacilityInventory", entityId: row.id, facilityId, details: levels });
    return ok(res, row);
  }));
  return r;
}
