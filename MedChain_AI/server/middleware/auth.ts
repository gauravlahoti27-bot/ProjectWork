import crypto from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Db } from "../db";
import type { Env } from "../config/env";
import { assertCan, type AuthUser, type Capability } from "../services/permissions";
import { forbidden, unauthorized } from "../utils/http";

export const COOKIE_NAME = "mc_sid";

export interface AuthCtx {
  user: AuthUser;
  sessionId: string;
  csrfToken: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthCtx;
    }
  }
}

export const hashToken = (token: string, secret: string) =>
  crypto.createHmac("sha256", secret).update(token).digest("hex");

export const newToken = () => crypto.randomBytes(32).toString("hex");

export function sessionLoader(db: Db, env: Env): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = req.cookies?.[COOKIE_NAME];
      if (!token || typeof token !== "string") return next();
      const session = await db.userSession.findUnique({
        where: { tokenHash: hashToken(token, env.sessionSecret) },
        include: { user: { include: { facilities: true } } },
      });
      if (!session || session.expiresAt <= new Date() || !session.user.active) return next();
      const u = session.user;
      const allFacilities = u.role === "SYSTEM_ADMIN";
      const facilityIds = allFacilities
        ? (await db.facility.findMany({ where: { active: true }, select: { id: true } })).map((f) => f.id)
        : u.facilities.map((f) => f.facilityId);
      req.auth = {
        sessionId: session.id,
        csrfToken: session.csrfToken,
        user: { id: u.id, email: u.email, name: u.name, role: u.role, supplierId: u.supplierId, facilityIds, allFacilities },
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(unauthorized());
  next();
};

export const requireCap = (cap: Capability): RequestHandler => (req, _res, next) => {
  if (!req.auth) return next(unauthorized());
  try { assertCan(req.auth.user, cap); next(); } catch (e) { next(e); }
};

/** Synchronizer-token CSRF check for every state-changing request made with a session cookie. */
export const csrfProtect: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (!req.auth) return next();
  const sent = req.get("x-csrf-token") ?? "";
  const a = Buffer.from(sent);
  const b = Buffer.from(req.auth.csrfToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return next(forbidden("Missing or invalid CSRF token"));
  next();
};

export const user = (req: Request): AuthUser => {
  if (!req.auth) throw unauthorized();
  return req.auth.user;
};
