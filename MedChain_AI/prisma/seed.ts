/**
 * Demo seed. Everything created here is SYNTHETIC and flagged isDemo = true. No real hospital,
 * patient or supplier data. Refuses to run on a non-empty database unless --force is passed.
 *   npm run db:seed          (empty database only)
 *   npm run db:seed -- --force   (adds demo data even if users exist; may fail on unique values)
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { createDb } from "../server/db";
import { loadEnv } from "../server/config/env";
import { generateAllForecasts } from "../server/services/forecast";
import { scanAndNotify, systemActor } from "../server/services/notifications";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const DAY = 86_400_000;
const NOW = new Date();
const TODAY = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate()));
const at = (daysFromToday: number, hour = 10) => new Date(TODAY.getTime() + daysFromToday * DAY + hour * 3_600_000);
const HISTORY = 120;

function rng(seed: number) { // deterministic so reseeding gives the same demo
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rand = rng(20260101);

const FACILITIES = [
  { code: "CTR", name: "Central Storage Depot", type: "Regional depot", city: "Mumbai", coldChain: true, latitude: 19.07, longitude: 72.88 },
  { code: "CGH", name: "City General Hospital", type: "Hospital", city: "Mumbai", coldChain: true, latitude: 19.02, longitude: 72.84 },
  { code: "WTC", name: "Westside Trauma Center", type: "Trauma center", city: "Mumbai", coldChain: true, latitude: 19.12, longitude: 72.83 },
  { code: "EDC", name: "East District Clinic", type: "Clinic", city: "Thane", coldChain: false, latitude: 19.17, longitude: 72.95 },
  { code: "NRC", name: "North Regional Clinic", type: "Clinic", city: "Vasai", coldChain: false, latitude: 19.25, longitude: 72.86 },
  { code: "MEH", name: "Metro Emergency Hub", type: "Hospital", city: "Mumbai", coldChain: true, latitude: 19.05, longitude: 72.9 },
];

const SUPPLIERS = [
  { code: "MPP", name: "MedPro Pharmaceuticals", category: "Injectables", tier: "Tier 1", onTime: 0.98, fulfil: 0.998, ret: 0.0012, lead: 4, contractDays: 420, contact: "S. Miller", scores: [92, 94, 91, 98, 97, 100] },
  { code: "GLS", name: "Global Life Sciences", category: "Surgical Kits", tier: "Tier 1", onTime: 0.92, fulfil: 0.964, ret: 0.0045, lead: 6, contractDays: 560, contact: "D. Vance", scores: [88, 90, 92, 91, 95, 98] },
  { code: "APX", name: "Apex Med Supplies", category: "Diagnostics", tier: "Tier 3", onTime: 0.74, fulfil: 0.842, ret: 0.021, lead: 8, contractDays: 24, contact: "R. Jenkins", scores: [95, 91, 86, 82, 80, 78] },
  { code: "PCL", name: "Polar Cold Chain Logistics", category: "Cold Chain", tier: "Tier 2", onTime: 0.87, fulfil: 0.94, ret: 0.0028, lead: 5, contractDays: 340, contact: "E. Laurent", scores: [84, 85, 87, 86, 88, 89] },
  { code: "SYN", name: "Synergy Medical", category: "General Consumables", tier: "Tier 1", onTime: 0.95, fulfil: 0.981, ret: 0.0032, lead: 3, contractDays: 600, contact: "T. Chen", scores: [93, 94, 95, 94, 96, 97] },
  { code: "BPD", name: "BioPharma Direct", category: "Oncology", tier: "Tier 1", onTime: 0.97, fulfil: 0.992, ret: 0.0008, lead: 4, contractDays: 300, contact: "A. Kowalski", scores: [94, 95, 96, 97, 98, 99] },
];

const SUPPLIER_FOR: Record<string, string> = {
  Antibiotics: "MPP", Analgesics: "MPP", Endocrinology: "PCL", Vaccines: "PCL", Cardiovascular: "GLS", Anesthetics: "GLS",
  Emergency: "SYN", Anticoagulants: "BPD", Respiratory: "SYN", Consumables: "SYN", Gloves: "APX",
};

type Line = { f: string; mu: number; cover: number; spike?: number; drop?: number; rising?: boolean; histDays?: number };
interface Prod { sku: string; name: string; generic?: string; cat: string; unit: string; storage?: string; cost: number; moq?: number; ndc?: string; supplier?: string; lines: Line[] }

const PRODUCTS: Prod[] = [
  { sku: "PH-AMX-500", name: "Amoxicillin 500mg", generic: "Amoxicillin", cat: "Antibiotics", unit: "capsule", cost: 7, moq: 500, lines: [{ f: "CTR", mu: 420, cover: 22 }, { f: "CGH", mu: 160, cover: 25 }, { f: "EDC", mu: 90, cover: 20 }, { f: "NRC", mu: 70, cover: 24 }] },
  { sku: "PH-IGL-100", name: "Insulin Glargine 100U/mL", generic: "Insulin glargine", cat: "Endocrinology", unit: "vial", storage: "Cold chain 2-8°C", cost: 850, ndc: "00088-2220-33", lines: [{ f: "CTR", mu: 45, cover: 5.5 }, { f: "CGH", mu: 18, cover: 12 }, { f: "WTC", mu: 9, cover: 20 }] },
  { sku: "VX-FLU-Q", name: "Influenza Vaccine (Quad)", cat: "Vaccines", unit: "dose", storage: "Cold chain 2-8°C", cost: 650, lines: [{ f: "CTR", mu: 40, cover: 18, rising: true }, { f: "CGH", mu: 22, cover: 20, rising: true }, { f: "MEH", mu: 10, cover: 24 }] },
  { sku: "PH-APAP-IV", name: "Acetaminophen 500mg IV", generic: "Paracetamol", cat: "Analgesics", unit: "vial", cost: 45, lines: [{ f: "CTR", mu: 280, cover: 26 }, { f: "CGH", mu: 120, cover: 24 }, { f: "WTC", mu: 80, cover: 22 }] },
  { sku: "PH-ATV-20", name: "Atorvastatin 20mg", cat: "Cardiovascular", unit: "tablet", cost: 4, moq: 1000, lines: [{ f: "CTR", mu: 500, cover: 30 }, { f: "CGH", mu: 210, cover: 28 }, { f: "EDC", mu: 120, cover: 30 }, { f: "NRC", mu: 90, cover: 30 }] },
  { sku: "PH-PPF-10", name: "Propofol 10mg/mL", cat: "Anesthetics", unit: "ampoule", cost: 95, ndc: "00409-4332-01", lines: [{ f: "CGH", mu: 30, cover: 6 }, { f: "WTC", mu: 22, cover: 14 }, { f: "MEH", mu: 15, cover: 18 }] },
  { sku: "EM-EPI-1", name: "Epinephrine 1mg/mL", cat: "Emergency", unit: "syringe", cost: 60, ndc: "00409-7201-01", lines: [{ f: "CTR", mu: 38, cover: 8.4 }, { f: "CGH", mu: 22, cover: 12 }, { f: "WTC", mu: 28, cover: 10 }, { f: "MEH", mu: 14, cover: 16 }] },
  { sku: "PH-HEP-5K", name: "Heparin 5000U/mL", cat: "Anticoagulants", unit: "vial", cost: 120, ndc: "00641-0400-25", lines: [{ f: "CTR", mu: 52, cover: 10 }, { f: "CGH", mu: 30, cover: 14 }, { f: "WTC", mu: 24, cover: 16 }] },
  { sku: "PH-CTX-1G", name: "Ceftriaxone 1g Vial", cat: "Antibiotics", unit: "vial", cost: 38, ndc: "00781-3200-95", lines: [{ f: "CTR", mu: 80, cover: 5.8 }, { f: "CGH", mu: 40, cover: 15 }, { f: "NRC", mu: 18, cover: 25 }] },
  { sku: "PH-ALB-INH", name: "Albuterol Inhalation Solution", cat: "Respiratory", unit: "ampoule", cost: 22, lines: [{ f: "CTR", mu: 31, cover: 6.8 }, { f: "CGH", mu: 15, cover: 14 }, { f: "EDC", mu: 12, cover: 18 }] },
  { sku: "PH-CFX-200", name: "Cefixime 200mg Tablets", cat: "Antibiotics", unit: "tablet", cost: 14, moq: 100, lines: [{ f: "CTR", mu: 90, cover: 20 }, { f: "CGH", mu: 40, cover: 18, spike: 1.8 }, { f: "EDC", mu: 25, cover: 20 }, { f: "NRC", mu: 18, cover: 22 }] },
  { sku: "PP-N95", name: "N95 Respirator Masks", cat: "Consumables", unit: "mask", cost: 38, moq: 50, lines: [{ f: "CTR", mu: 120, cover: 20 }, { f: "CGH", mu: 55, cover: 18, spike: 2.4 }, { f: "WTC", mu: 30, cover: 22 }] },
  { sku: "SU-GLV-LF", name: "Surgical Gloves (Latex-Free)", cat: "Consumables", unit: "pair", cost: 6, moq: 500, supplier: "APX", lines: [{ f: "CTR", mu: 350, cover: 14 }, { f: "CGH", mu: 140, cover: 16 }, { f: "WTC", mu: 90, cover: 18 }, { f: "EDC", mu: 40, cover: 22 }] },
  { sku: "SU-SYR-10", name: "Sterile Luer-Lock Syringes 10mL", cat: "Consumables", unit: "unit", cost: 5, moq: 200, lines: [{ f: "CTR", mu: 200, cover: 20 }, { f: "CGH", mu: 90, cover: 22 }, { f: "WTC", mu: 70, cover: 20 }, { f: "EDC", mu: 30, cover: 25 }, { f: "NRC", mu: 25, cover: 25 }] },
  { sku: "SU-SAL-10", name: "Saline Flush 10mL", cat: "Consumables", unit: "unit", cost: 9, moq: 100, lines: [{ f: "CTR", mu: 220, cover: 24 }, { f: "CGH", mu: 100, cover: 22 }, { f: "WTC", mu: 80, cover: 20 }, { f: "EDC", mu: 35, cover: 26, drop: 0.35 }] },
  { sku: "PH-ENX-40", name: "Enoxaparin 40mg/0.4mL", cat: "Anticoagulants", unit: "syringe", cost: 210, lines: [{ f: "CTR", mu: 30, cover: 20 }, { f: "CGH", mu: 20, cover: 22 }, { f: "WTC", mu: 22, cover: 16 }] },
  { sku: "PH-AMD-50", name: "Amiodarone HCl 50mg/mL", cat: "Cardiovascular", unit: "ampoule", cost: 150, lines: [{ f: "CTR", mu: 15, cover: 24 }, { f: "CGH", mu: 9, cover: 20 }, { f: "WTC", mu: 8, cover: 22 }] },
  { sku: "PH-NVL-FP", name: "Novolog Insulin FlexPen", cat: "Endocrinology", unit: "pen", storage: "Cold chain 2-8°C", cost: 780, lines: [{ f: "CTR", mu: 14, cover: 15 }, { f: "WTC", mu: 12, cover: 3 }, { f: "CGH", mu: 8, cover: 4 }, { f: "MEH", mu: 6, cover: 2 }] },
  { sku: "PH-ASA-81", name: "Aspirin 81mg", cat: "Cardiovascular", unit: "tablet", cost: 1.5, moq: 1000, lines: [{ f: "CTR", mu: 450, cover: 26 }, { f: "CGH", mu: 180, cover: 28 }, { f: "EDC", mu: 90, cover: 30 }, { f: "NRC", mu: 70, cover: 30 }] },
  { sku: "PH-LIS-10", name: "Lisinopril 10mg", cat: "Cardiovascular", unit: "tablet", cost: 3, moq: 1000, lines: [{ f: "CTR", mu: 280, cover: 30 }, { f: "CGH", mu: 120, cover: 30 }, { f: "NRC", mu: 50, cover: 28 }] },
  // Deliberately new: only 18 days of history, to show the "insufficient data" path of the forecaster
  { sku: "PH-SEM-1", name: "Semaglutide 1mg Pen (new listing)", cat: "Endocrinology", unit: "pen", storage: "Cold chain 2-8°C", cost: 4200, lines: [{ f: "CTR", mu: 6, cover: 20, histDays: 18 }] },
];

const seasonality = [1.0, 1.08, 1.1, 1.05, 1.0, 0.72, 0.62]; // by getUTCDay offset (Sun..Sat approximations)
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function main() {
  if ((await db.user.count()) > 0 && !process.argv.includes("--force")) {
    console.log("The database already contains users: seed skipped. Use `npm run db:reset` for a clean demo database.");
    return;
  }
  console.log("Seeding synthetic demo data...");
  const password = process.env.SEED_DEMO_PASSWORD || "MedChain!Demo2026";
  const hash = await bcrypt.hash(password, 10);

  const facilities = Object.fromEntries(await Promise.all(FACILITIES.map(async (f) => [f.code, await db.facility.create({ data: { ...f, isDemo: true } })])));
  const suppliers = Object.fromEntries(await Promise.all(SUPPLIERS.map(async (s) => [s.code, await db.supplier.create({ data: {
    code: s.code, name: s.name, category: s.category, tier: s.tier, isDemo: true,
    contacts: { create: { name: s.contact, email: `${s.contact.split(" ")[1].toLowerCase()}@example.invalid`, isPrimary: true } },
    contracts: { create: { reference: `CT-${s.code}-2026`, startDate: at(-365), endDate: at(s.contractDays) } },
  } })])));

  const users = [
    { email: "admin@medchain.demo", name: "Asha Verma (System Admin)", role: "SYSTEM_ADMIN" as const, fac: [] as string[] },
    { email: "hospital.admin@medchain.demo", name: "Dr. Rohan Mehta (Hospital Admin)", role: "HOSPITAL_ADMIN" as const, fac: ["CTR", "CGH", "WTC", "MEH"] },
    { email: "manager@medchain.demo", name: "Priya Nair (Inventory Manager)", role: "INVENTORY_MANAGER" as const, fac: ["CTR", "CGH", "EDC", "NRC"] },
    { email: "pharmacist@medchain.demo", name: "Imran Shaikh (Pharmacist)", role: "PHARMACIST" as const, fac: ["CGH"] },
    { email: "vendor@medchain.demo", name: "S. Miller (MedPro Partner)", role: "VENDOR" as const, fac: [] as string[], supplier: "MPP" },
  ];
  const userRows: Record<string, { id: string }> = {};
  for (const u of users) {
    const row = await db.user.create({ data: { email: u.email, name: u.name, role: u.role, passwordHash: hash, isDemo: true, supplierId: u.supplier ? suppliers[u.supplier].id : null, facilities: { create: u.fac.map((c) => ({ facilityId: facilities[c].id })) } } });
    userRows[u.email] = row;
  }
  const managerId = userRows["manager@medchain.demo"].id;
  const adminId = userRows["admin@medchain.demo"].id;
  const hospAdminId = userRows["hospital.admin@medchain.demo"].id;

  const categories = Object.fromEntries(await Promise.all([...new Set(PRODUCTS.map((p) => p.cat))].map(async (name) => [name, await db.productCategory.create({ data: { name } })])));

  const txns: any[] = [];
  const batchesByKey: Record<string, any[]> = {};

  for (const p of PRODUCTS) {
    const product = await db.product.create({ data: { sku: p.sku, name: p.name, genericName: p.generic, ndc: p.ndc, categoryId: categories[p.cat].id, unit: p.unit, storage: p.storage ?? "Ambient", unitCost: p.cost, minOrderQty: p.moq ?? 1, isDemo: true } });
    const supplierCode = p.supplier ?? SUPPLIER_FOR[p.cat];
    for (const line of p.lines) {
      const fac = facilities[line.f];
      const days = line.histDays ?? HISTORY;
      // --- daily consumption history (oldest -> yesterday)
      const daily: number[] = [];
      for (let i = days; i >= 1; i--) {
        const date = new Date(TODAY.getTime() - i * DAY);
        let v = line.mu * seasonality[date.getUTCDay()] * (0.85 + rand() * 0.3);
        if (line.rising && i <= 35) v *= 1 + ((36 - i) / 35) * 0.9; // seasonal ramp-up
        if (line.spike && i <= 3) v *= line.spike;
        if (line.drop && i <= 3) v *= line.drop;
        daily.push(Math.max(0, Math.round(v)));
      }
      const totalIssued = daily.reduce((s, x) => s + x, 0);
      const target = Math.round(line.mu * line.cover);
      const q1 = Math.round(target * 0.4), q2 = target - q1;
      const allotA = Math.round(totalIssued * 0.78);
      const mk = (suffix: string, qty: number, issued: number, expiryDays: number, receivedDaysAgo: number) => ({
        productId: product.id, facilityId: fac.id, supplierId: suppliers[supplierCode].id, batchNumber: `${p.sku.split("-").slice(-1)[0]}-${line.f}-${suffix}`,
        manufactureDate: at(-receivedDaysAgo - 60), expiryDate: at(expiryDays), quantity: qty, initialQuantity: qty + issued, unitCost: p.cost, receivedAt: at(-receivedDaysAgo), isDemo: true,
      });
      const defs = [mk("A", q1, allotA, 150 + Math.floor(rand() * 60), days), mk("B", q2, totalIssued - allotA, 300 + Math.floor(rand() * 60), days)];
      const created: Awaited<ReturnType<typeof db.inventoryBatch.create>>[] = [];
      for (const d of defs) created.push(await db.inventoryBatch.create({ data: d }));
      batchesByKey[`${p.sku}|${line.f}`] = created;

      await db.facilityInventory.create({ data: { productId: product.id, facilityId: fac.id, minStock: Math.round(line.mu * 5), maxStock: Math.round(line.mu * 45), reorderLevel: Math.round(line.mu * 10), safetyStock: Math.round(line.mu * 3) } });

      // opening receipts, then daily issues allocated first-expiry-first-out
      for (const b of created) txns.push({ type: "OPENING", productId: product.id, facilityId: fac.id, batchId: b.id, delta: b.initialQuantity, reason: "Opening balance (demo)", referenceType: "seed", occurredAt: at(-days, 8), isDemo: true });
      let remainingA = allotA;
      daily.forEach((qty, idx) => {
        if (!qty) return;
        const date = at(-(days - idx), 11);
        const fromA = Math.min(qty, remainingA);
        remainingA -= fromA;
        const push = (batch: any, q: number) => q > 0 && txns.push({ type: "ISSUE", productId: product.id, facilityId: fac.id, batchId: batch.id, delta: -q, reason: "Ward dispensing (demo)", referenceType: "seed", occurredAt: date, isDemo: true });
        push(created[0], fromA);
        push(created[1], qty - fromA);
      });
    }
  }
  for (const part of chunk(txns, 1000)) await db.inventoryTransaction.createMany({ data: part });
  console.log(`  ${txns.length} inventory transactions`);

  // ---- near-expiry bulk batches (slow-moving, redistribution demo) and one expired batch
  const find = async (sku: string) => (await db.product.findUniqueOrThrow({ where: { sku } }));
  const bulk = [
    { sku: "PH-NVL-FP", f: "CTR", batch: "NVL-9921A", qty: 4500, days: 14 },
    { sku: "PH-CTX-1G", f: "NRC", batch: "CTX-4410X", qty: 1200, days: 22 },
    { sku: "PH-AMD-50", f: "CGH", batch: "AMD-0022Z", qty: 850, days: 28 },
    { sku: "PH-PPF-10", f: "MEH", batch: "PPF-7740K", qty: 2400, days: 18 },
    { sku: "PH-ENX-40", f: "CTR", batch: "ENX-1192M", qty: 3100, days: 25 },
    { sku: "PH-CTX-1G", f: "CGH", batch: "CTX-EXPD", qty: 60, days: -5 }, // expired, awaiting disposal
  ];
  for (const b of bulk) {
    const p = await find(b.sku);
    const batch = await db.inventoryBatch.create({ data: { productId: p.id, facilityId: facilities[b.f].id, supplierId: suppliers[SUPPLIER_FOR.Antibiotics].id, batchNumber: b.batch, manufactureDate: at(b.days - 700), expiryDate: at(b.days), quantity: b.qty, initialQuantity: b.qty, unitCost: p.unitCost, receivedAt: at(-30), isDemo: true } });
    await db.inventoryTransaction.create({ data: { type: "RECEIPT", productId: p.id, facilityId: facilities[b.f].id, batchId: batch.id, delta: b.qty, reason: "Bulk delivery (demo)", referenceType: "seed", occurredAt: at(-30, 9), isDemo: true } });
  }

  // ---- repeated adjustments (anomaly demo) and some wastage history
  const hep = await find("PH-HEP-5K");
  const hepBatch = batchesByKey["PH-HEP-5K|WTC"][0];
  let hepQty = hepBatch.quantity;
  for (const [daysAgo, delta] of [[9, -40], [5, -55], [2, -30]] as const) {
    const t = await db.inventoryTransaction.create({ data: { type: "ADJUSTMENT", productId: hep.id, facilityId: facilities.WTC.id, batchId: hepBatch.id, delta, reason: "Cycle count variance (demo)", referenceType: "adjustment", userId: managerId, occurredAt: at(-daysAgo, 15), isDemo: true } });
    await db.stockAdjustment.create({ data: { batchId: hepBatch.id, previousQty: hepQty, newQty: hepQty + delta, reason: "Cycle count variance (demo)", userId: managerId, transactionId: t.id } });
    hepQty += delta;
  }
  await db.inventoryBatch.update({ where: { id: hepBatch.id }, data: { quantity: Math.max(0, hepQty) } });
  const ceft = await find("PH-CTX-1G");
  const wastedBatch = batchesByKey["PH-CTX-1G|NRC"][0];
  for (const [daysAgo, qty] of [[50, 40], [21, 25]] as const) {
    await db.inventoryBatch.update({ where: { id: wastedBatch.id }, data: { quantity: { decrement: qty } } });
    await db.inventoryTransaction.create({ data: { type: "WASTAGE", productId: ceft.id, facilityId: facilities.NRC.id, batchId: wastedBatch.id, delta: -qty, reason: "Damaged in storage (demo)", referenceType: "wastage", userId: managerId, occurredAt: at(-daysAgo, 14), isDemo: true } });
  }

  // ---- supplier delivery history (12 months), manual assessments
  for (const s of SUPPLIERS) {
    for (let k = 0; k < 24; k++) {
      const ordered = at(-Math.round(k * 15 + rand() * 6), 9);
      const planned = Math.max(2, Math.round(s.lead + (rand() - 0.5) * 2));
      const onTime = rand() < s.onTime;
      const delay = onTime ? 0 : 1 + Math.floor(rand() * 6);
      const expected = new Date(ordered.getTime() + planned * DAY);
      const qty = 500 + Math.floor(rand() * 4000);
      const received = Math.round(qty * Math.min(1, s.fulfil + (rand() - 0.5) * 0.04));
      await db.supplierDelivery.create({ data: { supplierId: suppliers[s.code].id, createdAt: ordered, expectedDate: expected, deliveredDate: new Date(expected.getTime() + delay * DAY), orderedQty: qty, receivedQty: received, returnedQty: Math.round(received * s.ret), isDemo: true } });
    }
    for (let m = 0; m < s.scores.length; m++) {
      await db.supplierAssessment.create({ data: { supplierId: suppliers[s.code].id, assessorId: adminId, reliabilityScore: Math.round(s.scores[m]), complianceScore: Math.round(s.scores[m]), grade: s.scores[m] >= 97 ? "A+" : s.scores[m] >= 92 ? "A" : s.scores[m] >= 85 ? "B" : "C", notes: "Quarterly review (demo)", createdAt: at(-30 * (s.scores.length - m)) } });
    }
  }

  // ---- purchase orders: history for the "unusual quantity" rule, plus one of each live status
  const amx = await find("PH-AMX-500");
  const mkPo = async (n: string, status: any, supplier: string, fac: string, items: [string, number][], createdDaysAgo: number, extra: any = {}) => {
    let total = 0; const itemRows = [];
    for (const [sku, qty] of items) { const pr = await find(sku); total += qty * Number(pr.unitCost); itemRows.push({ productId: pr.id, quantity: qty, receivedQty: extra.fullyReceived ? qty : 0, unitCost: pr.unitCost }); }
    const { fullyReceived: _f, ...rest } = extra;
    return db.purchaseOrder.create({ data: { number: n, status, supplierId: suppliers[supplier].id, facilityId: facilities[fac].id, createdById: managerId, totalCost: total, createdAt: at(-createdDaysAgo), isDemo: true, items: { create: itemRows }, ...rest } });
  };
  for (let i = 0; i < 6; i++) await mkPo(`PO-HIST-${100 + i}`, "COMPLETED", "MPP", "CTR", [["PH-AMX-500", 2800 + Math.round(rand() * 800)]], 120 - i * 14, { approvedById: hospAdminId, approvedAt: at(-118 + i * -14), expectedDate: at(-110 - i * 14), submittedAt: at(-119 - i * 14), fullyReceived: true });
  await mkPo("PO-9842", "DRAFT", "PCL", "CTR", [["PH-IGL-100", 1200]], 1);
  await mkPo("PO-9843", "PENDING_APPROVAL", "SYN", "CTR", [["PP-N95", 5000]], 2, { submittedAt: at(-2) });
  await mkPo("PO-9844", "PENDING_APPROVAL", "MPP", "CTR", [["PH-AMX-500", 12000]], 1, { submittedAt: at(-1), notes: "Quarterly top-up (demo)" }); // unusually large -> anomaly
  await mkPo("PO-9845", "APPROVED", "SYN", "CGH", [["SU-SYR-10", 8000]], 6, { approvedById: hospAdminId, approvedAt: at(-5), submittedAt: at(-6), expectedDate: at(3) });
  await mkPo("PO-9846", "APPROVED", "GLS", "WTC", [["PH-ATV-20", 6000]], 12, { approvedById: hospAdminId, approvedAt: at(-11), submittedAt: at(-12), expectedDate: at(-3) }); // overdue -> delivery-delay alert
  await mkPo("PO-9847", "REJECTED", "APX", "EDC", [["SU-GLV-LF", 20000]], 9, { submittedAt: at(-9), rejectionReason: "Quantity far above 30-day need (demo)" });

  console.log("  suppliers, purchase orders and deliveries");
  const actor = await systemActor(db);
  await generateAllForecasts(db, actor, { facilityId: null, horizonDays: 30 });
  const scan = await scanAndNotify(db, { defaultLeadTime: env.DEFAULT_LEAD_TIME_DAYS });
  console.log(`  forecasts generated, ${scan.created} notifications created`);
  console.log(`\nDone. Demo logins (password: ${password}):`);
  for (const u of users) console.log(`  ${u.role.padEnd(18)} ${u.email}`);
  console.log("\nThese accounts are for demonstration only. Change or delete them before any real use.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
