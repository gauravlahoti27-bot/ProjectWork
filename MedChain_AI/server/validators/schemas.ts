import { z } from "zod";

const id = z.string().min(1).max(40);
const optId = z.string().min(1).max(40).nullish().transform((v) => v ?? null);
export const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").transform((s, ctx) => {
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) { ctx.addIssue({ code: "custom", message: "Not a real calendar date" }); return z.NEVER; }
  return d;
});
const qty = z.number().int().positive().max(10_000_000);
const csv = z.string().transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean));

export const facilityQuery = z.object({ facilityId: z.string().max(40).optional().transform((v) => v || null) });

export const productCreate = z.object({
  sku: z.string().trim().min(2).max(40), name: z.string().trim().min(2).max(160), genericName: z.string().trim().max(160).optional(), ndc: z.string().trim().max(40).optional(),
  categoryId: id, unit: z.string().trim().min(1).max(30), storage: z.string().trim().max(60).default("Ambient"),
  unitCost: z.number().nonnegative().max(100_000_000), minOrderQty: z.number().int().positive().max(1_000_000).default(1),
});
export const productUpdate = productCreate.partial();
export const levelsSchema = z.object({ facilityId: id, minStock: z.number().int().min(0), maxStock: z.number().int().min(0), reorderLevel: z.number().int().min(0), safetyStock: z.number().int().min(0).default(0) })
  .refine((v) => v.maxStock === 0 || v.maxStock >= v.minStock, { message: "Maximum stock must be at least the minimum" });

export const addStockSchema = z.object({ productId: id, facilityId: id, batchNumber: z.string().trim().min(1).max(60), expiryDate: dateOnly, manufactureDate: dateOnly.nullish(), quantity: qty, unitCost: z.number().nonnegative().optional(), supplierId: optId, reason: z.string().trim().max(300).optional() });
export const deductSchema = z.object({ productId: id, facilityId: id, quantity: qty, batchId: id.optional(), reason: z.string().trim().max(300).optional() });
export const adjustSchema = z.object({ batchId: id, newQuantity: z.number().int().min(0).max(10_000_000), reason: z.string().trim().min(3, "A reason is required").max(300) });
export const transferSchema = z.object({ batchId: id, toFacilityId: id, quantity: qty, reason: z.string().trim().max(300).optional() });
export const wastageSchema = z.object({ batchId: id, quantity: qty, reason: z.string().trim().min(3, "A reason is required").max(300) });
export const txnQuery = z.object({ facilityId: z.string().max(40).optional(), productId: z.string().max(40).optional(), type: z.enum(["OPENING", "RECEIPT", "ISSUE", "ADJUSTMENT", "TRANSFER_OUT", "TRANSFER_IN", "WASTAGE"]).optional(), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) });
export const csvBody = z.object({ csv: z.string().min(1).max(2_000_000) });

export const forecastGenerate = z.object({ productId: id.optional(), facilityId: optId, horizonDays: z.union([z.literal(7), z.literal(14), z.literal(30), z.literal(90)]).default(30) });
export const forecastList = z.object({ facilityId: z.string().max(40).optional().transform((v) => v || null), horizonDays: z.coerce.number().refine((v) => [7, 14, 30, 90].includes(v), "horizonDays must be 7, 14, 30 or 90").default(30), categoryId: z.string().max(40).optional(), search: z.string().max(80).optional() });

export const stockOutQuery = z.object({ facilityId: z.string().max(40).optional().transform((v) => v || null), levels: csv.optional().transform((v) => v as ("CRITICAL" | "ELEVATED" | "NORMAL")[] | undefined), search: z.string().max(80).optional() });

export const poCreate = z.object({
  facilityId: id, supplierId: id, expectedDate: dateOnly.nullish(), notes: z.string().trim().max(500).optional(), source: z.enum(["manual", "recommendation"]).default("manual"),
  items: z.array(z.object({ productId: id, quantity: qty, unitCost: z.number().nonnegative().optional() })).min(1).max(100),
});
export const poStatusSchema = z.object({ action: z.enum(["submit", "approve", "reject", "cancel"]), comment: z.string().trim().max(500).optional() });
export const poReceive = z.object({ notes: z.string().trim().max(500).optional(), items: z.array(z.object({ poItemId: id, quantity: qty, batchNumber: z.string().trim().min(1).max(60), expiryDate: dateOnly, manufactureDate: dateOnly.nullish() })).min(1).max(100) });
export const poQuery = z.object({ facilityId: z.string().max(40).optional().transform((v) => v || null), status: csv.optional().transform((v) => v as any[] | undefined) });

export const anomalyQuery = z.object({ facilityId: z.string().max(40).optional().transform((v) => v || null), status: csv.optional().transform((v) => v as any[] | undefined), severity: csv.optional().transform((v) => v as any[] | undefined), search: z.string().max(80).optional() });
export const anomalyPatch = z.object({ status: z.enum(["ACTIVE", "INVESTIGATING", "REVIEWED", "RESOLVED"]).optional(), note: z.string().trim().max(2000).optional() });

export const expiryQuery = z.object({ facilityId: z.string().max(40).optional().transform((v) => v || null), withinDays: z.coerce.number().int().min(0).max(3650).optional(), search: z.string().max(80).optional(), includeExpired: z.enum(["true", "false"]).optional().transform((v) => v === "true") });

export const supplierCreate = z.object({
  code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(160), category: z.string().trim().min(2).max(80), tier: z.string().trim().max(20).optional(),
  contact: z.object({ name: z.string().trim().min(1).max(120), email: z.string().email().max(200).optional(), phone: z.string().max(40).optional() }).optional(),
  contract: z.object({ reference: z.string().trim().min(1).max(60), startDate: dateOnly, endDate: dateOnly }).optional(),
});
export const supplierPatch = z.object({ name: z.string().trim().min(2).max(160).optional(), category: z.string().trim().min(2).max(80).optional(), tier: z.string().trim().max(20).nullish(), active: z.boolean().optional() });
export const assessmentSchema = z.object({ reliabilityScore: z.number().int().min(0).max(100), complianceScore: z.number().int().min(0).max(100), grade: z.enum(["A+", "A", "B", "C"]), notes: z.string().trim().max(1000).optional() });

export const reportQuery = z.object({ facilityId: z.string().max(40).optional().transform((v) => v || null), from: dateOnly.optional(), to: dateOnly.optional(), format: z.enum(["csv", "json"]).default("csv") });
export const alertCreate = z.object({ productId: id, facilityId: optId, thresholdDays: z.number().int().min(1).max(365) });
export const copilotSchema = z.object({ message: z.string().trim().min(1).max(1000), activeTab: z.string().max(60).optional(), conversationId: z.string().max(60).optional() });

export const facilityCreate = z.object({ code: z.string().trim().min(2).max(12).toUpperCase(), name: z.string().trim().min(2).max(120), type: z.string().trim().min(2).max(60), city: z.string().trim().max(80).optional(), coldChain: z.boolean().default(false), latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional() });
export const facilityPatch = facilityCreate.partial().extend({ active: z.boolean().optional() });
export const userCreate = z.object({ email: z.string().trim().toLowerCase().email().max(254), name: z.string().trim().min(2).max(120), password: z.string().min(12, "Use at least 12 characters").max(200), role: z.enum(["SYSTEM_ADMIN", "HOSPITAL_ADMIN", "INVENTORY_MANAGER", "PHARMACIST", "VENDOR"]), facilityIds: z.array(id).default([]), supplierId: optId });
export const userPatch = z.object({ name: z.string().trim().min(2).max(120).optional(), role: z.enum(["SYSTEM_ADMIN", "HOSPITAL_ADMIN", "INVENTORY_MANAGER", "PHARMACIST", "VENDOR"]).optional(), active: z.boolean().optional(), facilityIds: z.array(id).optional(), password: z.string().min(12).max(200).optional() });
