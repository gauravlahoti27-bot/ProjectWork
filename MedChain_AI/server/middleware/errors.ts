import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../utils/http";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` } });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "Invalid request data", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
    });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ success: false, error: { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large" } });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, error: { code: "BAD_JSON", message: "Malformed JSON body" } });
  }
  // Database constraint errors (never leak internals to the client)
  const code = err?.code ?? err?.cause?.originalCode;
  if (code === "P2002" || code === "23505") return res.status(409).json({ success: false, error: { code: "DUPLICATE", message: "A record with the same unique value already exists" } });
  if (code === "23514") return res.status(409).json({ success: false, error: { code: "CONSTRAINT_VIOLATION", message: "The operation would break a data integrity rule (for example, negative stock)" } });
  if (code === "P2003" || code === "23503") return res.status(409).json({ success: false, error: { code: "REFERENCE_ERROR", message: "A related record is missing or still in use" } });
  console.error("[error]", req.method, req.path, err);
  res.status(500).json({ success: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server" } });
};
