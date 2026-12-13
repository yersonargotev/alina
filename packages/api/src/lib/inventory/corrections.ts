import { db } from "@alina/db";
import {
  stockCorrection,
  stockItem,
  stockLot,
  stockMovement,
  stockReservation,
} from "@alina/db/schema";
import type { StockCorrectionSnapshot } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { businessDate, stockBalance } from "./balance";
import {
  costInput,
  costString,
  Exact,
  quantityInput,
  quantityString,
  signedCostString,
  signedQuantityString,
} from "./decimal";
import { repairCommitments } from "./reservations";
import { lockStockItem, priceRemoval } from "./stock-item";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";

const common = z.object({
  itemId: z.string().min(1),
  version: z.string().min(1).max(100),
  reason: z.string().trim().min(1).max(500),
  source: z.string().trim().min(1).max(500),
});
const countInput = common.extend({
  kind: z.literal("count"),
  lotId: z.string().min(1).nullable(),
  countedQuantity: quantityInput,
});
const datesInput = common.extend({
  kind: z.literal("lot_dates"),
  lotId: z.string().min(1),
  receivedDate: z.iso.date(),
  expiryDate: z.iso.date().nullable(),
});
const valuationInput = common.extend({
  kind: z.literal("valuation"),
  stockValue: costInput,
});
export const correctionPreviewInput = z.discriminatedUnion("kind", [
  countInput,
  datesInput,
  valuationInput,
]);
export const stockCorrectionInput = z.discriminatedUnion("kind", [
  countInput.extend({ operationId: z.uuid() }),
  datesInput.extend({ operationId: z.uuid() }),
  valuationInput.extend({ operationId: z.uuid() }),
]);
type CorrectionInput = z.infer<typeof correctionPreviewInput>;

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

async function correctionTarget(
  tx: InventoryTransaction,
  input: CorrectionInput
) {
  const item = await lockStockItem(tx, input.itemId);
  if (item.archived) {
    conflict("El artículo está archivado");
  }
  if (input.version !== `${item.revision}:${businessDate()}`) {
    conflict(
      "El inventario cambió desde el inicio del conteo. Recarga y vuelve a contar antes de confirmar."
    );
  }
  return item;
}

async function snapshot(
  tx: InventoryTransaction,
  itemId: string
): Promise<StockCorrectionSnapshot> {
  const item = await lockStockItem(tx, itemId);
  const balance = await stockBalance(tx, item);
  const commitments = await tx
    .select({
      orderItemId: stockReservation.orderItemId,
      lotId: stockReservation.lotId,
      quantity: sql<string>`sum(${stockReservation.quantity})::text`,
      status: stockReservation.status,
    })
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.itemId, itemId),
        inArray(stockReservation.status, ["active", "shortage"])
      )
    )
    .groupBy(
      stockReservation.orderItemId,
      stockReservation.lotId,
      stockReservation.status
    )
    .orderBy(
      asc(stockReservation.orderItemId),
      asc(stockReservation.lotId),
      asc(stockReservation.status)
    );
  return {
    physicalQuantity: balance.physicalQuantity,
    availableQuantity: balance.availableQuantity,
    reservedQuantity: balance.reservedQuantity,
    expiredQuantity: balance.expiredQuantity,
    unknownEligibilityQuantity: balance.unknownEligibilityQuantity,
    stockValue: item.stockValue,
    averageCost: item.averageCost,
    lots: balance.lots.map(
      ({
        id,
        label,
        remainingQuantity,
        receivedDate,
        expiryDate,
        eligibility,
      }) => ({
        id,
        label,
        remainingQuantity,
        receivedDate,
        expiryDate,
        eligibility,
      })
    ),
    commitments: commitments.flatMap((row) =>
      row.status === "active" || row.status === "shortage"
        ? [{ ...row, status: row.status }]
        : []
    ),
  };
}

async function applyCount(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  input: z.infer<typeof countInput>
) {
  const counted = new Exact(input.countedQuantity);
  if (!counted.mod(item.increment).isZero()) {
    invalid("Cantidad incompatible con el incremento");
  }
  if (item.lotTracked !== (input.lotId !== null)) {
    invalid("Selecciona el lote configurado para el artículo");
  }
  const [lot] = input.lotId
    ? await tx.select().from(stockLot).where(eq(stockLot.id, input.lotId))
    : [];
  if (input.lotId && (!lot || lot.itemId !== item.id)) {
    invalid("Lote incompatible con el artículo");
  }
  const difference = counted.sub(
    lot?.remainingQuantity ?? item.physicalQuantity
  );
  if (difference.isZero()) {
    invalid("El conteo coincide con la existencia actual");
  }
  let valued: {
    physicalQuantity: string;
    stockValue: string | null;
    averageCost: string | null;
  };
  if (difference.isNegative()) {
    valued = priceRemoval(item, quantityString(difference.neg()));
  } else {
    const physicalQuantity = quantityString(
      new Exact(item.physicalQuantity).add(difference)
    );
    // Counted additions carry the known current average, but cannot establish a baseline cost.
    const stockValue =
      item.stockValue === null ||
      item.averageCost === null ||
      new Exact(item.physicalQuantity).isZero()
        ? null
        : costString(
            new Exact(item.stockValue)
              .add(difference.mul(item.averageCost))
              .toDecimalPlaces(10)
          );
    valued = {
      physicalQuantity,
      stockValue,
      averageCost:
        stockValue === null
          ? null
          : costString(
              new Exact(stockValue).div(physicalQuantity).toDecimalPlaces(10)
            ),
    };
  }
  if (lot) {
    await tx
      .update(stockLot)
      .set({ remainingQuantity: quantityString(counted) })
      .where(eq(stockLot.id, lot.id));
  }
  await tx
    .update(stockItem)
    .set({
      physicalQuantity: valued.physicalQuantity,
      stockValue: valued.stockValue,
      averageCost: valued.averageCost,
    })
    .where(eq(stockItem.id, item.id));
}

async function applyDates(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  input: z.infer<typeof datesInput>
) {
  const [lot] = await tx
    .select()
    .from(stockLot)
    .where(eq(stockLot.id, input.lotId));
  if (!(item.lotTracked && lot) || lot.itemId !== item.id) {
    invalid("Lote incompatible con el artículo");
  }
  if (input.expiryDate && input.expiryDate < input.receivedDate) {
    invalid("El vencimiento no puede preceder a la recepción");
  }
  if (
    lot.receivedDate === input.receivedDate &&
    lot.expiryDate === input.expiryDate
  ) {
    invalid("Las fechas coinciden con las actuales");
  }
  await tx
    .update(stockLot)
    .set({ receivedDate: input.receivedDate, expiryDate: input.expiryDate })
    .where(eq(stockLot.id, lot.id));
}

async function applyValuation(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  input: z.infer<typeof valuationInput>
) {
  const stockValue = costString(new Exact(input.stockValue));
  const quantity = new Exact(item.physicalQuantity);
  if (quantity.isZero() && !new Exact(stockValue).isZero()) {
    invalid("Las existencias agotadas tienen valor cero");
  }
  if (item.stockValue !== null && new Exact(item.stockValue).eq(stockValue)) {
    invalid("El valor coincide con el actual");
  }
  const averageCost = quantity.isZero()
    ? costString(new Exact(0))
    : costString(new Exact(stockValue).div(quantity).toDecimalPlaces(10));
  await tx
    .update(stockItem)
    .set({ stockValue, averageCost })
    .where(eq(stockItem.id, item.id));
}

async function applyCorrection(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  input: CorrectionInput,
  actorId: string
) {
  if (input.kind === "count") {
    await applyCount(tx, item, input);
  } else if (input.kind === "lot_dates") {
    await applyDates(tx, item, input);
  } else {
    await applyValuation(tx, item, input);
  }
  await repairCommitments(tx, item.id, actorId);
}

// Run the posting and commitment repair under the same item lock, then discard all
// simulated writes. The confirmation repeats them only if the original cutoff is current.
export async function previewCorrection(
  input: CorrectionInput,
  actorId: string
) {
  return await db.transaction(async (tx) => {
    const item = await correctionTarget(tx, input);
    const before = await snapshot(tx, item.id);
    await tx.execute(sql`SAVEPOINT correction_preview`);
    await applyCorrection(tx, item, input, actorId);
    const after = await snapshot(tx, item.id);
    await tx.execute(sql`ROLLBACK TO SAVEPOINT correction_preview`);
    return { version: input.version, before, after };
  });
}

export async function correctStock(
  input: z.infer<typeof stockCorrectionInput>,
  actorId: string
) {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [existing] = await tx
      .select()
      .from(stockCorrection)
      .where(eq(stockCorrection.id, input.operationId));
    if (existing) {
      if (existing.payload !== JSON.stringify(input)) {
        conflict("La operación ya existe con otros datos");
      }
      return;
    }
    const item = await correctionTarget(tx, input);
    const before = await snapshot(tx, item.id);
    await applyCorrection(tx, item, input, actorId);
    const after = await snapshot(tx, item.id);
    await tx.insert(stockCorrection).values({
      id: input.operationId,
      itemId: item.id,
      lotId: input.kind === "valuation" ? null : input.lotId,
      kind: input.kind,
      payload: JSON.stringify(input),
      reason: input.reason,
      source: input.source,
      before,
      after,
      actorId,
    });
    await tx.insert(stockMovement).values({
      itemId: item.id,
      correctionId: input.operationId,
      lotId: input.kind === "valuation" ? null : input.lotId,
      quantity: signedQuantityString(
        new Exact(after.physicalQuantity).sub(before.physicalQuantity)
      ),
      value:
        after.stockValue === null || before.stockValue === null
          ? null
          : signedCostString(
              new Exact(after.stockValue).sub(before.stockValue)
            ),
      unitCost: item.averageCost,
      reason: `stock_${input.kind}_correction`,
      actorId,
    });
  });
  return { correctionId: input.operationId, itemId: input.itemId };
}
