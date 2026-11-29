import type { Db } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { audit } from "./audit";
import { assertCan, assertFacility, type AuthUser } from "./permissions";
import { badRequest, conflict, notFound } from "../utils/http";
import { addDays, startOfUtcDay } from "../utils/dates";

export type Tx = Prisma.TransactionClient;
export const MIN_SHELF_LIFE_DAYS_FOR_TRANSFER = 2;

interface LockedBatch { id: string; quantity: number; expiryDate: Date }

/** Lock the given batch rows so concurrent requests cannot both spend the same stock. */
async function lockBatch(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<LockedBatch[]>`SELECT "id","quantity","expiryDate" FROM "InventoryBatch" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows[0]) throw notFound("Batch not found");
  return rows[0];
}

/** Create or top-up a batch and record the receipt. Shared by manual stock-in, CSV import and goods receipt. */
export async function receiveIntoBatch(
  tx: Tx,
  p: {
    productId: string; facilityId: string; batchNumber: string; expiryDate: Date; manufactureDate?: Date | null;
    quantity: number; unitCost: number | string; supplierId?: string | null; reason?: string; userId: string;
    referenceType?: string; referenceId?: string; type?: "RECEIPT" | "TRANSFER_IN" | "OPENING";
  },
) {
  const existing = await tx.inventoryBatch.findUnique({
    where: { facilityId_productId_batchNumber: { facilityId: p.facilityId, productId: p.productId, batchNumber: p.batchNumber } },
  });
  let batch;
  if (existing) {
    if (existing.expiryDate.getTime() !== p.expiryDate.getTime()) {
      throw conflict(`Batch ${p.batchNumber} already exists at this facility with a different expiry date. Use a new batch number.`);
    }
    batch = await tx.inventoryBatch.update({
      where: { id: existing.id },
      data: { quantity: { increment: p.quantity }, initialQuantity: { increment: p.quantity } },
    });
  } else {
    batch = await tx.inventoryBatch.create({
      data: {
        productId: p.productId, facilityId: p.facilityId, batchNumber: p.batchNumber, expiryDate: p.expiryDate,
        manufactureDate: p.manufactureDate ?? null, quantity: p.quantity, initialQuantity: p.quantity,
        unitCost: p.unitCost, supplierId: p.supplierId ?? null,
      },
    });
  }
  const txn = await tx.inventoryTransaction.create({
    data: {
      type: p.type ?? "RECEIPT", productId: p.productId, facilityId: p.facilityId, batchId: batch.id, delta: p.quantity,
      reason: p.reason ?? null, referenceType: p.referenceType ?? "manual", referenceId: p.referenceId ?? null, userId: p.userId,
    },
  });
  return { batch, txn };
}

export interface AddStockInput {
  productId: string; facilityId: string; batchNumber: string; expiryDate: Date; manufactureDate?: Date | null;
  quantity: number; unitCost?: number; supplierId?: string | null; reason?: string;
}

export async function addStock(db: Db, user: AuthUser, input: AddStockInput) {
  assertCan(user, "inventory:write");
  assertFacility(user, input.facilityId);
  if (input.expiryDate <= startOfUtcDay(new Date())) throw badRequest("Cannot receive a batch that is already expired");
  if (input.manufactureDate && input.manufactureDate >= input.expiryDate) throw badRequest("Manufacturing date must be before the expiry date");
  return db.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: input.productId } });
    if (!product || product.archived) throw notFound("Product not found or archived");
    const facility = await tx.facility.findUnique({ where: { id: input.facilityId } });
    if (!facility || !facility.active) throw notFound("Facility not found");
    const { batch, txn } = await receiveIntoBatch(tx, { ...input, unitCost: input.unitCost ?? Number(product.unitCost), userId: user.id });
    await audit(tx, { userId: user.id, action: "inventory.stock_added", entityType: "InventoryBatch", entityId: batch.id, facilityId: input.facilityId, details: { productId: input.productId, quantity: input.quantity, batchNumber: input.batchNumber, transactionId: txn.id } });
    return batch;
  });
}

export interface DeductInput { productId: string; facilityId: string; quantity: number; reason?: string; batchId?: string }

/** Issue stock using First-Expiry-First-Out across non-expired batches (or one chosen batch). */
export async function deductStock(db: Db, user: AuthUser, input: DeductInput) {
  assertCan(user, "inventory:write");
  assertFacility(user, input.facilityId);
  return db.$transaction(async (tx) => {
    const candidates = input.batchId
      ? await tx.$queryRaw<(LockedBatch & { facilityId: string; productId: string })[]>`
          SELECT "id","quantity","expiryDate","facilityId","productId" FROM "InventoryBatch"
          WHERE "id" = ${input.batchId} AND "facilityId" = ${input.facilityId} AND "productId" = ${input.productId} FOR UPDATE`
      : await tx.$queryRaw<(LockedBatch & { facilityId: string; productId: string })[]>`
          SELECT "id","quantity","expiryDate","facilityId","productId" FROM "InventoryBatch"
          WHERE "productId" = ${input.productId} AND "facilityId" = ${input.facilityId} AND "quantity" > 0 AND "expiryDate" > now()
          ORDER BY "expiryDate" ASC, "receivedAt" ASC FOR UPDATE`;
    if (input.batchId && !candidates[0]) throw notFound("Batch not found for this product and facility");
    if (input.batchId && candidates[0].expiryDate <= new Date()) throw conflict("This batch has expired and cannot be issued");
    const available = candidates.reduce((s, b) => s + b.quantity, 0);
    if (available < input.quantity) throw conflict(`Insufficient stock: requested ${input.quantity}, only ${available} available`, { requested: input.quantity, available });
    let remaining = input.quantity;
    const allocations: { batchId: string; quantity: number }[] = [];
    for (const b of candidates) {
      if (remaining <= 0) break;
      const take = Math.min(b.quantity, remaining);
      if (take <= 0) continue;
      await tx.inventoryBatch.update({ where: { id: b.id }, data: { quantity: { decrement: take } } });
      await tx.inventoryTransaction.create({
        data: { type: "ISSUE", productId: input.productId, facilityId: input.facilityId, batchId: b.id, delta: -take, reason: input.reason ?? null, referenceType: "manual", userId: user.id },
      });
      allocations.push({ batchId: b.id, quantity: take });
      remaining -= take;
    }
    await audit(tx, { userId: user.id, action: "inventory.stock_deducted", entityType: "Product", entityId: input.productId, facilityId: input.facilityId, details: { quantity: input.quantity, allocations } });
    return { allocations };
  });
}

export async function adjustBatch(db: Db, user: AuthUser, input: { batchId: string; newQuantity: number; reason: string }) {
  assertCan(user, "inventory:adjust");
  return db.$transaction(async (tx) => {
    const locked = await lockBatch(tx, input.batchId);
    const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: input.batchId } });
    assertFacility(user, batch.facilityId);
    if (input.newQuantity === locked.quantity) throw badRequest("New quantity equals the current quantity");
    const delta = input.newQuantity - locked.quantity;
    const txn = await tx.inventoryTransaction.create({
      data: { type: "ADJUSTMENT", productId: batch.productId, facilityId: batch.facilityId, batchId: batch.id, delta, reason: input.reason, referenceType: "adjustment", userId: user.id },
    });
    await tx.stockAdjustment.create({ data: { batchId: batch.id, previousQty: locked.quantity, newQty: input.newQuantity, reason: input.reason, userId: user.id, transactionId: txn.id } });
    const updated = await tx.inventoryBatch.update({ where: { id: batch.id }, data: { quantity: input.newQuantity } });
    await audit(tx, { userId: user.id, action: "inventory.stock_adjusted", entityType: "InventoryBatch", entityId: batch.id, facilityId: batch.facilityId, details: { previous: locked.quantity, next: input.newQuantity, reason: input.reason } });
    return updated;
  });
}

export async function recordWastage(db: Db, user: AuthUser, input: { batchId: string; quantity: number; reason: string }) {
  assertCan(user, "inventory:wastage");
  return db.$transaction(async (tx) => {
    const locked = await lockBatch(tx, input.batchId);
    const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: input.batchId } });
    assertFacility(user, batch.facilityId);
    if (input.quantity > locked.quantity) throw conflict(`Cannot write off ${input.quantity}: only ${locked.quantity} in this batch`);
    await tx.inventoryBatch.update({ where: { id: batch.id }, data: { quantity: { decrement: input.quantity } } });
    const txn = await tx.inventoryTransaction.create({
      data: { type: "WASTAGE", productId: batch.productId, facilityId: batch.facilityId, batchId: batch.id, delta: -input.quantity, reason: input.reason, referenceType: "wastage", userId: user.id },
    });
    await audit(tx, { userId: user.id, action: "inventory.wastage_recorded", entityType: "InventoryBatch", entityId: batch.id, facilityId: batch.facilityId, details: { quantity: input.quantity, reason: input.reason, transactionId: txn.id } });
    return { transactionId: txn.id, value: Number(batch.unitCost) * input.quantity };
  });
}

/** Move part of one batch to another facility while keeping the batch number and expiry (traceability). */
export async function transferStock(db: Db, user: AuthUser, input: { batchId: string; toFacilityId: string; quantity: number; reason?: string }) {
  assertCan(user, "inventory:transfer");
  return db.$transaction(async (tx) => {
    const locked = await lockBatch(tx, input.batchId);
    const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: input.batchId }, include: { product: true } });
    assertFacility(user, batch.facilityId);
    if (batch.facilityId === input.toFacilityId) throw badRequest("Source and destination facility are the same");
    const dest = await tx.facility.findUnique({ where: { id: input.toFacilityId } });
    if (!dest || !dest.active) throw notFound("Destination facility not found");
    if (input.quantity > locked.quantity) throw conflict(`Cannot transfer ${input.quantity}: only ${locked.quantity} available in this batch`);
    if (locked.expiryDate < addDays(new Date(), MIN_SHELF_LIFE_DAYS_FOR_TRANSFER)) {
      throw conflict(`Batch expires in under ${MIN_SHELF_LIFE_DAYS_FOR_TRANSFER} days and cannot be transferred. Consider a wastage or disposal record instead.`);
    }
    if (/cold|refrigerat|frozen/i.test(batch.product.storage) && !dest.coldChain) {
      throw conflict(`${batch.product.name} needs ${batch.product.storage} storage, but ${dest.name} has no cold-chain capability`);
    }
    await tx.inventoryBatch.update({ where: { id: batch.id }, data: { quantity: { decrement: input.quantity } } });
    const out = await tx.inventoryTransaction.create({
      data: { type: "TRANSFER_OUT", productId: batch.productId, facilityId: batch.facilityId, batchId: batch.id, delta: -input.quantity, reason: input.reason ?? `Transfer to ${dest.name}`, referenceType: "transfer", userId: user.id },
    });
    const { batch: destBatch, txn: inn } = await receiveIntoBatch(tx, {
      productId: batch.productId, facilityId: dest.id, batchNumber: batch.batchNumber, expiryDate: batch.expiryDate,
      manufactureDate: batch.manufactureDate, quantity: input.quantity, unitCost: batch.unitCost.toString(), supplierId: batch.supplierId,
      reason: input.reason ?? `Transfer from facility`, userId: user.id, referenceType: "transfer", type: "TRANSFER_IN",
    });
    const transfer = await tx.stockTransfer.create({
      data: { productId: batch.productId, batchId: batch.id, fromFacilityId: batch.facilityId, toFacilityId: dest.id, quantity: input.quantity, reason: input.reason ?? null, userId: user.id, outTxnId: out.id, inTxnId: inn.id, newBatchId: destBatch.id },
    });
    await audit(tx, { userId: user.id, action: "inventory.transfer", entityType: "StockTransfer", entityId: transfer.id, facilityId: batch.facilityId, details: { to: dest.id, batchNumber: batch.batchNumber, quantity: input.quantity } });
    return transfer;
  });
}
