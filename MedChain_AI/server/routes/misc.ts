import { Router } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import type { Db } from "../db";
import type { Env } from "../config/env";
import { requireCap, user } from "../middleware/auth";
import { parseBody, parseQuery } from "../middleware/validate";
import { audit } from "../services/audit";
import { copilotChat, copilotHistory, type Gemini } from "../services/copilot";
import { dashboardSummary } from "../services/dashboard";
import { listNotifications, markAllRead, markRead, scanAndNotify } from "../services/notifications";
import { assertFacility, assertCan } from "../services/permissions";
import { REPORT_TYPES, buildReport, toCsv, type ReportType } from "../services/reports";
import { badRequest, notFound, ok, wrap } from "../utils/http";
import { alertCreate, copilotSchema, facilityQuery, reportQuery } from "../validators/schemas";
import { z } from "zod";

export function miscRoutes(db: Db, env: Env, gemini: Gemini | null) {
  const r = Router();

  r.get("/dashboard/summary", wrap(async (req, res) => {
    const u = user(req);
    if (u.role === "VENDOR") throw badRequest("Not available for vendor accounts");
    return ok(res, { ...(await dashboardSummary(db, u, parseQuery(facilityQuery, req).facilityId)), currency: { code: env.CURRENCY_CODE, locale: env.CURRENCY_LOCALE } });
  }));

  // ---------------- notifications
  r.get("/notifications", wrap(async (req, res) => ok(res, await listNotifications(db, user(req), req.query.unread === "true"))));
  r.post("/notifications/read-all", wrap(async (req, res) => { await markAllRead(db, user(req)); return ok(res, null, "All notifications marked as read"); }));
  r.patch("/notifications/:id/read", wrap(async (req, res) => { await markRead(db, user(req), req.params.id); return ok(res, null, "Marked as read"); }));
  r.post("/notifications/scan", requireCap("analytics:run"), wrap(async (_req, res) => ok(res, await scanAndNotify(db, { defaultLeadTime: env.DEFAULT_LEAD_TIME_DAYS }), "Scan complete")));

  // ---------------- alert rules
  r.get("/alerts", requireCap("alerts:manage"), wrap(async (req, res) => ok(res, await db.alert.findMany({ where: { createdById: user(req).id }, include: { product: true, facility: true }, orderBy: { createdAt: "desc" } }))));
  r.post("/alerts", requireCap("alerts:manage"), wrap(async (req, res) => {
    const u = user(req);
    const b = parseBody(alertCreate, req);
    if (b.facilityId) assertFacility(u, b.facilityId);
    if (!(await db.product.findUnique({ where: { id: b.productId } }))) throw notFound("Product not found");
    const a = await db.alert.create({ data: { ...b, createdById: u.id } });
    await audit(db, { userId: u.id, action: "alert.created", entityType: "Alert", entityId: a.id, facilityId: b.facilityId, details: { thresholdDays: b.thresholdDays } });
    return ok(res, a, "Alert rule saved", 201);
  }));
  r.delete("/alerts/:id", requireCap("alerts:manage"), wrap(async (req, res) => {
    const r2 = await db.alert.deleteMany({ where: { id: req.params.id, createdById: user(req).id } });
    if (!r2.count) throw notFound("Alert rule not found");
    return ok(res, null, "Alert rule deleted");
  }));

  // ---------------- reports
  r.get("/reports/:type", requireCap("reports:export"), wrap(async (req, res) => {
    const type = req.params.type as ReportType;
    if (!REPORT_TYPES.includes(type)) throw badRequest(`Unknown report. Choose one of: ${REPORT_TYPES.join(", ")}`);
    const q = parseQuery(reportQuery, req);
    const report = await buildReport(db, user(req), type, { facilityId: q.facilityId, from: q.from, to: q.to, defaultLeadTime: env.DEFAULT_LEAD_TIME_DAYS });
    await audit(db, { userId: user(req).id, action: "report.exported", entityType: "Report", entityId: type, details: { rows: report.rows.length, format: q.format } });
    if (q.format === "json") return ok(res, report);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="medchain-${type}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(toCsv(report));
  }));

  // ---------------- copilot
  const copilotLimiter = rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === "test" ? 1000 : 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.auth?.user.id ?? ipKeyGenerator(req.ip ?? "0.0.0.0"), message: { success: false, error: { code: "RATE_LIMITED", message: "Too many Copilot requests. Please wait a minute." } } });
  r.post("/copilot/chat", requireCap("copilot:use"), copilotLimiter, wrap(async (req, res) => ok(res, await copilotChat(db, user(req), { env, gemini }, parseBody(copilotSchema, req)))));
  r.get("/copilot/history", requireCap("copilot:use"), wrap(async (req, res) => ok(res, await copilotHistory(db, user(req), parseQuery(z.object({ conversationId: z.string().max(60).optional() }), req).conversationId))));
  r.get("/copilot/status", wrap(async (req, res) => { assertCan(user(req), "copilot:use"); return ok(res, { aiAvailable: Boolean(gemini), model: gemini ? env.GEMINI_MODEL : null }); }));
  return r;
}
