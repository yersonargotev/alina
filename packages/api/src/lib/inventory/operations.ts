import { db } from "@alina/db";
import {
  stockItem,
  stockLot,
  stockMovement,
  stockReceipt,
  stockRemoval,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import {
  costString,
  Exact,
  quantityString,
  signedCostString,
  signedQuantityString,
} from "./decimal";
import { protectRemoval, repairCommitments } from "./reservations";
import {
  invalid,
  type ReceiptInput,
  type RemovalCorrectionInput,
  type RemovalInput,
} from "./validation";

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

async function lockStockLot(
  tx: InventoryTransaction,
  lotId: string,
  itemId: string
) {
  const [lot] = await tx
    .select()
    .from(stockLot)
    .where(eq(stockLot.id, lotId))
    .for("update");
  if (!lot || lot.itemId !== itemId) {
    invalid("Lote incompatible con el artículo");
  }
  return lot;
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
              remainingQuantity: lot.quantity,
              itemId: item.id,
              receiptId: receipt.id,
            }))
          )
          .returning()
      : [];
    await recordMovements(tx, receipt, lots);
    await addReceivedBalance(tx, item, receipt);
    await repairCommitments(tx, item.id, actorId);
  });
  return { receiptId: input.operationId, itemId: input.itemId };
}

// One non-sale removal owns its identity, snapshots its current material value,
// and posts a single signed movement. The flow is generic across ingredients,
// packaging, resale goods, and prepared stock: it never reruns a recipe.
export async function recordRemoval(input: RemovalInput, actorId: string) {
  await db.transaction(async (tx) => {
    // This also serializes conflicting retries that target different items.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [existing] = await tx
      .select()
      .from(stockRemoval)
      .where(eq(stockRemoval.id, input.operationId));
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
    if (item.archived) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "El artículo está archivado",
      });
    }
    const { lot, canonicalQuantity } = await resolveRemovalTarget(
      tx,
      item,
      input
    );
    await protectRemoval(
      tx,
      item,
      lot?.id ?? null,
      canonicalQuantity,
      input.reason
    );
    const priced = priceRemoval(item, canonicalQuantity);
    const [removal] = await tx
      .insert(stockRemoval)
      .values({
        id: input.operationId,
        itemId: item.id,
        lotId: lot?.id ?? null,
        payload: JSON.stringify(input),
        quantity: canonicalQuantity,
        reason: input.reason,
        unitCost: priced.unitCost,
        value: priced.value,
        effectiveAt: new Date(),
        actorId,
      })
      .returning();
    if (!removal) {
      throw new Error("Removal insert returned no row");
    }
    await tx.insert(stockMovement).values({
      itemId: item.id,
      receiptId: null,
      removalId: removal.id,
      lotId: lot?.id ?? null,
      quantity: signedQuantityString(new Exact(canonicalQuantity).neg()),
      value:
        priced.value === null
          ? null
          : signedCostString(new Exact(priced.value).neg()),
      unitCost: priced.unitCost,
      effectiveAt: removal.effectiveAt,
      reason: input.reason,
      actorId,
    });
    if (lot) {
      await tx
        .update(stockLot)
        .set({
          remainingQuantity: quantityString(
            new Exact(lot.remainingQuantity).sub(canonicalQuantity)
          ),
        })
        .where(eq(stockLot.id, lot.id));
    }
    await tx
      .update(stockItem)
      .set({
        physicalQuantity: priced.physicalQuantity,
        stockValue: priced.stockValue,
        averageCost: priced.averageCost,
      })
      .where(eq(stockItem.id, item.id));
    await repairCommitments(tx, item.id, actorId);
  });
  return { removalId: input.operationId, itemId: input.itemId };
}

async function resolveRemovalTarget(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  input: RemovalInput
) {
  const quantity = new Exact(input.quantity);
  if (quantity.lte(0) || !quantity.mod(item.increment).isZero()) {
    invalid("Cantidad incompatible con el incremento");
  }
  const canonicalQuantity = quantityString(quantity);
  if (item.lotTracked) {
    if (input.lotId === null) {
      invalid("Se requiere el lote");
    }
    const lot = await lockStockLot(tx, input.lotId, item.id);
    if (new Exact(lot.remainingQuantity).lt(quantity)) {
      invalid("Cantidad insuficiente en el lote");
    }
    return { lot, canonicalQuantity };
  }
  if (input.lotId !== null) {
    invalid("El artículo no lleva lotes");
  }
  if (new Exact(item.physicalQuantity).lt(quantity)) {
    invalid("Cantidad insuficiente");
  }
  return { lot: null, canonicalQuantity };
}

export function priceRemoval(
  item: typeof stockItem.$inferSelect,
  canonicalQuantity: string
) {
  // The removal snapshots the current moving average once. Unknown pools stay
  // unknown; a fully drained pool resets to an exact zero value.
  const unitCost = item.averageCost;
  const value =
    unitCost === null
      ? null
      : costString(
          new Exact(canonicalQuantity)
            .mul(unitCost)
            .toDecimalPlaces(10, Exact.ROUND_DOWN)
        );
  const physicalQuantity = quantityString(
    new Exact(item.physicalQuantity).sub(canonicalQuantity)
  );
  if (new Exact(physicalQuantity).isZero()) {
    return {
      unitCost,
      value: item.stockValue,
      physicalQuantity,
      stockValue: "0.0000000000",
      averageCost: "0.0000000000",
    };
  }
  if (item.stockValue === null || value === null) {
    return {
      unitCost,
      value,
      physicalQuantity,
      stockValue: null,
      averageCost: null,
    };
  }
  const remainder = new Exact(item.stockValue).sub(value);
  // Exact arithmetic never overdraws value; any negative here is rounding dust.
  const stockValue = costString(
    remainder.isNegative() ? new Exact(0) : remainder
  );
  const averageCost = costString(
    new Exact(stockValue).div(physicalQuantity).toDecimalPlaces(10)
  );
  return { unitCost, value, physicalQuantity, stockValue, averageCost };
}

// An admin correction restores the removed quantity and value through a linked
// compensating operation. The original removal is never modified or deleted,
// and each removal accepts at most one correction.
export async function correctRemoval(
  input: RemovalCorrectionInput,
  actorId: string
) {
  let itemId = "";
  const correctionId = input.operationId;
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [existing] = await tx
      .select()
      .from(stockRemoval)
      .where(eq(stockRemoval.id, input.operationId));
    if (existing) {
      if (existing.payload !== JSON.stringify(input)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "La operación ya existe con otros datos",
        });
      }
      itemId = existing.itemId;
      return;
    }
    const original = await resolveCorrectionTarget(tx, input);
    const item = await lockStockItem(tx, original.itemId);
    if (item.archived) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "El artículo está archivado",
      });
    }
    const lot = original.lotId
      ? await lockStockLot(tx, original.lotId, item.id)
      : null;
    const priced = priceCorrection(item, original);
    const [correction] = await tx
      .insert(stockRemoval)
      .values({
        id: correctionId,
        itemId: item.id,
        lotId: lot?.id ?? null,
        payload: JSON.stringify(input),
        quantity: original.quantity,
        reason: original.reason,
        unitCost: original.unitCost,
        value: original.value,
        effectiveAt: new Date(),
        correctsRemovalId: original.id,
        actorId,
      })
      .returning();
    if (!correction) {
      throw new Error("Removal correction insert returned no row");
    }
    await tx.insert(stockMovement).values({
      itemId: item.id,
      receiptId: null,
      removalId: correction.id,
      lotId: lot?.id ?? null,
      quantity: original.quantity,
      value: original.value,
      unitCost: original.unitCost,
      effectiveAt: correction.effectiveAt,
      reason: "removal_correction",
      actorId,
    });
    if (lot) {
      await tx
        .update(stockLot)
        .set({
          remainingQuantity: quantityString(
            new Exact(lot.remainingQuantity).add(original.quantity)
          ),
        })
        .where(eq(stockLot.id, lot.id));
    }
    await tx
      .update(stockItem)
      .set({
        physicalQuantity: priced.physicalQuantity,
        stockValue: priced.stockValue,
        averageCost: priced.averageCost,
      })
      .where(eq(stockItem.id, item.id));
    await repairCommitments(tx, item.id, actorId);
    itemId = item.id;
  });
  return {
    removalId: correctionId,
    itemId,
    correctsRemovalId: input.removalId,
  };
}

async function resolveCorrectionTarget(
  tx: InventoryTransaction,
  input: RemovalCorrectionInput
) {
  // Serialize concurrent corrections that target the same original removal.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.removalId}, 0))`
  );
  const [original] = await tx
    .select()
    .from(stockRemoval)
    .where(eq(stockRemoval.id, input.removalId));
  if (!original) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Retiro no encontrado",
    });
  }
  if (original.correctsRemovalId !== null) {
    invalid("La corrección no puede corregirse");
  }
  const [already] = await tx
    .select({ id: stockRemoval.id })
    .from(stockRemoval)
    .where(eq(stockRemoval.correctsRemovalId, original.id))
    .limit(1);
  if (already) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "El retiro ya fue corregido",
    });
  }
  return original;
}

function priceCorrection(
  item: typeof stockItem.$inferSelect,
  original: typeof stockRemoval.$inferSelect
) {
  const physicalQuantity = quantityString(
    new Exact(item.physicalQuantity).add(original.quantity)
  );
  // Restored unknown value taints the pool back to incomplete; restored known
  // value joins a known pool but never completes an unknown one.
  if (original.value === null || item.stockValue === null) {
    return {
      physicalQuantity,
      stockValue: null,
      averageCost: null,
    };
  }
  const stockValue = costString(new Exact(item.stockValue).add(original.value));
  const averageCost = costString(
    new Exact(stockValue).div(physicalQuantity).toDecimalPlaces(10)
  );
  return { physicalQuantity, stockValue, averageCost };
}
