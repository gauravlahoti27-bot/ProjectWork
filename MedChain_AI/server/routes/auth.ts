import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Db } from "../db";
import type { Env } from "../config/env";
import { COOKIE_NAME, hashToken, newToken, requireAuth } from "../middleware/auth";
import { parseBody } from "../middleware/validate";
import { audit } from "../services/audit";
import { ok, unauthorized, wrap } from "../utils/http";

const loginSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(200) });
// Compared against when the e-mail is unknown so response time does not reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export function authRoutes(db: Db, env: Env) {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: env.NODE_ENV === "test" ? 1000 : 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: { code: "RATE_LIMITED", message: "Too many login attempts. Try again in 15 minutes." } },
  });

  r.post("/login", limiter, wrap(async (req, res) => {
    const { email, password } = parseBody(loginSchema, req);
    const found = await db.user.findUnique({ where: { email } });
    const valid = await bcrypt.compare(password, found?.passwordHash ?? DUMMY_HASH);
    if (!found || !found.active || !valid) {
      await audit(db, { action: "auth.login_failed", entityType: "User", details: { email } });
      throw unauthorized("Incorrect e-mail or password");
    }
    await db.userSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    const token = newToken();
    const csrfToken = newToken();
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3_600_000);
    await db.userSession.create({
      data: { userId: found.id, tokenHash: hashToken(token, env.sessionSecret), csrfToken, expiresAt, userAgent: req.get("user-agent")?.slice(0, 200) },
    });
    await db.user.update({ where: { id: found.id }, data: { lastLoginAt: new Date() } });
    await audit(db, { userId: found.id, action: "auth.login", entityType: "User", entityId: found.id });
    res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: "lax", secure: env.production, expires: expiresAt, path: "/" });
    return ok(res, await me(db, env, found.id, csrfToken), "Signed in");
  }));

  r.post("/logout", wrap(async (req, res) => {
    if (req.auth) {
      await db.userSession.delete({ where: { id: req.auth.sessionId } }).catch(() => undefined);
      await audit(db, { userId: req.auth.user.id, action: "auth.logout", entityType: "User", entityId: req.auth.user.id });
    }
    res.clearCookie(COOKIE_NAME, { path: "/" });
    return ok(res, null, "Signed out");
  }));

  r.get("/me", requireAuth, wrap(async (req, res) => ok(res, await me(db, env, req.auth!.user.id, req.auth!.csrfToken))));
  return r;
}

async function me(db: Db, env: Env, userId: string, csrfToken: string) {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { facilities: { include: { facility: true } }, supplier: true } });
  const facilities = u.role === "SYSTEM_ADMIN"
    ? await db.facility.findMany({ where: { active: true }, orderBy: { name: "asc" } })
    : u.facilities.map((f) => f.facility);
  return {
    csrfToken,
    config: { currency: { code: env.CURRENCY_CODE, locale: env.CURRENCY_LOCALE }, aiAvailable: env.geminiEnabled },
    user: {
      id: u.id, name: u.name, email: u.email, role: u.role,
      supplier: u.supplier ? { id: u.supplier.id, name: u.supplier.name } : null,
      facilities: facilities.map((f) => ({ id: f.id, code: f.code, name: f.name })),
    },
  };
}
