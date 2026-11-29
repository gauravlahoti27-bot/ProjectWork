import "dotenv/config";
import { z } from "zod";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().optional(),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  SESSION_SECRET: z.string().min(16, "SESSION_SECRET must be at least 16 characters").optional(),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(8),
  APP_URL: z.string().optional(),
  CORS_ORIGINS: z.string().default(""),
  TRUST_PROXY: z.string().default("false"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().positive().default(25000),
  CURRENCY_CODE: z.string().default("INR"),
  CURRENCY_LOCALE: z.string().default("en-IN"),
  DEFAULT_LEAD_TIME_DAYS: z.coerce.number().positive().default(7),
  ENABLE_SCHEDULER: bool.default(true),
});

export type Env = ReturnType<typeof loadEnv>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env) {
  // Treat empty strings (e.g. "GEMINI_API_KEY=" copied from .env.example) as unset.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = schema.safeParse(cleaned);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  const e = parsed.data;
  const production = e.NODE_ENV === "production";
  if (production && !e.SESSION_SECRET) throw new Error("SESSION_SECRET is required in production");
  return {
    ...e,
    production,
    port: e.PORT ?? e.API_PORT ?? 3000,
    sessionSecret: e.SESSION_SECRET ?? "dev-only-insecure-session-secret-change-me",
    sessionSecretProvided: () => Boolean(e.SESSION_SECRET),
    corsOrigins: e.CORS_ORIGINS.split(",").map((s) => s.trim()).filter((o) => o && o !== "*"),
    geminiEnabled: Boolean(e.GEMINI_API_KEY && e.GEMINI_MODEL),
  };
}
