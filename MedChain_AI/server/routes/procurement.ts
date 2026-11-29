import { Router } from "express";
import type { Db } from "../db";
import type { Env } from "../config/env";
import { requireCap, user } from "../middleware/auth";
import { parseBody, parseQuery } from "../middleware/validate";
import { createPurchaseOrder, getPurchaseOrder, listPurchaseOrders, receiveGoods, recommendations, transitionPurchaseOrder } from "../services/procurement";
import { ok, wrap } from "../utils/http";
import { facilityQuery, poCreate, poQuery, poReceive, poStatusSchema } from "../validators/schemas";

export function procurementRoutes(db: Db, env: Env) {
  const r = Router();
  r.get("/procurement/recommendations", requireCap("analytics:run"), wrap(async (req, res) =>
    ok(res, await recommendations(db, user(req), parseQuery(facilityQuery, req).facilityId, env.DEFAULT_LEAD_TIME_DAYS))));

  // Same handlers are available under /api/procurement/purchase-orders and /api/purchase-orders.
  for (const base of ["/procurement/purchase-orders", "/purchase-orders"]) {
    r.get(base, requireCap("procurement:read"), wrap(async (req, res) => ok(res, await listPurchaseOrders(db, user(req), parseQuery(poQuery, req)))));
    r.post(base, requireCap("procurement:create"), wrap(async (req, res) => ok(res, await createPurchaseOrder(db, user(req), parseBody(poCreate, req)), "Draft purchase order created", 201)));
    r.get(`${base}/:id`, requireCap("procurement:read"), wrap(async (req, res) => ok(res, await getPurchaseOrder(db, user(req), req.params.id))));
    r.patch(`${base}/:id/status`, requireCap("procurement:read"), wrap(async (req, res) => {
      const b = parseBody(poStatusSchema, req);
      const msg = { submit: "Purchase order submitted for approval", approve: "Purchase order approved", reject: "Purchase order rejected", cancel: "Purchase order cancelled" }[b.action];
      return ok(res, await transitionPurchaseOrder(db, user(req), req.params.id, b.action, b.comment), msg);
    }));
    r.post(`${base}/:id/receive`, requireCap("procurement:receive"), wrap(async (req, res) => ok(res, await receiveGoods(db, user(req), req.params.id, parseBody(poReceive, req)), "Goods received and inventory updated", 201)));
  }
  return r;
}
