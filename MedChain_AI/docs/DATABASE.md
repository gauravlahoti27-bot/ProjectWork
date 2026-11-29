# Database

PostgreSQL via Prisma 7 (`prisma/schema.prisma`, 32 tables, 9 enums). Quantities are integers; money is `DECIMAL(14,2)`.

```mermaid
erDiagram
  Facility ||--o{ UserFacilityAccess : grants
  User ||--o{ UserFacilityAccess : has
  User ||--o{ UserSession : opens
  ProductCategory ||--o{ Product : groups
  Product ||--o{ FacilityInventory : "levels per facility"
  Product ||--o{ InventoryBatch : "stocked as"
  Facility ||--o{ InventoryBatch : holds
  InventoryBatch ||--o{ InventoryTransaction : ledger
  InventoryBatch ||--o{ StockAdjustment : corrected_by
  InventoryBatch ||--o{ StockTransfer : moved_by
  Supplier ||--o{ SupplierDelivery : delivers
  Supplier ||--o{ PurchaseOrder : receives
  PurchaseOrder ||--o{ PurchaseOrderItem : contains
  PurchaseOrder ||--o{ GoodsReceipt : fulfilled_by
  GoodsReceipt ||--o{ GoodsReceiptItem : lines
  PurchaseOrder ||--o{ ProcurementApproval : decided_by
  Product ||--o{ DemandForecast : forecast
  Product ||--o{ StockOutRisk : risk
  Product ||--o{ Anomaly : flagged
  Anomaly ||--o{ AnomalyNote : notes
  User ||--o{ Notification : receives
```

| Area | Tables |
|---|---|
| Access | `User` (role enum `RoleName`), `UserSession`, `Facility`, `UserFacilityAccess` |
| Catalogue | `ProductCategory`, `Product`, `FacilityInventory` (min/max/reorder/safety per facility) |
| Stock | `InventoryBatch`, `InventoryTransaction` (signed `delta`, type enum), `StockAdjustment`, `StockTransfer` (batch-level movement) |
| Suppliers | `Supplier`, `SupplierContact`, `SupplierContract`, `SupplierDelivery` (source of calculated metrics), `SupplierAssessment` (manual) |
| Procurement | `PurchaseOrder` (status enum `PoStatus`), `PurchaseOrderItem`, `GoodsReceipt`, `GoodsReceiptItem`, `ProcurementApproval` |
| Analytics | `DemandForecast` (model, version, history range, back-test accuracy, series JSON), `StockOutRisk`, `Anomaly`, `AnomalyNote`, `ExpiryAlert`, `AIRecommendation`, `AIAnalysisHistory`, `CopilotMessage` |
| Operations | `Notification`, `Alert` (user rules), `AuditLog` |

Design notes
* **No `Role` table:** a fixed enum keeps authorisation checks in one reviewed place (`server/services/permissions.ts`).
* **No stored "current stock":** derived from batches so it cannot drift. **No `SupplierPerformance` table:** performance is calculated from `SupplierDelivery`; manual scores live in `SupplierAssessment`.
* **Integrity beyond Prisma** (in the migration): `CHECK (quantity >= 0)` on batches, positive transfer and order quantities, `receivedQty <= quantity`.
* Unique constraints: `(facilityId, productId, batchNumber)`, `(productId, facilityId)` on levels and risk, `(userId, dedupeKey)` on notifications, `fingerprint` on anomalies and expiry alerts.
* Demo rows carry `isDemo = true` and are synthetic.

## Migrations
`prisma/migrations/20260101000000_init/migration.sql` is generated from `schema.prisma` by `scripts/gen-migration.mjs` (Prisma naming conventions) and applied cleanly to PostgreSQL in testing. After changing the schema use `npm run db:migrate:dev`. Run `npm run db:check` to confirm the migration folder matches the schema.
