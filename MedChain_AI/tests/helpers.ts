import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../server/app";
import { loadEnv } from "../server/config/env";
import { createDb, type Db } from "../server/db";
import type { Gemini } from "../server/services/copilot";

export const hasDb = Boolean(process.env.TEST_DATABASE_URL);
export const PASSWORD = "Correct-Horse-Battery-9";

export function testEnv(extra: Record<string, string> = {}) {
  return loadEnv({ NODE_ENV: "test", DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://x/y_test", SESSION_SECRET: "test-secret-test-secret-123", ENABLE_SCHEDULER: "false", ...extra } as NodeJS.ProcessEnv);
}

export async function boot(gemini: Gemini | null = null, envExtra: Record<string, string> = {}) {
  const env = testEnv(envExtra);
  const db = createDb(env.DATABASE_URL);
  return { db, env, app: createApp(db, env, gemini) };
}

export async function resetDb(db: Db) {
  const rows = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const names = rows.map((r) => `"${r.tablename}"`).join(", ");
  await db.$executeRawUnsafe(`TRUNCATE ${names} RESTART IDENTITY CASCADE`);
}

/** Minimal world: 3 facilities (B is the only cold-chain one), one user per role, suppliers, products. */
export async function seedWorld(db: Db) {
  const hash = await bcrypt.hash(PASSWORD, 4);
  const fa = await db.facility.create({ data: { code: "FA", name: "Facility A", type: "Hospital", latitude: 19.0, longitude: 72.8 } });
  const fb = await db.facility.create({ data: { code: "FB", name: "Facility B", type: "Depot", coldChain: true, latitude: 19.1, longitude: 72.9 } });
  const fc = await db.facility.create({ data: { code: "FC", name: "Facility C", type: "Clinic", latitude: 19.2, longitude: 73.0 } });
  const sup = await db.supplier.create({ data: { code: "S1", name: "Supplier One", category: "General" } });
  const sup2 = await db.supplier.create({ data: { code: "S2", name: "Supplier Two", category: "General" } });
  const mk = (email: string, role: any, fac: string[], supplierId: string | null = null) =>
    db.user.create({ data: { email, name: email.split("@")[0], role, passwordHash: hash, supplierId, facilities: { create: fac.map((facilityId) => ({ facilityId })) } } });
  const users = {
    admin: await mk("admin@t.test", "SYSTEM_ADMIN", []),
    hospital: await mk("hospital@t.test", "HOSPITAL_ADMIN", [fa.id, fb.id]),
    manager: await mk("manager@t.test", "INVENTORY_MANAGER", [fa.id, fb.id]),
    pharmacist: await mk("pharmacist@t.test", "PHARMACIST", [fa.id]),
    vendor: await mk("vendor@t.test", "VENDOR", [], sup.id),
  };
  const cat = await db.productCategory.create({ data: { name: "General" } });
  const para = await db.product.create({ data: { sku: "T-PARA", name: "Test Paracetamol", categoryId: cat.id, unit: "tablet", unitCost: 2, minOrderQty: 10 } });
  const insulin = await db.product.create({ data: { sku: "T-INS", name: "Test Insulin", categoryId: cat.id, unit: "vial", storage: "Cold chain 2-8°C", unitCost: 500 } });
  for (const p of [para, insulin]) for (const f of [fa, fb]) await db.facilityInventory.create({ data: { productId: p.id, facilityId: f.id, minStock: 10, maxStock: 1000, reorderLevel: 50, safetyStock: 20 } });
  return { fa, fb, fc, sup, sup2, users, cat, para, insulin };
}

export async function login(app: any, email: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const csrf = res.body.data.csrfToken as string;
  // thin wrapper that always sends the CSRF header
  const call = (method: "get" | "post" | "patch" | "put" | "delete", url: string, body?: unknown) => {
    const r = (agent as any)[method](url).set("X-CSRF-Token", csrf);
    return body === undefined ? r : r.send(body);
  };
  return { agent, csrf, get: (u: string) => call("get", u), post: (u: string, b?: unknown) => call("post", u, b ?? {}), patch: (u: string, b?: unknown) => call("patch", u, b ?? {}), put: (u: string, b?: unknown) => call("put", u, b ?? {}), del: (u: string) => call("delete", u), user: res.body.data.user };
}

export const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Insert ISSUE history so analytics have something to chew on. */
export async function addConsumption(db: Db, p: { productId: string; facilityId: string; days: number; perDay: (i: number) => number }) {
  const rows = [];
  for (let i = p.days; i >= 1; i--) {
    const q = p.perDay(i);
    if (q > 0) rows.push({ type: "ISSUE" as const, productId: p.productId, facilityId: p.facilityId, delta: -q, occurredAt: new Date(Date.now() - i * 86_400_000), referenceType: "test" });
  }
  await db.inventoryTransaction.createMany({ data: rows });
}
