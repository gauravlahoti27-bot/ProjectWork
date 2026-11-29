import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import type { Db } from "./db";
import type { Env } from "./config/env";
import { csrfProtect, requireAuth, sessionLoader } from "./middleware/auth";
import { errorHandler, notFoundHandler } from "./middleware/errors";
import { analyticsRoutes } from "./routes/analytics";
import { authRoutes } from "./routes/auth";
import { catalogRoutes } from "./routes/catalog";
import { inventoryRoutes } from "./routes/inventory";
import { miscRoutes } from "./routes/misc";
import { procurementRoutes } from "./routes/procurement";
import { supplierRoutes } from "./routes/suppliers";
import type { Gemini } from "./services/copilot";
import { ok, wrap } from "./utils/http";

/** Builds the Express app (no listening, no Vite) so tests can drive it with supertest. */
export function createApp(db: Db, env: Env, gemini: Gemini | null) {
  const app = express();
  if (env.TRUST_PROXY !== "false") app.set("trust proxy", /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : env.TRUST_PROXY === "true" ? 1 : env.TRUST_PROXY);
  app.disable("x-powered-by");
  app.use(helmet({
    contentSecurityPolicy: env.production ? {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"], imgSrc: ["'self'", "data:", "https:"], connectSrc: ["'self'"], frameAncestors: ["'none'"],
        upgradeInsecureRequests: env.TRUST_PROXY !== "false" ? [] : null, // only when behind a TLS-terminating proxy
      },
    } : false, // Vite's dev server injects inline scripts
    crossOriginEmbedderPolicy: false,
  }));
  if (env.corsOrigins.length) {
    app.use((req, res, next) => {
      const origin = req.get("origin");
      if (origin && env.corsOrigins.includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE");
        res.setHeader("Vary", "Origin");
      }
      if (req.method === "OPTIONS") return res.sendStatus(204);
      next();
    });
  }
  app.use(express.json({ limit: "3mb" })); // CSV imports are sent as text inside JSON
  app.use(cookieParser());
  app.use("/api", rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === "test" ? 100_000 : 600, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests" } } }));

  app.get("/api/health", wrap(async (_req, res) => {
    await db.$queryRaw`SELECT 1`;
    return ok(res, { status: "ok", service: "MedChain AI Engine", database: "connected", ai: gemini ? "configured" : "not configured" });
  }));

  app.use("/api", sessionLoader(db, env));
  app.use("/api/auth", authRoutes(db, env));
  app.use("/api", requireAuth, csrfProtect);
  app.use("/api", catalogRoutes(db));
  app.use("/api", inventoryRoutes(db));
  app.use("/api", analyticsRoutes(db, env));
  app.use("/api", procurementRoutes(db, env));
  app.use("/api", supplierRoutes(db));
  app.use("/api", miscRoutes(db, env, gemini));
  app.use("/api", notFoundHandler);
  app.use(errorHandler);
  return app;
}
