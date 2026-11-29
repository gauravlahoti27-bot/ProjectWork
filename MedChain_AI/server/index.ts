import path from "node:path";
import express from "express";
import { loadEnv } from "./config/env";
import { createDb } from "./db";
import { createApp } from "./app";
import { createGemini } from "./services/copilot";
import { scanAndNotify } from "./services/notifications";

async function main() {
  const env = loadEnv();
  const db = createDb(env.DATABASE_URL);
  const gemini = createGemini(env);
  if (!env.sessionSecretProvided() ) console.warn("[warn] SESSION_SECRET is not set: using an insecure development default.");
  if (!gemini) console.warn("[info] GEMINI_API_KEY/GEMINI_MODEL not set: the Copilot will answer from database analytics only.");

  const app = createApp(db, env, gemini);

  if (!env.production) {
    const { createServer } = await import("vite");
    const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const dist = path.join(process.cwd(), "dist");
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }

  const server = app.listen(env.port, "0.0.0.0", () => console.log(`MedChain AI running on http://0.0.0.0:${env.port} (${env.NODE_ENV})`));

  let timer: NodeJS.Timeout | undefined;
  if (env.ENABLE_SCHEDULER) {
    const run = () => scanAndNotify(db, { defaultLeadTime: env.DEFAULT_LEAD_TIME_DAYS }).then((r) => console.log(`[scan] ${r.created} new notifications`)).catch((e) => console.error("[scan] failed", e));
    setTimeout(run, 5_000);
    timer = setInterval(run, 30 * 60_000);
  }
  const shutdown = async () => { if (timer) clearInterval(timer); server.close(); await db.$disconnect(); process.exit(0); };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((e) => { console.error(e); process.exit(1); });
