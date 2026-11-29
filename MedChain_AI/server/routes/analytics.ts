import { Router } from "express";
import type { Db } from "../db";
import type { Env } from "../config/env";
import { requireCap, user } from "../middleware/auth";
import { parseBody, parseQuery } from "../middleware/validate";
import { analyzeAnomalies, listAnomalies, updateAnomaly } from "../services/anomaly";
import { generateAllForecasts, generateForecast, getForecast, listForecasts } from "../services/forecast";
import { analyzeStockOut, listStockOut } from "../services/stockout";
import { badRequest, ok, wrap } from "../utils/http";
import { anomalyPatch, anomalyQuery, facilityQuery, forecastGenerate, forecastList, stockOutQuery } from "../validators/schemas";

export function analyticsRoutes(db: Db, env: Env) {
  const r = Router();
  const lead = { defaultLeadTime: env.DEFAULT_LEAD_TIME_DAYS };

  r.get("/forecasts", requireCap("analytics:run"), wrap(async (req, res) => ok(res, await listForecasts(db, user(req), parseQuery(forecastList, req)))));
  r.post("/forecasts/generate", requireCap("analytics:run"), wrap(async (req, res) => {
    const b = parseBody(forecastGenerate, req);
    if (!b.productId) return ok(res, await generateAllForecasts(db, user(req), { facilityId: b.facilityId, horizonDays: b.horizonDays }), "Forecasts generated", 201);
    return ok(res, await generateForecast(db, user(req), { productId: b.productId, facilityId: b.facilityId, horizonDays: b.horizonDays }), "Forecast generated", 201);
  }));
  r.get("/forecasts/:id", requireCap("analytics:run"), wrap(async (req, res) => ok(res, await getForecast(db, user(req), req.params.id))));

  r.get("/stock-out", requireCap("analytics:run"), wrap(async (req, res) => {
    const q = parseQuery(stockOutQuery, req);
    return ok(res, await listStockOut(db, user(req), q, lead));
  }));
  r.post("/stock-out/analyze", requireCap("analytics:run"), wrap(async (req, res) => {
    const { facilityId } = parseBody(facilityQuery, req);
    return ok(res, await analyzeStockOut(db, user(req), facilityId, lead), "Stock-out analysis complete");
  }));

  r.get("/anomalies", requireCap("analytics:run"), wrap(async (req, res) => ok(res, await listAnomalies(db, user(req), parseQuery(anomalyQuery, req)))));
  r.post("/anomalies/analyze", requireCap("anomaly:manage"), wrap(async (req, res) => {
    const { facilityId } = parseBody(facilityQuery, req);
    return ok(res, await analyzeAnomalies(db, user(req), facilityId), "Anomaly scan complete");
  }));
  r.patch("/anomalies/:id/status", requireCap("anomaly:manage"), wrap(async (req, res) => {
    const body = parseBody(anomalyPatch, req);
    if (!body.status && !body.note) throw badRequest("Provide a status or a note");
    return ok(res, await updateAnomaly(db, user(req), req.params.id, body), "Anomaly updated");
  }));
  return r;
}
