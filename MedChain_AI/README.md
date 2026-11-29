# MedChain AI: Intelligent Inventory

AI-assisted inventory and supply-chain management for hospitals, pharmacies and medical warehouses. It keeps batch-level stock in PostgreSQL, forecasts demand, flags stock-out risk, recommends purchase orders, detects unusual consumption, tracks expiry and wastage, and scores suppliers from real delivery records. A Copilot answers questions from your own data.

> **Scope:** this is an inventory and supply-chain tool. It is **not** a clinical decision-support system and gives no patient-level or treatment advice. Forecasts, risk scores and anomaly flags are estimates and indicators that need human review.

## Screenshots

Add your own after the first run (the UI is unchanged from the original design):
`docs/screenshots/forecasting.png`, `stock-out.png`, `procurement.png`, `anomalies.png`, `expiry.png`, `suppliers.png`.

## Key features

| Module | What it does (all from database records) |
|---|---|
| AI Demand Forecasting | 7/14/30/90-day forecasts per product and facility using a weighted moving average or weekly Holt-Winters, chosen by back-test. Shows a ~95% interval. Says "not enough history" below 42 days instead of guessing. |
| AI Stock-Out Prediction | Days of cover, incoming orders, supplier lead time and volatility feed a transparent 0-100 score (Critical ≥ 80, Elevated ≥ 50). Includes the reason and a reorder-by date. |
| AI Procurement | Recommended quantity = target stock − (on hand + incoming − expected use over lead time) − drafts already pending, rounded to the order multiple. Draft → submit → approve/reject → receive, all persisted. Separation of duties on approval. |
| AI Anomaly Detection | z-score + IQR on a 30-day baseline, repeated adjustments, unusually large orders and transfers. Notes and status workflow. Wording never implies misconduct. |
| Expiry & Wastage | Batch-level FEFO at-risk quantities, expired stock, wastage write-offs, and redistribution plans that respect cold-chain and shelf life. |
| Supplier Intelligence | On-time %, delay, lead time, fulfilment and return rate calculated from deliveries. Manual assessments are stored and shown separately. |
| AI Copilot | Retrieves only data the signed-in user may see, asks Gemini (if configured) for a structured answer, validates it, and falls back to labelled database answers. It can suggest, never act. |
| Platform | Login with roles and facility scoping, audit log, notifications, alert rules, CSV import/export, 8 reports, INR formatting. |

## Technology

React 19, TypeScript, Vite, Tailwind CSS 4, Motion (frontend) · Node.js, Express 4, Zod (API) · PostgreSQL + Prisma 7 (database) · `@google/genai` (Copilot) · Vitest, Testing Library, Supertest (tests).
Icons are Google Material Symbols and fonts come from Google Fonts, exactly as in the original design (the browser needs internet access for those two).

## Architecture

```mermaid
flowchart LR
  B[Browser: React SPA] -- cookie + CSRF header --> E[Express API]
  E --> M[Auth, RBAC, rate limits, validation]
  M --> S[Services: inventory, forecast, stock-out, procurement, anomaly, expiry, suppliers, reports]
  S --> P[(PostgreSQL via Prisma)]
  M --> C[Copilot service]
  C -->|authorised context only| S
  C -->|minimal JSON context| G[Gemini API]
  G -->|validated JSON| C
  E --> V[Vite dev middleware or static dist]
  SCH[30-min scheduler] --> S
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/API.md](docs/API.md) · [docs/DATABASE.md](docs/DATABASE.md)

## Folder structure

```
src/                 React app (components/views, modals, shared, hooks, services, utils, types.ts)
server/              Express API: config/, middleware/, routes/, services/, validators/, utils/, db.ts, app.ts, index.ts
prisma/              schema.prisma, migrations/, seed.ts
scripts/             gen-migration.mjs (SQL generator), init-test-db.sql
tests/               unit/, integration/ (need PostgreSQL), frontend/, setup/
docs/                API.md, ARCHITECTURE.md, DATABASE.md
```

## Prerequisites

Node.js 20+, npm, and PostgreSQL 14+ (or Docker). No Python is required (see Known limitations).

## Quick start

```bash
npm install                      # also runs `prisma generate`
cp .env.example .env             # Windows: copy .env.example .env
docker compose up -d             # PostgreSQL on :5432 (skip if you have your own; edit DATABASE_URL)
npm run setup                    # generate client + apply migrations + load demo data
npm run dev                      # http://localhost:3000
```

**Without Docker**, create the databases yourself and put the URLs in `.env`:

```sql
CREATE USER medchain WITH PASSWORD 'medchain';
CREATE DATABASE medchain OWNER medchain;
CREATE DATABASE medchain_test OWNER medchain;
```

### Demo accounts (synthetic data, for demonstration only)

All use the password `MedChain!Demo2026` (or `SEED_DEMO_PASSWORD`). **Change or delete these before any real use.**

| Role | Email | Sees |
|---|---|---|
| System Administrator | admin@medchain.demo | everything, all facilities, user management |
| Hospital Administrator | hospital.admin@medchain.demo | all modules, 4 facilities, can approve POs |
| Inventory Manager | manager@medchain.demo | all modules except approval, 4 facilities |
| Pharmacist | pharmacist@medchain.demo | inventory, expiry, suppliers (read), 1 facility |
| Vendor / Supplier Partner | vendor@medchain.demo | only its own approved purchase orders and scorecard |

A manager creates a purchase order, a different approver (hospital admin) approves it, then the manager receives goods. A person cannot approve their own order (system administrators may; it is audited).

## Database commands

| Command | Purpose |
|---|---|
| `npm run db:migrate` | `prisma migrate deploy`: apply migrations (safe, non-destructive) |
| `npm run db:seed` | Load demo data. Refuses to run if users already exist |
| `npm run db:reset` | **Destructive**: drops everything, re-migrates and reseeds. Never runs automatically |
| `npm run db:check` | Confirms `prisma/migrations` and `schema.prisma` agree (see note below) |
| `npm run db:migrate:dev` | Create a new migration after you change `schema.prisma` |

> **Migration note:** the initial migration SQL (`prisma/migrations/20260101000000_init`) was generated from `schema.prisma` by `scripts/gen-migration.mjs` and tested against a real PostgreSQL, because Prisma's migration engine could not be downloaded in the environment where this project was prepared. Run `npm run db:check` once on your machine; it should report no differences. If it does, run `npm run db:migrate:dev` to let Prisma reconcile them.

## Environment variables

See [.env.example](.env.example), which documents every variable. Required: `DATABASE_URL`; in production also `SESSION_SECRET`. Optional: `GEMINI_API_KEY` + `GEMINI_MODEL` (both needed), `PORT`, `TRUST_PROXY`, `CORS_ORIGINS`, `CURRENCY_*`.

## Scripts

`npm run dev` (API + Vite) · `npm run build` (client + server bundle in `dist/`) · `npm start` (production) · `npm run lint` · `npm test` · `npm run test:watch`

## Testing

```bash
# needs PostgreSQL; the database name must contain "test" because it is wiped on every run
TEST_DATABASE_URL=postgresql://medchain:medchain@localhost:5432/medchain_test npm test
```

Without `TEST_DATABASE_URL`, unit and frontend tests still run and database tests are skipped.
The suite covers authentication, CSRF, role and facility authorisation, product and stock operations (FEFO, no negative stock, concurrency), transfers, batch traceability, the purchase-order workflow, supplier metrics, forecasting, stock-out maths, anomaly detection, notifications, reports, CSV import, Copilot error handling and prompt scoping, and the React app (navigation, role-aware menus, filters, forms, dialogs, loading/error/empty states, API client).

## AI functionality

* **Forecasting, risk, anomalies, expiry and supplier scores are deterministic statistics**, not language-model output. Formulas are documented in code and in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
* **Copilot** flow: question → authentication → permission check → database queries limited to the user's facilities and the topics detected in the question → compact JSON context → Gemini → schema validation → answer (references not found in the retrieved data are dropped). The model never executes SQL, never sees credentials, and cannot approve orders, change stock, transfer inventory, delete data or change permissions. Replies are rate-limited per user and retried once.
* No API key: the Copilot says so and answers from the database. It never fabricates an "AI" reply.
* Set `GEMINI_MODEL` to a model your key can use. It is deliberately not hard-coded.

## Deployment

```bash
npm ci && npm run build        # builds dist/ (client) and dist/server.mjs
npm run db:migrate             # apply migrations to the production database
npm start                      # node dist/server.mjs, listens on $PORT
```

* Use managed PostgreSQL and set `DATABASE_URL`, a strong `SESSION_SECRET`, `NODE_ENV=production`.
* Serve over HTTPS. In production the session cookie is `Secure`, so login only works over HTTPS (or `localhost` in Chrome/Firefox). Set `TRUST_PROXY=1` behind one proxy.
* `GET /api/health` is the health check (database connectivity).
* Run **one** instance per scheduler, or set `ENABLE_SCHEDULER=false` on extra instances (notifications are de-duplicated in the database either way).
* Do not run `db:seed` or `db:reset` against a production database. Seed accounts are demo accounts.

## API

Responses always use `{ "success": true, "data": …, "message": … }` or `{ "success": false, "error": { "code", "message", "details"? } }`. Full list with examples: [docs/API.md](docs/API.md).

## Known limitations

* **Not verified against a live Gemini key.** Copilot logic, validation, fallbacks and failure handling are tested with a fake client; the live call path was not exercised.
* **No Python analytics service, no Isolation Forest, no PDF export.** Forecasting and anomaly detection are explainable TypeScript statistics. These can be added later behind the existing service interfaces.
* Forecast "accuracy" is a back-test score on 14 held-out days, not a probability. The stock-out score is a heuristic, not a validated probability.
* Supplier lead time uses delivery history; when none exists a default (`DEFAULT_LEAD_TIME_DAYS`) is used and the UI says so.
* Distances in redistribution plans are straight-line estimates from stored coordinates.
* Redistribution to several facilities is one transfer per facility. Each is atomic, but a failure partway leaves earlier transfers done (the dialog reports exactly which).
* Header language menu only offers English. Other languages are shown as unavailable.
* The Vite build loads Google Fonts and Material Symbols from Google's CDN.
* Production readiness still requires: HTTPS, backups and a retention policy for the audit log, a managed secret store, your own user onboarding (change/delete demo accounts), a review of roles against your policies, and a security review. This project does not claim regulatory compliance (GxP, HIPAA, etc.).

## Future improvements

Seasonal models with external signals, Isolation Forest/ML anomaly models via a Python service, supplier price lists and minimum order quantities per supplier, barcode/GS1 scanning, PDF reports, multi-language UI, per-facility cold-chain monitoring integration, SSO.
