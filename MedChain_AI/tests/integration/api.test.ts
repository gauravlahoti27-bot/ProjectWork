import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addConsumption, boot, future, hasDb, login, resetDb, seedWorld, PASSWORD } from "../helpers";

const d = hasDb ? describe : describe.skip;

d("API integration", () => {
  let ctx: Awaited<ReturnType<typeof boot>>;
  let w: Awaited<ReturnType<typeof seedWorld>>;
  beforeAll(async () => { ctx = await boot(); });
  afterAll(async () => { await ctx.db.$disconnect(); });
  beforeEach(async () => { await resetDb(ctx.db); w = await seedWorld(ctx.db); });

  const addBatch = (c: any, over: Record<string, unknown> = {}) =>
    c.post("/api/inventory/add", { productId: w.para.id, facilityId: w.fa.id, batchNumber: "B1", expiryDate: future(200), quantity: 100, ...over });

  describe("authentication, sessions and CSRF", () => {
    it("rejects unauthenticated requests and wrong passwords", async () => {
      expect((await request(ctx.app).get("/api/products")).status).toBe(401);
      const bad = await request(ctx.app).post("/api/auth/login").send({ email: "admin@t.test", password: "wrong" });
      expect(bad.status).toBe(401);
      expect(bad.body).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
      expect((await request(ctx.app).post("/api/auth/login").send({ email: "nobody@t.test", password: PASSWORD })).status).toBe(401);
    });
    it("stores only a hash of the session token, sets an httpOnly cookie and never exposes the password hash", async () => {
      const res = await request(ctx.app).post("/api/auth/login").send({ email: "admin@t.test", password: PASSWORD });
      expect(res.status).toBe(200);
      const cookie = String(res.headers["set-cookie"]);
      expect(cookie).toMatch(/mc_sid=/);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
      const token = /mc_sid=([^;]+)/.exec(cookie)![1];
      const sessions = await ctx.db.userSession.findMany();
      expect(sessions).toHaveLength(1);
      expect(sessions[0].tokenHash).not.toBe(token);
      const pw = await ctx.db.user.findUnique({ where: { email: "admin@t.test" } });
      expect(pw!.passwordHash).toMatch(/^\$2[aby]\$/);
    });
    it("requires the CSRF token on state-changing requests", async () => {
      const c = await login(ctx.app, "manager@t.test");
      const noToken = await c.agent.post("/api/inventory/add").send({});
      expect(noToken.status).toBe(403);
      expect(noToken.body.error.message).toMatch(/CSRF/);
      expect((await c.agent.post("/api/inventory/add").set("X-CSRF-Token", "x".repeat(64)).send({})).status).toBe(403);
    });
    it("logout destroys the session", async () => {
      const c = await login(ctx.app, "manager@t.test");
      expect((await c.get("/api/auth/me")).status).toBe(200);
      expect((await c.post("/api/auth/logout")).status).toBe(200);
      expect((await c.get("/api/auth/me")).status).toBe(401);
      expect(await ctx.db.userSession.count()).toBe(0);
    });
    it("rejects expired sessions and deactivated users", async () => {
      const c = await login(ctx.app, "manager@t.test");
      await ctx.db.userSession.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await c.get("/api/auth/me")).status).toBe(401);
      const c2 = await login(ctx.app, "pharmacist@t.test");
      await ctx.db.user.update({ where: { email: "pharmacist@t.test" }, data: { active: false } });
      expect((await c2.get("/api/auth/me")).status).toBe(401);
      expect((await request(ctx.app).post("/api/auth/login").send({ email: "pharmacist@t.test", password: PASSWORD })).status).toBe(401);
    });
    it("health endpoint is public and reports the database", async () => {
      const r = await request(ctx.app).get("/api/health");
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ status: "ok", database: "connected", ai: "not configured" });
    });
  });

  describe("authorization (roles and facilities)", () => {
    it("pharmacists cannot adjust stock, create POs, or run analytics", async () => {
      const c = await login(ctx.app, "pharmacist@t.test");
      expect((await addBatch(c)).status).toBe(201); // may receive stock at own facility
      const batch = await ctx.db.inventoryBatch.findFirstOrThrow();
      expect((await c.post("/api/inventory/adjust", { batchId: batch.id, newQuantity: 5, reason: "recount" })).status).toBe(403);
      expect((await c.post("/api/purchase-orders", { facilityId: w.fa.id, supplierId: w.sup.id, items: [{ productId: w.para.id, quantity: 10 }] })).status).toBe(403);
      expect((await c.get("/api/stock-out")).status).toBe(403);
    });
    it("users cannot touch facilities they are not assigned to (server-side check)", async () => {
      const c = await login(ctx.app, "pharmacist@t.test"); // only FA
      const r = await addBatch(c, { facilityId: w.fb.id });
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe("FORBIDDEN");
      expect((await c.get(`/api/inventory?facilityId=${w.fb.id}`)).status).toBe(403);
      const inv = await c.get("/api/inventory");
      expect(inv.body.data.every((x: any) => x.facilityId === w.fa.id)).toBe(true);
      const m = await login(ctx.app, "manager@t.test");
      expect((await m.get(`/api/inventory?facilityId=${w.fc.id}`)).status).toBe(403); // FC is nobody's but admin's
    });
    it("system admin sees every facility; others only their own", async () => {
      expect((await (await login(ctx.app, "admin@t.test")).get("/api/facilities")).body.data).toHaveLength(3);
      expect((await (await login(ctx.app, "manager@t.test")).get("/api/facilities")).body.data).toHaveLength(2);
      expect((await (await login(ctx.app, "pharmacist@t.test")).get("/api/facilities")).body.data).toHaveLength(1);
    });
    it("only system admins manage users; permission changes force re-login", async () => {
      const mgr = await login(ctx.app, "manager@t.test");
      expect((await mgr.get("/api/users")).status).toBe(403);
      const admin = await login(ctx.app, "admin@t.test");
      expect((await admin.get("/api/users")).body.data).toHaveLength(5);
      const phId = w.users.pharmacist.id;
      const ph = await login(ctx.app, "pharmacist@t.test");
      expect((await admin.patch(`/api/users/${phId}`, { role: "INVENTORY_MANAGER" })).status).toBe(200);
      expect((await ph.get("/api/auth/me")).status).toBe(401);
      expect((await admin.patch(`/api/users/${w.users.admin.id}`, { active: false })).status).toBe(409); // cannot lock yourself out
      expect((await admin.post("/api/users", { email: "n@t.test", name: "New", password: "short", role: "PHARMACIST" })).status).toBe(400);
    });
    it("vendors only see their own approved orders and cannot use inventory APIs", async () => {
      const mk = (supplierId: string, number: string, status: any) => ctx.db.purchaseOrder.create({ data: { number, status, supplierId, facilityId: w.fa.id, createdById: w.users.manager.id, totalCost: 10, items: { create: [{ productId: w.para.id, quantity: 10, unitCost: 1 }] } } });
      await mk(w.sup.id, "PO-MINE", "APPROVED"); await mk(w.sup.id, "PO-DRAFT", "DRAFT"); await mk(w.sup2.id, "PO-OTHER", "APPROVED");
      const v = await login(ctx.app, "vendor@t.test");
      const list = await v.get("/api/purchase-orders");
      expect(list.body.data.map((p: any) => p.number)).toEqual(["PO-MINE"]);
      const other = await ctx.db.purchaseOrder.findUniqueOrThrow({ where: { number: "PO-OTHER" } });
      expect((await v.get(`/api/purchase-orders/${other.id}`)).status).toBe(404);
      expect((await v.get("/api/inventory")).status).toBe(403);
      expect((await v.get(`/api/suppliers/${w.sup2.id}`)).status).toBe(403);
      expect((await v.get("/api/suppliers")).body.data).toHaveLength(1);
    });
  });

  describe("products", () => {
    it("creates, edits, validates, searches and archives", async () => {
      const m = await login(ctx.app, "manager@t.test");
      const body = { sku: "NEW-1", name: "New Drug", categoryId: w.cat.id, unit: "vial", unitCost: 12.5 };
      const created = await m.post("/api/products", body);
      expect(created.status).toBe(201);
      expect((await m.post("/api/products", body)).status).toBe(409); // duplicate SKU
      expect((await m.post("/api/products", { ...body, sku: "X", unitCost: -1 })).status).toBe(400);
      const id = created.body.data.id;
      expect((await m.patch(`/api/products/${id}`, { name: "Renamed" })).body.data.name).toBe("Renamed");
      expect((await m.get("/api/products?search=renam")).body.data.items).toHaveLength(1);
      await m.post(`/api/products/${id}/archive`, { archived: true });
      expect((await m.get("/api/products?search=renam")).body.data.items).toHaveLength(0);
      expect((await m.get("/api/products?archived=true")).body.data.items).toHaveLength(1);
      expect((await (await login(ctx.app, "pharmacist@t.test")).post("/api/products", body)).status).toBe(403);
    });
    it("validates stock levels", async () => {
      const m = await login(ctx.app, "manager@t.test");
      expect((await m.put(`/api/products/${w.para.id}/levels`, { facilityId: w.fa.id, minStock: 100, maxStock: 50, reorderLevel: 10 })).status).toBe(400);
      expect((await m.put(`/api/products/${w.para.id}/levels`, { facilityId: w.fa.id, minStock: 5, maxStock: 500, reorderLevel: 60, safetyStock: 10 })).status).toBe(200);
    });
  });

  describe("inventory, batches and transactions", () => {
    it("adds stock into batches and writes a transaction + audit record", async () => {
      const m = await login(ctx.app, "manager@t.test");
      const r = await addBatch(m);
      expect(r.status).toBe(201);
      const again = await addBatch(m, { quantity: 50 }); // same batch number, same expiry -> top-up
      expect(again.body.data.quantity).toBe(150);
      expect(await ctx.db.inventoryBatch.count()).toBe(1);
      const txns = await ctx.db.inventoryTransaction.findMany({ orderBy: { createdAt: "asc" } });
      expect(txns.map((t) => [t.type, t.delta])).toEqual([["RECEIPT", 100], ["RECEIPT", 50]]);
      expect(await ctx.db.auditLog.count({ where: { action: "inventory.stock_added" } })).toBe(2);
    });
    it("rejects bad stock-in input and same batch number with a different expiry (traceability)", async () => {
      const m = await login(ctx.app, "manager@t.test");
      expect((await addBatch(m, { quantity: 0 })).status).toBe(400);
      expect((await addBatch(m, { expiryDate: "2020-01-01" })).status).toBe(400);
      expect((await addBatch(m, { expiryDate: "2026-02-30" })).status).toBe(400);
      expect((await addBatch(m, { manufactureDate: future(300) })).status).toBe(400);
      await addBatch(m);
      const conflict = await addBatch(m, { expiryDate: future(300) });
      expect(conflict.status).toBe(409);
    });
    it("deducts first-expiry-first-out across batches and never goes negative", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { batchNumber: "LATE", expiryDate: future(300), quantity: 100 });
      await addBatch(m, { batchNumber: "EARLY", expiryDate: future(60), quantity: 40 });
      const r = await m.post("/api/inventory/deduct", { productId: w.para.id, facilityId: w.fa.id, quantity: 70 });
      expect(r.status).toBe(200);
      const byNumber = Object.fromEntries((await ctx.db.inventoryBatch.findMany()).map((b) => [b.batchNumber, b.quantity]));
      expect(byNumber).toEqual({ EARLY: 0, LATE: 70 });
      const over = await m.post("/api/inventory/deduct", { productId: w.para.id, facilityId: w.fa.id, quantity: 71 });
      expect(over.status).toBe(409);
      expect(over.body.error.message).toMatch(/Insufficient stock/);
      expect((await ctx.db.inventoryBatch.findMany()).every((b) => b.quantity >= 0)).toBe(true);
      expect(await ctx.db.inventoryBatch.aggregate({ _sum: { quantity: true } }).then((x) => x._sum.quantity)).toBe(70); // failed request changed nothing
    });
    it("cannot issue expired stock", async () => {
      await ctx.db.inventoryBatch.create({ data: { productId: w.para.id, facilityId: w.fa.id, batchNumber: "OLD", expiryDate: new Date(Date.now() - 86_400_000), quantity: 50, initialQuantity: 50, unitCost: 2 } });
      const m = await login(ctx.app, "manager@t.test");
      expect((await m.post("/api/inventory/deduct", { productId: w.para.id, facilityId: w.fa.id, quantity: 5 })).status).toBe(409);
    });
    it("is safe under concurrent deductions (no overselling)", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 100 });
      const results = await Promise.all(Array.from({ length: 8 }, () => m.post("/api/inventory/deduct", { productId: w.para.id, facilityId: w.fa.id, quantity: 20 })));
      expect(results.filter((r) => r.status === 200)).toHaveLength(5);
      expect(results.filter((r) => r.status === 409)).toHaveLength(3);
      expect((await ctx.db.inventoryBatch.findFirstOrThrow()).quantity).toBe(0);
    });
    it("adjustments need a reason, are recorded, and cannot be negative", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m);
      const batch = await ctx.db.inventoryBatch.findFirstOrThrow();
      expect((await m.post("/api/inventory/adjust", { batchId: batch.id, newQuantity: 90, reason: "" })).status).toBe(400);
      expect((await m.post("/api/inventory/adjust", { batchId: batch.id, newQuantity: -1, reason: "typo" })).status).toBe(400);
      expect((await m.post("/api/inventory/adjust", { batchId: batch.id, newQuantity: 90, reason: "cycle count" })).status).toBe(200);
      const adj = await ctx.db.stockAdjustment.findFirstOrThrow();
      expect([adj.previousQty, adj.newQty]).toEqual([100, 90]);
      expect((await ctx.db.inventoryTransaction.findFirstOrThrow({ where: { type: "ADJUSTMENT" } })).delta).toBe(-10);
    });
    it("transfers keep batch identity, update both facilities and block impossible moves", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { batchNumber: "TR1", quantity: 100 });
      const src = await ctx.db.inventoryBatch.findFirstOrThrow();
      const ok = await m.post("/api/inventory/transfers", { batchId: src.id, toFacilityId: w.fb.id, quantity: 30 });
      expect(ok.status).toBe(201);
      const batches = await ctx.db.inventoryBatch.findMany({ orderBy: { facilityId: "asc" } });
      const at = (id: string) => batches.find((b) => b.facilityId === id)!;
      expect(at(w.fa.id).quantity).toBe(70);
      expect(at(w.fb.id)).toMatchObject({ quantity: 30, batchNumber: "TR1" });
      expect(at(w.fb.id).expiryDate.getTime()).toBe(src.expiryDate.getTime());
      expect((await ctx.db.inventoryTransaction.findMany({ where: { type: { in: ["TRANSFER_OUT", "TRANSFER_IN"] } } })).reduce((s, t) => s + t.delta, 0)).toBe(0);
      expect(await ctx.db.stockTransfer.count()).toBe(1);
      expect((await m.post("/api/inventory/transfers", { batchId: src.id, toFacilityId: w.fb.id, quantity: 71 })).status).toBe(409); // more than available
      expect((await m.post("/api/inventory/transfers", { batchId: src.id, toFacilityId: w.fa.id, quantity: 1 })).status).toBe(400); // same facility
      expect((await m.post("/api/inventory/transfers", { batchId: src.id, toFacilityId: "nope", quantity: 1 })).status).toBe(404);
    });
    it("refuses cold-chain products to facilities without cold storage, and near-expiry transfers", async () => {
      const admin = await login(ctx.app, "admin@t.test");
      await ctx.db.inventoryBatch.create({ data: { productId: w.insulin.id, facilityId: w.fb.id, batchNumber: "COLD1", expiryDate: new Date(Date.now() + 90 * 86_400_000), quantity: 50, initialQuantity: 50, unitCost: 500 } });
      const cold = await ctx.db.inventoryBatch.findFirstOrThrow({ where: { batchNumber: "COLD1" } });
      const r = await admin.post("/api/inventory/transfers", { batchId: cold.id, toFacilityId: w.fc.id, quantity: 5 });
      expect(r.status).toBe(409);
      expect(r.body.error.message).toMatch(/cold-chain/);
      const soon = await ctx.db.inventoryBatch.create({ data: { productId: w.para.id, facilityId: w.fa.id, batchNumber: "SOON", expiryDate: new Date(Date.now() + 12 * 3_600_000), quantity: 10, initialQuantity: 10, unitCost: 2 } });
      expect((await admin.post("/api/inventory/transfers", { batchId: soon.id, toFacilityId: w.fb.id, quantity: 5 })).status).toBe(409);
    });
    it("records wastage against a batch without exceeding its quantity", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 20 });
      const b = await ctx.db.inventoryBatch.findFirstOrThrow();
      expect((await m.post("/api/inventory/wastage", { batchId: b.id, quantity: 21, reason: "expired" })).status).toBe(409);
      const ok = await m.post("/api/inventory/wastage", { batchId: b.id, quantity: 8, reason: "damaged" });
      expect(ok.status).toBe(201);
      expect(ok.body.data.value).toBe(16);
      expect((await ctx.db.inventoryBatch.findFirstOrThrow()).quantity).toBe(12);
    });
    it("the batch ledger always equals the batch quantity", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 200 });
      const b = await ctx.db.inventoryBatch.findFirstOrThrow();
      await m.post("/api/inventory/deduct", { productId: w.para.id, facilityId: w.fa.id, quantity: 35 });
      await m.post("/api/inventory/adjust", { batchId: b.id, newQuantity: 150, reason: "count" });
      await m.post("/api/inventory/wastage", { batchId: b.id, quantity: 10, reason: "damaged" });
      await m.post("/api/inventory/transfers", { batchId: b.id, toFacilityId: w.fb.id, quantity: 40 });
      for (const batch of await ctx.db.inventoryBatch.findMany()) {
        const ledger = await ctx.db.inventoryTransaction.aggregate({ where: { batchId: batch.id }, _sum: { delta: true } });
        expect(ledger._sum.delta).toBe(batch.quantity);
      }
    });
  });

  describe("purchase order workflow", () => {
    const newPo = (c: any, qty = 100) => c.post("/api/procurement/purchase-orders", { facilityId: w.fa.id, supplierId: w.sup.id, items: [{ productId: w.para.id, quantity: qty }] });
    it("runs draft → submit → approve → receive and updates inventory", async () => {
      const mgr = await login(ctx.app, "manager@t.test");
      const hosp = await login(ctx.app, "hospital@t.test");
      const created = await newPo(mgr, 100);
      expect(created.status).toBe(201);
      expect(created.body.data).toMatchObject({ status: "DRAFT", totalCost: 200 });
      const id = created.body.data.id;
      expect((await mgr.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "approve" })).status).toBe(403); // managers cannot approve
      expect((await mgr.post(`/api/procurement/purchase-orders/${id}/receive`, { items: [] })).status).toBe(400);
      expect((await hosp.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "approve" })).status).toBe(409); // not submitted yet
      expect((await mgr.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "submit" })).body.data.status).toBe("PENDING_APPROVAL");
      expect((await mgr.post(`/api/procurement/purchase-orders/${id}/receive`, { items: [{ poItemId: "x", quantity: 1, batchNumber: "Z", expiryDate: future(100) }] })).status).toBe(409); // not approved
      const approved = await hosp.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "approve", comment: "ok" });
      expect(approved.body.data).toMatchObject({ status: "APPROVED" });
      const itemId = approved.body.data.items[0].id;
      expect(await ctx.db.procurementApproval.count({ where: { orderId: id, decision: "APPROVED" } })).toBe(1);

      const part = await mgr.post(`/api/procurement/purchase-orders/${id}/receive`, { items: [{ poItemId: itemId, quantity: 60, batchNumber: "RCV-1", expiryDate: future(365) }] });
      expect(part.status).toBe(201);
      expect(part.body.data.status).toBe("PARTIALLY_RECEIVED");
      expect((await ctx.db.inventoryBatch.findFirstOrThrow({ where: { batchNumber: "RCV-1" } })).quantity).toBe(60);
      const tooMuch = await mgr.post(`/api/procurement/purchase-orders/${id}/receive`, { items: [{ poItemId: itemId, quantity: 41, batchNumber: "RCV-2", expiryDate: future(365) }] });
      expect(tooMuch.status).toBe(409);
      expect(await ctx.db.inventoryBatch.count({ where: { batchNumber: "RCV-2" } })).toBe(0); // rolled back
      const rest = await mgr.post(`/api/procurement/purchase-orders/${id}/receive`, { items: [{ poItemId: itemId, quantity: 40, batchNumber: "RCV-2", expiryDate: future(365) }] });
      expect(rest.body.data.status).toBe("COMPLETED");
      expect(await ctx.db.inventoryBatch.aggregate({ _sum: { quantity: true } }).then((x) => x._sum.quantity)).toBe(100);
      expect(await ctx.db.supplierDelivery.count({ where: { supplierId: w.sup.id } })).toBe(2); // supplier metrics come from real receipts
      expect((await mgr.post(`/api/procurement/purchase-orders/${id}/receive`, { items: [{ poItemId: itemId, quantity: 1, batchNumber: "RCV-3", expiryDate: future(365) }] })).status).toBe(409);
    });
    it("enforces separation of duties on approval; admins may self-approve (audited)", async () => {
      const hosp = await login(ctx.app, "hospital@t.test");
      const id = (await newPo(hosp)).body.data.id;
      await hosp.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "submit" });
      const self = await hosp.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "approve" });
      expect(self.status).toBe(409);
      expect(self.body.error.message).toMatch(/Separation of duties/);
      const admin = await login(ctx.app, "admin@t.test");
      expect((await admin.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "approve" })).status).toBe(200);
    });
    it("rejection needs a reason; cancelled/rejected orders are final", async () => {
      const mgr = await login(ctx.app, "manager@t.test");
      const hosp = await login(ctx.app, "hospital@t.test");
      const id = (await newPo(mgr)).body.data.id;
      await mgr.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "submit" });
      expect((await hosp.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "reject" })).status).toBe(400);
      expect((await hosp.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "reject", comment: "too much" })).body.data.status).toBe("REJECTED");
      expect((await mgr.patch(`/api/procurement/purchase-orders/${id}/status`, { action: "submit" })).status).toBe(409);
    });
    it("validates order contents and facility access", async () => {
      const mgr = await login(ctx.app, "manager@t.test");
      expect((await mgr.post("/api/purchase-orders", { facilityId: w.fa.id, supplierId: w.sup.id, items: [] })).status).toBe(400);
      expect((await mgr.post("/api/purchase-orders", { facilityId: w.fa.id, supplierId: w.sup.id, items: [{ productId: w.para.id, quantity: 5 }, { productId: w.para.id, quantity: 5 }] })).status).toBe(400);
      expect((await mgr.post("/api/purchase-orders", { facilityId: w.fc.id, supplierId: w.sup.id, items: [{ productId: w.para.id, quantity: 5 }] })).status).toBe(403);
      expect((await mgr.post("/api/purchase-orders", { facilityId: w.fa.id, supplierId: "nope", items: [{ productId: w.para.id, quantity: 5 }] })).status).toBe(404);
    });
  });

  describe("analytics modules", () => {
    it("forecast: says 'insufficient data' for short history and stores a real forecast for long history", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addConsumption(ctx.db, { productId: w.para.id, facilityId: w.fa.id, days: 15, perDay: () => 40 });
      const short = await m.post("/api/forecasts/generate", { productId: w.para.id, horizonDays: 14 });
      expect(short.body.data).toMatchObject({ sufficientData: false });
      expect(short.body.data.note).toMatch(/not enough history/i);
      await ctx.db.inventoryTransaction.deleteMany();
      await addConsumption(ctx.db, { productId: w.para.id, facilityId: w.fa.id, days: 120, perDay: (i) => 50 + (i % 7) * 3 });
      const long = await m.post("/api/forecasts/generate", { productId: w.para.id, horizonDays: 30 });
      expect(long.status).toBe(201);
      expect(long.body.data).toMatchObject({ sufficientData: true, horizonDays: 30, modelVersion: expect.any(String) });
      expect(long.body.data.series).toHaveLength(30);
      const list = await m.get("/api/forecasts?horizonDays=30");
      const row = list.body.data.rows.find((r: any) => r.productId === w.para.id);
      expect(row.forecastTotal).toBeGreaterThan(1000);
      expect(row.forecastTotal).toBeLessThan(2400);
      expect(row.backtestAccuracy).toBeGreaterThan(0.8);
      const detail = await m.get(`/api/forecasts/${long.body.data.id}`);
      expect(detail.body.data.history).toHaveLength(90);
      expect((await m.get("/api/forecasts?horizonDays=5")).status).toBe(400);
      expect((await m.post("/api/forecasts/generate", { productId: w.para.id, horizonDays: 30, facilityId: w.fc.id })).status).toBe(403);
    });
    it("stock-out: combines stock, consumption, incoming orders and lead time", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 100 });
      await addConsumption(ctx.db, { productId: w.para.id, facilityId: w.fa.id, days: 30, perDay: () => 20 });
      const r = await m.post("/api/stock-out/analyze", {});
      expect(r.body.data.analysed).toBeGreaterThan(0);
      let row = (await m.get(`/api/stock-out?facilityId=${w.fa.id}`)).body.data.rows.find((x: any) => x.productId === w.para.id);
      expect(row).toMatchObject({ available: 100, dailyConsumption: 20, daysRemaining: 5, level: "CRITICAL", leadTimeDays: 7 });
      expect(row.explanation).toMatch(/lead time/);
      const po = await ctx.db.purchaseOrder.create({ data: { number: "PO-IN", status: "APPROVED", supplierId: w.sup.id, facilityId: w.fa.id, createdById: w.users.manager.id, totalCost: 1, items: { create: [{ productId: w.para.id, quantity: 400, unitCost: 1 }] } } });
      await m.post("/api/stock-out/analyze", {});
      row = (await m.get(`/api/stock-out?facilityId=${w.fa.id}`)).body.data.rows.find((x: any) => x.productId === w.para.id);
      expect(row.incoming).toBe(400);
      expect(row.level).not.toBe("CRITICAL");
      expect(po.id).toBeTruthy();
      const filtered = await m.get("/api/stock-out?levels=CRITICAL");
      expect(filtered.body.data.rows.every((x: any) => x.level === "CRITICAL")).toBe(true);
    });
    it("procurement recommendations use target stock, incoming and pending orders", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 100 });
      await addConsumption(ctx.db, { productId: w.para.id, facilityId: w.fa.id, days: 30, perDay: () => 20 });
      await ctx.db.facilityInventory.update({ where: { productId_facilityId: { productId: w.para.id, facilityId: w.fa.id } }, data: { maxStock: 1000 } });
      await ctx.db.supplierDelivery.create({ data: { supplierId: w.sup.id, createdAt: new Date(Date.now() - 20 * 86_400_000), expectedDate: new Date(Date.now() - 14 * 86_400_000), deliveredDate: new Date(Date.now() - 14 * 86_400_000), orderedQty: 10, receivedQty: 10 } });
      await ctx.db.inventoryBatch.create({ data: { productId: w.para.id, facilityId: w.fa.id, supplierId: w.sup.id, batchNumber: "SUPPLIED", expiryDate: new Date(Date.now() + 400 * 86_400_000), quantity: 0, initialQuantity: 10, unitCost: 2 } });
      const rec = (await m.get(`/api/procurement/recommendations?facilityId=${w.fa.id}`)).body.data.find((r: any) => r.productId === w.para.id);
      // target 1000 - projected (100 on hand + 0 incoming - 20/day x 6-day lead time = -20) = 1020, rounded up to the order multiple of 10
      expect(rec).toMatchObject({ suggestedQty: 1020, level: "CRITICAL", targetStock: 1000, projectedAvailable: -20, estCost: 2040 });
      expect(rec.reasoning).toMatch(/Target stock 1000/);
      expect(rec.recommendedSupplier).toMatchObject({ id: w.sup.id });
      // a draft order for the same product reduces the next recommendation (no double ordering)
      await m.post("/api/purchase-orders", { facilityId: w.fa.id, supplierId: w.sup.id, source: "recommendation", items: [{ productId: w.para.id, quantity: 500 }] });
      const again = (await m.get(`/api/procurement/recommendations?facilityId=${w.fa.id}`)).body.data.find((r: any) => r.productId === w.para.id);
      expect(again.suggestedQty).toBe(520);
      expect(again.pendingOrders).toBe(500);
    });
    it("anomalies: detects a spike, supports notes, status workflow and deduplicates reruns", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addConsumption(ctx.db, { productId: w.para.id, facilityId: w.fa.id, days: 33, perDay: (i) => (i <= 3 ? 250 : 100 + (i % 2) * 6) });
      const first = await m.post("/api/anomalies/analyze", {});
      expect(first.body.data.created).toBe(1);
      expect((await m.post("/api/anomalies/analyze", {})).body.data.created).toBe(0);
      const list = await m.get("/api/anomalies");
      const a = list.body.data[0];
      expect(a).toMatchObject({ kind: "consumption_spike", severity: "HIGH", status: "ACTIVE" });
      expect(a.explanation).toMatch(/not evidence of a problem or of misconduct/);
      expect(a.suggestedSteps.length).toBeGreaterThan(1);
      expect((await m.patch(`/api/anomalies/${a.id}/status`, { status: "RESOLVED" })).status).toBe(400); // needs a note
      const noted = await m.patch(`/api/anomalies/${a.id}/status`, { status: "INVESTIGATING", note: "Checking ward records" });
      expect(noted.body.data).toMatchObject({ status: "INVESTIGATING" });
      expect(noted.body.data.notes).toHaveLength(1);
      expect((await m.patch(`/api/anomalies/${a.id}/status`, { status: "RESOLVED" })).body.data.status).toBe("RESOLVED");
      expect((await (await login(ctx.app, "pharmacist@t.test")).patch(`/api/anomalies/${a.id}/status`, { status: "REVIEWED" })).status).toBe(403);
    });
    it("expiry: computes days, FEFO quantity at risk and respects facility scope", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { batchNumber: "NEAR", expiryDate: future(20), quantity: 1000 });
      await addConsumption(ctx.db, { productId: w.para.id, facilityId: w.fa.id, days: 30, perDay: () => 10 });
      const r = await m.get("/api/expiry/batches?withinDays=30");
      const b = r.body.data.rows[0];
      expect(b).toMatchObject({ batchNumber: "NEAR", daysToExpiry: 20, level: "CRITICAL", quantity: 1000, dailyConsumption: 10 });
      expect(b.quantityAtRisk).toBe(800); // 1000 - 20 days x 10/day
      expect(b.valueAtRisk).toBe(1600);
      expect(r.body.data.summary.valueAtRisk).toBe(1600);
      const alerts = await m.get("/api/expiry/alerts");
      expect(alerts.body.data).toHaveLength(1);
      expect((await m.get("/api/expiry/alerts")).body.data).toHaveLength(1); // no duplicates on refresh
      const targets = await m.get(`/api/expiry/batches/${b.id}/targets`);
      expect(targets.body.data.targets.reduce((s: number, t: any) => s + t.recommendedTransfer, 0)).toBeLessThanOrEqual(1000);
    });
    it("suppliers: metrics are calculated from deliveries; manual assessments stay separate", async () => {
      const mgr = await login(ctx.app, "manager@t.test");
      const day = (n: number) => new Date(Date.now() - n * 86_400_000);
      await ctx.db.supplierDelivery.createMany({ data: [
        { supplierId: w.sup.id, createdAt: day(30), expectedDate: day(25), deliveredDate: day(25), orderedQty: 100, receivedQty: 100 },
        { supplierId: w.sup.id, createdAt: day(20), expectedDate: day(15), deliveredDate: day(13), orderedQty: 100, receivedQty: 80, returnedQty: 4 },
      ] });
      const perf = await mgr.get(`/api/suppliers/${w.sup.id}/performance`);
      expect(perf.body.data.calculated).toMatchObject({ deliveries: 2, onTimeRate: 50, fulfilmentRate: 90, avgLeadTimeDays: 6, avgDelayDays: 1 });
      const list = await mgr.get("/api/suppliers");
      expect(list.body.data.find((s: any) => s.id === w.sup.id).assessment).toBeNull();
      expect((await mgr.post(`/api/suppliers/${w.sup.id}/assessments`, { reliabilityScore: 90, complianceScore: 95, grade: "A" })).status).toBe(201);
      const after = (await mgr.get("/api/suppliers")).body.data.find((s: any) => s.id === w.sup.id);
      expect(after.assessment.complianceScore).toBe(95);
      expect(after.metrics.onTimeRate).toBe(50); // unchanged: calculated metrics ignore manual scores
      expect((await (await login(ctx.app, "pharmacist@t.test")).post("/api/suppliers", { code: "X1", name: "Nope", category: "c" })).status).toBe(403);
      const ns = await mgr.post("/api/suppliers", { code: "n1", name: "New Supplier", category: "Cat", contact: { name: "A B" }, contract: { reference: "C-1", startDate: "2026-01-01", endDate: "2027-01-01" } });
      expect(ns.status).toBe(201);
    });
  });

  describe("notifications, alert rules, reports, import", () => {
    it("scans create notifications once, never duplicates, and track read state per user", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { batchNumber: "EXP", expiryDate: future(10), quantity: 30 });
      const first = await m.post("/api/notifications/scan");
      expect(first.body.data.created).toBeGreaterThan(0);
      expect((await m.post("/api/notifications/scan")).body.data.created).toBe(0);
      const list = await m.get("/api/notifications");
      expect(list.body.data.unread).toBeGreaterThan(0);
      const one = list.body.data.items[0];
      await m.patch(`/api/notifications/${one.id}/read`);
      expect((await m.get("/api/notifications")).body.data.unread).toBe(list.body.data.unread - 1);
      await m.post("/api/notifications/read-all");
      expect((await m.get("/api/notifications")).body.data.unread).toBe(0);
      const other = await login(ctx.app, "pharmacist@t.test");
      expect((await other.patch(`/api/notifications/${one.id}/read`)).status).toBe(404); // not theirs
    });
    it("user alert rules fire when cover drops below the threshold", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 100 });
      await addConsumption(ctx.db, { productId: w.para.id, facilityId: w.fa.id, days: 30, perDay: () => 20 });
      expect((await m.post("/api/alerts", { productId: w.para.id, facilityId: w.fa.id, thresholdDays: 10 })).status).toBe(201);
      expect((await m.post("/api/alerts", { productId: w.para.id, facilityId: w.fc.id, thresholdDays: 10 })).status).toBe(403);
      await m.post("/api/notifications/scan");
      const items = (await m.get("/api/notifications")).body.data.items;
      expect(items.some((n: any) => n.type === "alert_rule")).toBe(true);
    });
    it("exports every report as CSV from real, access-scoped data", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 40 });
      for (const type of ["inventory-summary", "low-stock", "stock-out-risk", "expiry", "wastage", "procurement", "supplier-performance", "anomalies"]) {
        const r = await m.get(`/api/reports/${type}`);
        expect(r.status, type).toBe(200);
        expect(r.headers["content-type"]).toMatch(/text\/csv/);
        expect(r.headers["content-disposition"]).toMatch(/attachment/);
        expect(r.text.split("\r\n")[0].length).toBeGreaterThan(10);
      }
      const inv = await m.get("/api/reports/inventory-summary");
      expect(inv.text).toContain("Test Paracetamol");
      expect(inv.text).not.toContain("Facility C");
      const json = await m.get("/api/reports/inventory-summary?format=json");
      expect(json.body.data.rows.some((row: any[]) => row[1] === "Test Paracetamol" && row[4] === 40)).toBe(true);
      expect((await m.get("/api/reports/nonsense")).status).toBe(400);
      expect((await (await login(ctx.app, "vendor@t.test")).get("/api/reports/inventory-summary")).status).toBe(403);
    });
    it("CSV import: preview validates, commit imports valid rows only, errors are reported", async () => {
      const m = await login(ctx.app, "manager@t.test");
      const csv = [
        "sku,facilityCode,batchNumber,expiryDate,quantity,unitCost",
        `T-PARA,FA,IMP-1,${future(200)},120,2.5`,
        `NOPE,FA,IMP-2,${future(200)},10,1`,
        `T-PARA,FA,IMP-3,2020-01-01,10,1`,
        `T-PARA,FC,IMP-4,${future(200)},10,1`,
        `T-PARA,FA,IMP-5,${future(200)},-4,1`,
        `T-PARA,FA,IMP-1,${future(200)},5,1`,
      ].join("\n");
      const prev = await m.post("/api/inventory/import/preview", { csv });
      expect(prev.body.data).toMatchObject({ total: 6, valid: 1, invalid: 5 });
      expect(prev.body.data.rows[1].errors[0]).toMatch(/Unknown or archived SKU/);
      expect(prev.body.data.rows[3].errors.join()).toMatch(/do not have access/);
      expect(prev.body.data.errorReportCsv).toMatch(/^line,errors/);
      expect(await ctx.db.inventoryBatch.count()).toBe(0); // preview never writes
      const done = await m.post("/api/inventory/import/commit", { csv });
      expect(done.body.data).toMatchObject({ imported: 1, skipped: 5 });
      expect((await ctx.db.inventoryBatch.findFirstOrThrow()).quantity).toBe(120);
      expect((await m.post("/api/inventory/import/preview", { csv: "sku,facilityCode\nA,B" })).status).toBe(400); // missing columns
      expect((await m.post("/api/inventory/import/commit", { csv: `sku,facilityCode,batchNumber,expiryDate,quantity\nNOPE,FA,X,${future(9)},1` })).status).toBe(400);
      expect((await (await login(ctx.app, "pharmacist@t.test")).post("/api/inventory/import/preview", { csv })).status).toBe(403);
      expect((await m.get("/api/inventory/import/template")).text).toMatch(/^sku,facilityCode/);
    });
    it("dashboard summary reflects real data and is unavailable to vendors", async () => {
      const m = await login(ctx.app, "manager@t.test");
      await addBatch(m, { quantity: 50 });
      const s = (await m.get("/api/dashboard/summary")).body.data;
      expect(s).toMatchObject({ totalProducts: 2, totalUnits: 50, inventoryValue: 100, currency: { code: "INR" } });
      expect((await (await login(ctx.app, "vendor@t.test")).get("/api/dashboard/summary")).status).toBe(400);
    });
  });

  describe("input hardening", () => {
    it("returns the consistent error envelope for bad JSON, unknown routes and oversized bodies", async () => {
      const c = await login(ctx.app, "manager@t.test");
      const bad = await c.agent.post("/api/inventory/add").set("X-CSRF-Token", c.csrf).set("Content-Type", "application/json").send("{oops");
      expect(bad.status).toBe(400);
      expect(bad.body).toMatchObject({ success: false, error: { code: "BAD_JSON" } });
      expect((await c.get("/api/does-not-exist")).body.error.code).toBe("NOT_FOUND");
      const huge = await c.post("/api/inventory/import/preview", { csv: "x".repeat(3_500_000) });
      expect(huge.status).toBe(413);
    });
    it("does not leak internals or stack traces on validation errors", async () => {
      const c = await login(ctx.app, "manager@t.test");
      const r = await c.post("/api/inventory/add", { productId: 5 });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe("VALIDATION_ERROR");
      expect(JSON.stringify(r.body)).not.toMatch(/prisma|stack|node_modules/i);
    });
  });
});
