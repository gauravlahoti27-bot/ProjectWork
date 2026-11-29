import { Prisma } from "../generated/prisma/client";
import type { Db } from "../db";
import { DAY, addDays, isoDay, startOfUtcDay } from "../utils/dates";

export const key = (productId: string, facilityId: string) => `${productId}|${facilityId}`;

/**
 * Daily consumption (ISSUE transactions only; wastage and transfers are not demand) per product+facility.
 * Returns oldest-first arrays covering [from, to) with zeros for quiet days.
 */
export async function consumptionSeries(db: Db, p: { facilityIds: string[]; productId?: string; days: number; endExclusive?: Date }) {
  const end = startOfUtcDay(p.endExclusive ?? new Date()); // today is excluded: it is incomplete
  const start = addDays(end, -p.days);
  const out = new Map<string, number[]>();
  if (!p.facilityIds.length) return { series: out, start, end };
  const rows = await db.$queryRaw<{ productId: string; facilityId: string; d: string; q: number }[]>(Prisma.sql`
    SELECT "productId", "facilityId", to_char("occurredAt", 'YYYY-MM-DD') AS d, (-SUM("delta"))::int AS q
    FROM "InventoryTransaction"
    WHERE "type" = 'ISSUE' AND "occurredAt" >= ${start} AND "occurredAt" < ${end}
      AND "facilityId" IN (${Prisma.join(p.facilityIds)})
      ${p.productId ? Prisma.sql`AND "productId" = ${p.productId}` : Prisma.empty}
    GROUP BY 1, 2, 3`);
  const index = new Map<string, number>();
  for (let i = 0; i < p.days; i++) index.set(isoDay(new Date(start.getTime() + i * DAY)), i);
  for (const r of rows) {
    const k = key(r.productId, r.facilityId);
    if (!out.has(k)) out.set(k, Array(p.days).fill(0));
    const i = index.get(r.d);
    if (i !== undefined) out.get(k)![i] = r.q;
  }
  return { series: out, start, end };
}

/** Sum several per-facility series into one aggregate series per product. */
export function aggregateByProduct(series: Map<string, number[]>, days: number) {
  const out = new Map<string, number[]>();
  for (const [k, arr] of series) {
    const pid = k.split("|")[0];
    const cur = out.get(pid) ?? Array(days).fill(0);
    arr.forEach((v, i) => (cur[i] += v));
    out.set(pid, cur);
  }
  return out;
}

/** Number of leading zero days before the first recorded consumption (history that does not exist yet). */
export function trimLeadingZeros(a: number[]) {
  const first = a.findIndex((v) => v > 0);
  return first < 0 ? [] : a.slice(first);
}

export async function availableStock(db: Db, facilityIds: string[], productId?: string) {
  if (!facilityIds.length) return new Map<string, number>();
  const rows = await db.inventoryBatch.groupBy({
    by: ["productId", "facilityId"],
    where: { facilityId: { in: facilityIds }, quantity: { gt: 0 }, expiryDate: { gt: new Date() }, ...(productId ? { productId } : {}) },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [key(r.productId, r.facilityId), r._sum.quantity ?? 0]));
}

export async function incomingStock(db: Db, facilityIds: string[], statuses: ("APPROVED" | "PARTIALLY_RECEIVED" | "DRAFT" | "PENDING_APPROVAL")[]) {
  if (!facilityIds.length) return new Map<string, number>();
  const items = await db.purchaseOrderItem.findMany({
    where: { order: { facilityId: { in: facilityIds }, status: { in: statuses } } },
    select: { productId: true, quantity: true, receivedQty: true, order: { select: { facilityId: true } } },
  });
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it.productId, it.order.facilityId), (m.get(key(it.productId, it.order.facilityId)) ?? 0) + (it.quantity - it.receivedQty));
  return m;
}
