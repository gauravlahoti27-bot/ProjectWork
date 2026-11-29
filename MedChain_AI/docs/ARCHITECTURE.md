# Architecture

```mermaid
flowchart TB
  subgraph Browser
    UI[React views + modals] --> API[services/api.ts: cookies, CSRF, envelope]
    UI --> Hooks[useAuth, useQuery, useFormat]
  end
  API --> Express
  subgraph Express[server/app.ts]
    H[helmet, CORS allow-list, JSON limit] --> RL[rate limits] --> SL[sessionLoader] --> CS[csrfProtect] --> R[routes] --> EH[errorHandler]
  end
  R --> Svc
  subgraph Svc[services]
    INV[inventory] --- PROC[procurement]
    FC[forecast + forecast-math] --- SO[stockout]
    AN[anomaly] --- EX[expiry]
    SUP[suppliers] --- REP[reports + csvImport]
    NOTI[notifications] --- COP[copilot]
  end
  Svc --> Prisma --> PG[(PostgreSQL)]
  COP --> Gemini[(Gemini API)]
  Sched[scheduler 30 min] --> NOTI
```

## Principles
1. **Every stock change is a ledger entry** (`InventoryTransaction`) tied to a batch. A batch's quantity always equals the sum of its ledger (asserted in tests and in the seed).
2. **Batch-level inventory.** Product totals are always derived from batches; expired batches never count as available.
3. **Database transactions and row locks** (`SELECT … FOR UPDATE`) for deduct, adjust, wastage, transfer, PO status changes and goods receipt, plus CHECK constraints (no negative stock, receipt ≤ ordered).
4. **Server is the authority.** UI hides what a role cannot do, but every route re-checks capability and facility access.
5. **Honest analytics.** Insufficient data returns a message, not a number. Scores are labelled heuristics. Anomalies are "indicators for review".
6. **AI is advisory.** The Copilot reads authorised data, writes nothing, and degrades to labelled database answers.

## Analytics formulas
* **Consumption** = sum of `ISSUE` transactions per day (wastage and transfers are not demand). Today is excluded (incomplete).
* **Forecast:** needs ≥ 42 days. Candidates: weighted moving average (14 days) and additive Holt-Winters with weekly seasonality and damped trend (≥ 56 training days). The winner has the lower WAPE on the last 14 held-out days; `backtestAccuracy = 1 − WAPE`. Interval ≈ ±1.96σ (σ from residuals, widened with horizon). Version string `mc-forecast-1.0`.
* **Stock-out:** `cover = (usable stock + approved incoming) / mean daily use (30 d)`. Score = piecewise-linear map: 0 days → 100, = lead time → 80, = lead time + 7 → 50, 2× → 20, 4× → 0, plus ≤ 10 for volatile use. Critical ≥ 80, Elevated ≥ 50. Lead time = mean order→delivery days of suppliers that supplied the product; otherwise `DEFAULT_LEAD_TIME_DAYS`.
* **Recommendation:** `qty = target − projected − pending`, `projected = on hand + incoming − daily × lead time`, `target = max stock` (or `daily × (lead + 30) + safety`), rounded up to the minimum order multiple. Cost uses the product's reference unit cost.
* **Anomaly:** baseline = previous 30 days; recent = last 3 days; `z = (recent − μ) / (max(σ, 0.5)/√3)`; flag if `|z| ≥ 3` and `|Δ| ≥ 25%` (IQR outlier noted). Also: ≥ 2 adjustments or ≥ 15% of batch stock in 14 days; PO or transfer > mean + 3σ and > 1.5× mean.
* **Expiry at risk:** per product+facility, batches sorted by expiry; demand = daily use × days to expiry; earlier batches absorb demand first; the remainder of a batch is "at risk". Expiry date is the first day a batch can no longer be used.
* **Supplier:** on-time = delivered ≤ promised; reliability = 0.6 × on-time % + 0.4 × fulfilment %; grade A+ ≥ 97, A ≥ 92, B ≥ 85, else C. Manual assessments are stored separately.

## Security
bcrypt (cost 12 for users) · opaque 256-bit session tokens stored as HMAC-SHA256 · `HttpOnly`/`SameSite=Lax`/`Secure` cookie · synchroniser CSRF token · login rate limit and constant-time-ish unknown-user path · Zod validation on every input · helmet headers and a CSP in production · CORS allow-list (no wildcard) · parameterised queries only (Prisma / tagged `$queryRaw`) · audit log of logins and every stock, procurement, supplier, user and permission change · secrets only in environment variables.

## Notifications
`scanAndNotify` runs every 30 minutes and on demand. A unique `(userId, dedupeKey)` index plus `createMany(skipDuplicates)` makes repeated scans and page refreshes safe; keys include the ISO week so a persistent problem re-notifies weekly, not on every refresh.
