# API reference

Base path `/api`. JSON in, JSON out (CSV for report/template downloads).

**Envelope**
```json
{ "success": true,  "data": { }, "message": "Operation completed successfully" }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Invalid request data", "details": [ { "path": "quantity", "message": "…" } ] } }
```
Error codes: `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `VALIDATION_ERROR`/`BAD_REQUEST`/`BAD_JSON` 400 · `CONFLICT`/`DUPLICATE`/`CONSTRAINT_VIOLATION` 409 · `PAYLOAD_TOO_LARGE` 413 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500 (details are never leaked).

**Authentication.** `POST /auth/login` sets an `HttpOnly`, `SameSite=Lax` cookie (`mc_sid`, `Secure` in production) and returns a `csrfToken`. Every `POST/PATCH/PUT/DELETE` must send `X-CSRF-Token: <csrfToken>`. Sessions expire after `SESSION_TTL_HOURS`. Only an HMAC of the session token is stored.

**Authorisation.** Each route needs the capability shown; the server also restricts every query to the user's facilities (a facility id sent by the browser is never trusted). Roles: `SYSTEM_ADMIN` (all) · `HOSPITAL_ADMIN` (all but user management) · `INVENTORY_MANAGER` (no approvals, no user/facility admin) · `PHARMACIST` (stock in/out, wastage, read procurement/suppliers, reports, Copilot) · `VENDOR` (own approved purchase orders and own supplier scorecard).

Rate limits: 600 requests/min per IP overall, 10 login attempts per 15 min per IP, 20 Copilot requests/min per user.

## Auth
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{ "email", "password" }` → `{ csrfToken, config, user }` |
| POST | `/auth/logout` | Destroys the session |
| GET | `/auth/me` | Current user, facilities, currency config |
| GET | `/health` | Public. `{ status, database, ai }` |

```bash
curl -i -c jar -H 'content-type: application/json' \
  -d '{"email":"manager@medchain.demo","password":"MedChain!Demo2026"}' http://localhost:3000/api/auth/login
curl -b jar -H "X-CSRF-Token: $CSRF" -H 'content-type: application/json' \
  -d '{"productId":"…","facilityId":"…","quantity":20}' http://localhost:3000/api/inventory/deduct
```

## Catalogue and inventory
| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/facilities` | any | Facilities the user may access |
| POST / PATCH | `/facilities`, `/facilities/:id` | `facilities:manage` | `code, name, type, city, coldChain, latitude, longitude, active` |
| GET / POST / PATCH | `/users`, `/users/:id` | `users:manage` | Passwords ≥ 12 chars, bcrypt. Changing role/password/active ends that user's sessions |
| GET | `/products` | `inventory:read` | `search, categoryId, archived, facilityId, limit, offset` |
| POST / PATCH | `/products`, `/products/:id` | `products:write` | `sku, name, genericName, ndc, categoryId, unit, storage, unitCost, minOrderQty` |
| POST | `/products/:id/archive` | `products:write` | `{ "archived": true }` |
| PUT | `/products/:id/levels` | `products:write` | `{ facilityId, minStock, maxStock, reorderLevel, safetyStock }` |
| GET / POST | `/products/categories` | read / `products:write` | |
| GET | `/inventory` | `inventory:read` | Usable (non-expired) stock per product and facility, value, status `OK/LOW/OUT` |
| POST | `/inventory/add` | `inventory:write` | New or top-up batch. Same batch number with a different expiry → 409. Expired batches rejected |
| POST | `/inventory/deduct` | `inventory:write` | FEFO across non-expired batches, row-locked. Insufficient stock → 409, nothing changes |
| POST | `/inventory/adjust` | `inventory:adjust` | `{ batchId, newQuantity, reason }` (reason required, never negative) |
| POST | `/inventory/transfers` | `inventory:transfer` | `{ batchId, toFacilityId, quantity, reason? }`. Keeps batch number/expiry. Blocks: more than available, same facility, < 2 days shelf life, cold-chain product to a non-cold facility |
| POST | `/inventory/wastage` | `inventory:wastage` | `{ batchId, quantity, reason }` → `{ transactionId, value }` |
| GET | `/inventory/transactions` | `inventory:read` | Full ledger, filter by facility/product/type |
| GET | `/batches`, `/batches/:id` | `inventory:read` | Batch list with expiry level and quantity at risk |
| PATCH | `/batches/:id` | `inventory:write` | `manufactureDate, supplierId, unitCost` only (quantity changes go through adjust) |
| POST | `/inventory/import/preview` | `inventory:import` | `{ csv }`. Validates, never writes. Returns per-row errors and `errorReportCsv` |
| POST | `/inventory/import/commit` | `inventory:import` | Imports valid rows atomically, reports skipped rows |
| GET | `/inventory/import/template` | `inventory:import` | CSV template |

## Forecasting, risk, anomalies
| Method | Path | Notes |
|---|---|---|
| GET | `/forecasts?facilityId&horizonDays=7|14|30|90&categoryId&search` | Latest stored forecast per product + summary |
| POST | `/forecasts/generate` | `{ productId?, facilityId?, horizonDays }`. Omit `productId` for all products. Stores model, version, history range, back-test accuracy |
| GET | `/forecasts/:id` | Series (`yhat, lo, hi`) + 90 days of actual history |
| GET | `/stock-out?facilityId&levels=CRITICAL,ELEVATED&search` | Re-analyses automatically if older than 15 minutes |
| POST | `/stock-out/analyze` | Force re-analysis |
| GET | `/anomalies?status&severity&facilityId&search` | |
| POST | `/anomalies/analyze` | Scan now (de-duplicated per kind/product/facility/week) |
| PATCH | `/anomalies/:id/status` | `{ status?, note? }`. Resolving needs a note |

```json
GET /api/stock-out?facilityId=… →
{ "success": true, "data": { "counts": { "CRITICAL": 3, "ELEVATED": 11, "NORMAL": 57 }, "rows": [
  { "name": "Novolog Insulin FlexPen", "facility": "Metro Emergency Hub", "available": 12, "incoming": 0,
    "dailyConsumption": 5.73, "daysRemaining": 2.1, "leadTimeDays": 5, "riskScore": 94, "level": "CRITICAL",
    "reorderBy": "2026-11-29", "explanation": "2.1 days of on-hand stock at 5.7 units/day; supplier lead time is about 5 days; stock is expected to run out before a new order could arrive." } ] } }
```

## Procurement
| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/procurement/recommendations` | `analytics:run` | Quantity, cost, reasoning string, ranked suppliers (only suppliers that delivered this product before) |
| GET / POST | `/procurement/purchase-orders` (alias `/purchase-orders`) | read / `procurement:create` | Create always makes a **draft** |
| GET | `…/purchase-orders/:id` | `procurement:read` | Vendors see only their own approved orders |
| PATCH | `…/:id/status` | `procurement:read` + action rules | `{ action: submit\|approve\|reject\|cancel, comment? }`. approve/reject need `procurement:approve`; reject needs a comment; creators cannot approve their own order (except system admin, audited) |
| POST | `…/:id/receive` | `procurement:receive` | `{ items: [{ poItemId, quantity, batchNumber, expiryDate }] }`. Transactional: creates batches, updates stock, records a supplier delivery, moves status to `PARTIALLY_RECEIVED`/`COMPLETED`. Over-receipt → 409 and nothing is saved |

## Expiry, suppliers
| Method | Path | Notes |
|---|---|---|
| GET | `/expiry/batches?facilityId&withinDays&includeExpired&search` | `daysToExpiry`, `quantityAtRisk`, `valueAtRisk`, `slowMoving`, summary |
| GET | `/expiry/alerts` | One alert per batch per threshold (90/60/30 days, expired) |
| GET | `/expiry/batches/:id/targets` | Redistribution plan; ineligible destinations carry a reason; allocation never exceeds the batch |
| GET / POST | `/suppliers` | List with calculated `metrics`, contracts, primary contact, manual `assessment` |
| GET / PATCH | `/suppliers/:id` | |
| GET | `/suppliers/:id/performance` | Calculated metrics + the formula used |
| POST | `/suppliers/:id/assessments` | Manual scorecard (stored separately from calculated metrics) |

## Notifications, alerts, reports, dashboard, Copilot
| Method | Path | Notes |
|---|---|---|
| GET | `/notifications` | `{ unread, items }` (per user) |
| PATCH | `/notifications/:id/read`, POST `/notifications/read-all` | |
| POST | `/notifications/scan` | Run the alert scan now (also every 30 minutes) |
| GET / POST / DELETE | `/alerts`, `/alerts/:id` | Your days-of-cover alert rules |
| GET | `/reports/:type?facilityId&from&to&format=csv|json` | `inventory-summary, low-stock, stock-out-risk, expiry, wastage, procurement, supplier-performance, anomalies`. CSV cells are protected against spreadsheet formula injection |
| GET | `/dashboard/summary` | Totals, risks, expiry value, pending POs, anomalies, supplier reliability, currency config |
| POST | `/copilot/chat` | `{ message ≤ 1000 chars, activeTab? }` → `{ answer, figures[], explanation, dataPeriod, recommendations[], limitations[], references[], suggestedActions[], source: "gemini"|"database", aiAvailable, draftOnly: true }` |
| GET | `/copilot/history`, `/copilot/status` | |

`suggestedActions` only navigate the UI. The Copilot has no endpoint that changes data.
