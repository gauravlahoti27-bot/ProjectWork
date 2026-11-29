import { parse } from "csv-parse/sync";
import type { Db } from "../db";
import { audit } from "./audit";
import { receiveIntoBatch } from "./inventory";
import { assertCan, can, type AuthUser } from "./permissions";
import { badRequest } from "../utils/http";

export const MAX_IMPORT_ROWS = 2000;
export const CSV_TEMPLATE = "sku,facilityCode,batchNumber,expiryDate,quantity,unitCost,manufactureDate,reason\r\nPH-AMX-500,CTR,B-2027-001,2027-06-30,500,3.10,2026-06-01,Opening balance\r\n";

export interface ImportRow { line: number; valid: boolean; errors: string[]; data: Record<string, string> }

const REQUIRED = ["sku", "facilitycode", "batchnumber", "expirydate", "quantity"];

function parseDate(v: string | undefined) {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : d;
}

export async function validateCsv(db: Db, user: AuthUser, csv: string) {
  assertCan(user, "inventory:import");
  let records: Record<string, string>[];
  try {
    records = parse(csv, { columns: (h: string[]) => h.map((x) => x.trim().toLowerCase()), skip_empty_lines: true, trim: true, bom: true, relax_column_count: false });
  } catch (e: any) {
    throw badRequest(`The file is not valid CSV: ${e.message}`);
  }
  if (!records.length) throw badRequest("The file has no data rows");
  if (records.length > MAX_IMPORT_ROWS) throw badRequest(`Too many rows: the limit is ${MAX_IMPORT_ROWS} per import`);
  const headers = Object.keys(records[0]);
  const missing = REQUIRED.filter((h) => !headers.includes(h));
  if (missing.length) throw badRequest(`Missing required column(s): ${missing.join(", ")}`);

  const products = new Map((await db.product.findMany({ where: { archived: false } })).map((p) => [p.sku.toLowerCase(), p]));
  const facilities = new Map((await db.facility.findMany({ where: { active: true } })).map((f) => [f.code.toLowerCase(), f]));
  const seen = new Set<string>();
  const rows: (ImportRow & { parsed?: any })[] = records.map((r, i) => {
    const errors: string[] = [];
    const product = products.get((r.sku ?? "").toLowerCase());
    const facility = facilities.get((r.facilitycode ?? "").toLowerCase());
    if (!product) errors.push(`Unknown or archived SKU "${r.sku}"`);
    if (!facility) errors.push(`Unknown facility code "${r.facilitycode}"`);
    else if (!user.facilityIds.includes(facility.id)) errors.push(`You do not have access to facility ${facility.code}`);
    if (!r.batchnumber) errors.push("Batch number is required");
    const qty = Number(r.quantity);
    if (!Number.isInteger(qty) || qty <= 0) errors.push("Quantity must be a positive whole number");
    const expiry = parseDate(r.expirydate);
    if (!expiry) errors.push("Expiry date must be a real date in YYYY-MM-DD format");
    else if (expiry <= new Date()) errors.push("Expiry date is in the past");
    const mfg = parseDate(r.manufacturedate);
    if (r.manufacturedate && mfg === undefined) errors.push("Manufacture date must be YYYY-MM-DD");
    if (mfg && expiry && mfg >= expiry) errors.push("Manufacture date must be before expiry date");
    const cost = r.unitcost ? Number(r.unitcost) : undefined;
    if (cost !== undefined && (!Number.isFinite(cost) || cost < 0)) errors.push("Unit cost must be a non-negative number");
    const dup = `${facility?.id}|${product?.id}|${r.batchnumber}`;
    if (product && facility && seen.has(dup)) errors.push("Duplicate batch within this file");
    seen.add(dup);
    return { line: i + 2, valid: errors.length === 0, errors, data: r, parsed: errors.length ? undefined : { productId: product!.id, facilityId: facility!.id, batchNumber: r.batchnumber, expiryDate: expiry!, manufactureDate: mfg ?? null, quantity: qty, unitCost: cost ?? Number(product!.unitCost), reason: r.reason || "CSV import" } };
  });
  return rows;
}

export async function previewCsv(db: Db, user: AuthUser, csv: string) {
  const rows = await validateCsv(db, user, csv);
  return { total: rows.length, valid: rows.filter((r) => r.valid).length, invalid: rows.filter((r) => !r.valid).length, rows: rows.slice(0, 500).map(({ parsed: _p, ...r }) => r), errorReportCsv: errorReport(rows) };
}

export function errorReport(rows: ImportRow[]) {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  return ["line,errors,sku,facilityCode,batchNumber,expiryDate,quantity", ...rows.filter((r) => !r.valid).map((r) => [r.line, q(r.errors.join("; ")), q(r.data.sku ?? ""), q(r.data.facilitycode ?? ""), q(r.data.batchnumber ?? ""), q(r.data.expirydate ?? ""), q(r.data.quantity ?? "")].join(","))].join("\r\n") + "\r\n";
}

/** Commits only the valid rows, atomically; invalid rows are reported and skipped. */
export async function commitCsv(db: Db, user: AuthUser, csv: string) {
  if (!can(user, "inventory:import")) assertCan(user, "inventory:import");
  const rows = await validateCsv(db, user, csv);
  const good = rows.filter((r) => r.valid);
  if (!good.length) throw badRequest("No valid rows to import", { errorReportCsv: errorReport(rows) });
  await db.$transaction(async (tx) => {
    for (const r of good) await receiveIntoBatch(tx, { ...r.parsed, userId: user.id, referenceType: "csv_import", type: "RECEIPT" });
    await audit(tx, { userId: user.id, action: "inventory.csv_import", entityType: "InventoryBatch", details: { imported: good.length, skipped: rows.length - good.length } });
  });
  return { imported: good.length, skipped: rows.length - good.length, errorReportCsv: rows.length > good.length ? errorReport(rows) : null };
}
