import { db } from "@alina/db";
import {
  stockItem,
  stockLot,
  stockMovement,
  stockReceipt,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import { costString, Exact, quantityString } from "./decimal";
import { invalid, type ReceiptInput } from "./validation";

export type InventoryTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

// Consumers lock shared items before inspecting or changing balances; multi-item consumers
// must call this in ascending item ID order and retain the locks through their posting.
export async function lockStockItem(tx: InventoryTransaction, id: string) {
  const [item] = await tx
    .select()
    .from(stockItem)
    .where(eq(stockItem.id, id))
    .for("update");
  if (!item) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Artículo no encontrado",
    });
  }
  return item;
}

function convertedReceipt(
  item: typeof stockItem.$inferSelect,
  input: ReceiptInput
) {
  if (item.archived) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "El artículo está archivado",
    });
  }
  const unit = item.purchaseUnits.find(
    (entry) => entry.name === input.purchaseUnit
  );
  if (!unit) {
    invalid("Unidad no configurada");
  }
  const canonicalQuantity = quantityString(
    new Exact(input.quantity).mul(unit.factor)
  );
  if (
    new Exact(canonicalQuantity).lte(0) ||
    !new Exact(canonicalQuantity).mod(item.increment).isZero()
  ) {
    invalid("Cantidad incompatible con el incremento");
  }
  validateLots(item, input, canonicalQuantity);
  const value =
    input.totalCost === null ? null : costString(new Exact(input.totalCost));
  const unitCost =
    value === null
      ? null
      : costString(new Exact(value).div(canonicalQuantity).toDecimalPlaces(10));
  return { canonicalQuantity, value, unitCost, factor: unit.factor };
}

function validateLots(
  item: typeof stockItem.$inferSelect,
  input: ReceiptInput,
  canonicalQuantity: string
) {
  const hasLots = input.lots.length > 0;
  if (item.lotTracked !== hasLots) {
    invalid("Se requiere el desglose de lotes configurado");
  }
  let total = new Exact("0");
  for (const lot of input.lots) {
    if (
      new Exact(lot.quantity).lte(0) ||
      !new Exact(lot.quantity).mod(item.increment).isZero()
    ) {
      invalid("Cantidad de lote incompatible con el incremento");
    }
    if (lot.expiryDate && lot.expiryDate < lot.receivedDate) {
      invalid("El vencimiento no puede preceder a la recepción");
    }
    total = total.add(lot.quantity);
  }
  if (item.lotTracked && !total.eq(canonicalQuantity)) {
    invalid("Los lotes no coinciden con la cantidad recibida");
  }
}

async function recordMovements(
  tx: InventoryTransaction,
  receipt: typeof stockReceipt.$inferSelect,
  lots: (typeof stockLot.$inferSelect)[]
) {
  const allocations = lots.length
    ? lots.map((lot) => ({ lotId: lot.id, quantity: lot.quantity }))
    : [{ lotId: null, quantity: receipt.canonicalQuantity }];
  let remainder =
    receipt.totalCost === null ? null : new Exact(receipt.totalCost);
  let remainingQuantity = new Exact(receipt.canonicalQuantity);
  for (const allocation of allocations) {
    let value: string | null = null;
    if (remainder !== null && receipt.totalCost !== null) {
      // All earlier shares round down; the last entered lot receives the exact residual.
      const share = remainingQuantity.eq(allocation.quantity)
        ? remainder
        : new Exact(receipt.totalCost)
            .mul(allocation.quantity)
            .div(receipt.canonicalQuantity)
            .toDecimalPlaces(10, Exact.ROUND_DOWN);
      value = costString(share);
      remainder = remainder.sub(value);
    }
    await tx.insert(stockMovement).values({
      itemId: receipt.itemId,
      receiptId: receipt.id,
      ...allocation,
      value,
      unitCost: receipt.unitCost,
      effectiveAt: receipt.effectiveAt,
      actorId: receipt.actorId,
    });
    remainingQuantity = remainingQuantity.sub(allocation.quantity);
  }
}

async function addReceivedBalance(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  receipt: typeof stockReceipt.$inferSelect
) {
  const physicalQuantity = quantityString(
    new Exact(item.physicalQuantity).add(receipt.canonicalQuantity)
  );
  // A depleted pool has no unknown value to carry into the new stock.
  const previousValue = new Exact(item.physicalQuantity).isZero()
    ? "0"
    : item.stockValue;
  const stockValue =
    receipt.totalCost === null || previousValue === null
      ? null
      : costString(new Exact(previousValue).add(receipt.totalCost));
  const averageCost =
    stockValue === null
      ? null
      : costString(
          new Exact(stockValue).div(physicalQuantity).toDecimalPlaces(10)
        );
  await tx
    .update(stockItem)
    .set({ physicalQuantity, stockValue, averageCost })
    .where(eq(stockItem.id, item.id));
}

// One receipt operation owns its identity, snapshots, lot movements, and shared pool update.
export async function receiveStock(input: ReceiptInput, actorId: string) {
  await db.transaction(async (tx) => {
    // This also serializes conflicting retries that target different items.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [existing] = await tx
      .select()
      .from(stockReceipt)
      .where(eq(stockReceipt.id, input.operationId));
    if (existing) {
      if (existing.payload !== JSON.stringify(input)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "La operación ya existe con otros datos",
        });
      }
      return;
    }
    const item = await lockStockItem(tx, input.itemId);
    const converted = convertedReceipt(item, input);
    const [receipt] = await tx
      .insert(stockReceipt)
      .values({
        id: input.operationId,
        itemId: item.id,
        payload: JSON.stringify(input),
        enteredQuantity: input.quantity,
        purchaseUnit: input.purchaseUnit,
        factor: converted.factor,
        canonicalQuantity: converted.canonicalQuantity,
        totalCost: converted.value,
        unitCost: converted.unitCost,
        effectiveAt: new Date(),
        source: input.source,
        actorId,
      })
      .returning();
    if (!receipt) {
      throw new Error("Receipt insert returned no row");
    }
    const lots = input.lots.length
      ? await tx
          .insert(stockLot)
          .values(
            input.lots.map((lot) => ({
              ...lot,
              itemId: item.id,
              receiptId: receipt.id,
            }))
          )
          .returning()
      : [];
    await recordMovements(tx, receipt, lots);
    await addReceivedBalance(tx, item, receipt);
  });
  return { receiptId: input.operationId, itemId: input.itemId };
}
