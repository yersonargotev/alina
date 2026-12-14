import type { db } from "@alina/db";
import { stockItem } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";

import { costString, Exact, quantityString } from "./decimal";

// Every read-then-write runs inside one write transaction (BEGIN IMMEDIATE), which
// holds the database's single write lock until it commits, so rows read through it
// cannot change before the transaction's own writes (ADR 0006).
export type InventoryTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

// Read-only projections run on the database or inside an open transaction.
export type InventoryReader = Pick<InventoryTransaction, "select">;

// Reads an item inside the caller's write transaction before inspecting or changing
// its balance.
export async function lockStockItem(tx: InventoryTransaction, id: string) {
  const [item] = await tx.select().from(stockItem).where(eq(stockItem.id, id));
  if (!item) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Artículo no encontrado",
    });
  }
  return item;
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
