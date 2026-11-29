import type { Db } from "../db";
import { addDays, isoDay } from "../utils/dates";
import { n, round } from "../utils/num";
import { listAnomalies } from "./anomaly";
import { availableStock, key } from "./consumption";
import { listBatches } from "./expiry";
import { assertCan, scopeFacilities, type AuthUser } from "./permissions";
import { listPurchaseOrders } from "./procurement";
import { listStockOut } from "./stockout";
import { listSuppliers } from "./suppliers";
import { badRequest } from "../utils/http";

export const REPORT_TYPES = ["inventory-summary", "low-stock", "stock-out-risk", "expiry", "wastage", "procurement", "supplier-performance", "anomalies"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export interface Report { title: string; columns: string[]; rows: (string | number | null)[][]; generatedAt: string; filters: Record<string, unknown> }

const d = (v: Date | null | undefined) => (v ? isoDay(v) : null);

export async function buildReport(db: Db, user: AuthUser, type: ReportType, f: { facilityId?: string | null; from?: Date; to?: Date; defaultLeadTime: number }): Promise<Report> {
  assertCan(user, "reports:export");
  const facilityIds = scopeFacilities(user, f.facilityId);
  const base = { generatedAt: new Date().toISOString(), filters: { facilityId: f.facilityId ?? "all accessible", from: d(f.from), to: d(f.to) } };
  switch (type) {
    case "inventory-summary":
    case "low-stock": {
      const lines = await db.facilityInventory.findMany({ where: { facilityId: { in: facilityIds }, product: { archived: false } }, include: { product: { include: { category: true } }, facility: true } });
      const stock = await availableStock(db, facilityIds);
      const batches = await db.inventoryBatch.findMany({ where: { facilityId: { in: facilityIds }, quantity: { gt: 0 } }, select: { productId: true, facilityId: true, quantity: true, unitCost: true } });
      const value = new Map<string, number>();
      for (const b of batches) value.set(key(b.productId, b.facilityId), (value.get(key(b.productId, b.facilityId)) ?? 0) + b.quantity * n(b.unitCost));
      let rows = lines.map((l) => {
        const units = stock.get(key(l.productId, l.facilityId)) ?? 0;
        const status = units === 0 ? "Out of stock" : l.reorderLevel > 0 && units < l.reorderLevel ? "Low" : "OK";
        return { l, units, status, val: value.get(key(l.productId, l.facilityId)) ?? 0 };
      });
      if (type === "low-stock") rows = rows.filter((r) => r.status !== "OK");
      return { ...base, title: type === "low-stock" ? "Low-stock report" : "Inventory summary", columns: ["SKU", "Product", "Category", "Facility", "Usable units", "Unit", "Value", "Min", "Max", "Reorder level", "Status"],
        rows: rows.map(({ l, units, status, val }) => [l.product.sku, l.product.name, l.product.category.name, l.facility.name, units, l.product.unit, round(val, 2), l.minStock, l.maxStock, l.reorderLevel, status]) };
    }
    case "stock-out-risk": {
      const r = await listStockOut(db, user, { facilityId: f.facilityId }, { defaultLeadTime: f.defaultLeadTime });
      return { ...base, title: "Stock-out risk report", columns: ["SKU", "Product", "Facility", "Available", "Incoming", "Daily consumption", "Days remaining", "Lead time (days)", "Risk score", "Level", "Reorder by", "Explanation"],
        rows: r.rows.map((x) => [x.sku, x.name, x.facility, x.available, x.incoming, x.dailyConsumption, x.daysRemaining, x.leadTimeDays, x.riskScore, x.level, x.reorderBy, x.explanation]) };
    }
    case "expiry": {
      const r = await listBatches(db, user, { facilityId: f.facilityId, withinDays: 90, includeExpired: true });
      return { ...base, title: "Expiry report", columns: ["SKU", "Product", "Batch", "Facility", "Expiry date", "Days to expiry", "Quantity", "Unit cost", "Quantity at risk", "Value at risk", "Level"],
        rows: r.rows.map((b) => [b.sku, b.name, b.batchNumber, b.facility, d(b.expiryDate), b.daysToExpiry, b.quantity, b.unitCost, b.quantityAtRisk, b.valueAtRisk, b.level]) };
    }
    case "wastage": {
      const txns = await db.inventoryTransaction.findMany({ where: { type: "WASTAGE", facilityId: { in: facilityIds }, occurredAt: { gte: f.from ?? addDays(new Date(), -90), ...(f.to ? { lt: addDays(f.to, 1) } : {}) } }, include: { product: true, facility: true, batch: true }, orderBy: { occurredAt: "desc" } });
      return { ...base, title: "Wastage report", columns: ["Date", "SKU", "Product", "Facility", "Batch", "Quantity written off", "Unit cost", "Value", "Reason"],
        rows: txns.map((t) => [d(t.occurredAt), t.product.sku, t.product.name, t.facility.name, t.batch?.batchNumber ?? null, -t.delta, n(t.batch?.unitCost), round(-t.delta * n(t.batch?.unitCost), 2), t.reason]) };
    }
    case "procurement": {
      const pos = (await listPurchaseOrders(db, user, { facilityId: f.facilityId })).filter((p) => (!f.from || p.createdAt >= f.from) && (!f.to || p.createdAt <= addDays(f.to, 1)));
      return { ...base, title: "Procurement report", columns: ["PO number", "Status", "Facility", "Supplier", "Created", "Approved", "Items", "Total cost", "Source"],
        rows: pos.map((p) => [p.number, p.status, p.facility.name, p.supplier.name, d(p.createdAt), d(p.approvedAt), p.items.map((i: { name: string; quantity: number }) => `${i.name} x${i.quantity}`).join("; "), p.totalCost, p.source]) };
    }
    case "supplier-performance": {
      const s = await listSuppliers(db, user);
      return { ...base, title: "Supplier performance report (calculated from delivery records)", columns: ["Supplier", "Category", "Deliveries (12m)", "On-time %", "Avg delay (days)", "Avg lead time (days)", "Fulfilment %", "Return %", "Reliability", "Grade", "Contract expiry", "Manual compliance score"],
        rows: s.map((x) => [x.name, x.category, x.metrics.deliveries, x.metrics.onTimeRate, x.metrics.avgDelayDays, x.metrics.avgLeadTimeDays, x.metrics.fulfilmentRate, x.metrics.returnRate, x.metrics.reliability, x.metrics.grade, d(x.contractExpiry), x.assessment?.complianceScore ?? null]) };
    }
    case "anomalies": {
      const a = await listAnomalies(db, user, { facilityId: f.facilityId });
      return { ...base, title: "Anomaly report (indicators for review, not findings of misconduct)", columns: ["Detected", "Product", "Facility", "Kind", "Severity", "Status", "Observed", "Baseline", "Deviation %", "Method", "Explanation"],
        rows: a.map((x) => [d(x.detectedAt), x.product.name, x.facility.name, x.kind, x.severity, x.status, x.observed, x.baseline, x.deviationPct, x.method, x.explanation]) };
    }
    default:
      throw badRequest("Unknown report type");
  }
}

/** RFC 4180 CSV with protection against spreadsheet formula injection. */
export function toCsv(report: Report): string {
  const cell = (v: string | number | null) => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [report.columns.map(cell).join(","), ...report.rows.map((r) => r.map(cell).join(","))].join("\r\n") + "\r\n";
}
