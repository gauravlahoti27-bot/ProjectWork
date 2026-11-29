import type { NextFunction, Request, RequestHandler, Response } from "express";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (m: string, d?: unknown) => new HttpError(400, "BAD_REQUEST", m, d);
export const unauthorized = (m = "Authentication required") => new HttpError(401, "UNAUTHENTICATED", m);
export const forbidden = (m = "You do not have permission to do this") => new HttpError(403, "FORBIDDEN", m);
export const notFound = (m = "Not found") => new HttpError(404, "NOT_FOUND", m);
export const conflict = (m: string, d?: unknown) => new HttpError(409, "CONFLICT", m, d);

export const ok = <T>(res: Response, data: T, message = "Operation completed successfully", status = 200) =>
  res.status(status).json({ success: true, data, message });

export const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };
