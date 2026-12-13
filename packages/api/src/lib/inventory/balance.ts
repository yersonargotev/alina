import { db } from "@alina/db";
import {
  stockCorrection,
  stockItem,
  stockLot,
  stockMovement,
  stockReceipt,
  stockRemoval,
  stockReservation,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { Exact, quantityString } from "./decimal";
import { lotEligibility } from "./eligibility";
import type { InventoryTransaction } from "./stock-item";

export function businessDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// Shared availability boundary. Future reservations subtract here, never from physical stock.
export async function stockBalance(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  asOf = businessDate(),
  includeCosts = true
) {
  const [balance] = await stockBalances(tx, [item], asOf, includeCosts);
  if (!balance) {
    throw new Error("Stock balance projection returned no item");
  }
  return balance;
}

export async function stockBalances(
  tx: InventoryTransaction,
  items: (typeof stockItem.$inferSelect)[],
  asOf = businessDate(),
  includeCosts = true
) {
  if (!items.length) {
    return [];
  }
  const ids = items.map((item) => item.id);
  const lots = await tx
    .select()
    .from(stockLot)
    .where(inArray(stockLot.itemId, ids))
    .orderBy(asc(stockLot.expiryDate), asc(stockLot.id));
  const reservations = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        inArray(stockReservation.itemId, ids),
        eq(stockReservation.status, "active")
      )
    );
  const lotsByItem = new Map<string, (typeof stockLot.$inferSelect)[]>();
  const reservationsByItem = new Map<
    string,
    (typeof stockReservation.$inferSelect)[]
  >();
  for (const lot of lots) {
    const group = lotsByItem.get(lot.itemId) ?? [];
    group.push(lot);
    lotsByItem.set(lot.itemId, group);
  }
  for (const reservation of reservations) {
    const group = reservationsByItem.get(reservation.itemId) ?? [];
    group.push(reservation);
    reservationsByItem.set(reservation.itemId, group);
  }
  return items.map((item) =>
    projectBalance(
      item,
      lotsByItem.get(item.id) ?? [],
      asOf,
      includeCosts,
      reservationsByItem.get(item.id) ?? []
    )
  );
}

function projectBalance(
  item: typeof stockItem.$inferSelect,
  lots: (typeof stockLot.$inferSelect)[],
  asOf: string,
  includeCosts: boolean,
  reservations: (typeof stockReservation.$inferSelect)[] = []
) {
  const alertDate = new Date(`${asOf}T12:00:00Z`);
  alertDate.setUTCDate(alertDate.getUTCDate() + item.expiryAlertDays);
  const alertEnd = alertDate.toISOString().slice(0, 10);
  let eligible = new Exact(item.lotTracked ? "0" : item.physicalQuantity);
  let expired = new Exact("0");
  let unknown = new Exact("0");
  const projectedLots = lots.map((lot) => {
    const eligibility = lotEligibility(item, lot, asOf);
    if (eligibility === "eligible") {
      eligible = eligible.add(lot.remainingQuantity);
    } else if (eligibility === "expired") {
      expired = expired.add(lot.remainingQuantity);
    } else {
      unknown = unknown.add(lot.remainingQuantity);
    }
    return {
      ...lot,
      eligibility,
      upcomingExpiry:
        eligibility === "eligible" &&
        lot.expiryDate !== null &&
        lot.expiryDate <= alertEnd &&
        new Exact(lot.remainingQuantity).gt(0),
    };
  });
  let reserved = new Exact(0);
  for (const row of reservations) {
    reserved = reserved.add(row.quantity);
    if (
      !row.lotId ||
      projectedLots.some(
        (lot) => lot.id === row.lotId && lot.eligibility === "eligible"
      )
    ) {
      eligible = eligible.sub(row.quantity);
    }
  }
  const {
    stockValue,
    averageCost,
    revision: _revision,
    ...configuration
  } = item;
  return {
    ...configuration,
    availableQuantity: quantityString(eligible),
    expiredQuantity: quantityString(expired),
    unknownEligibilityQuantity: quantityString(unknown),
    reservedQuantity: quantityString(reserved),
    lowStock: eligible.lte(item.lowStockThreshold),
    lots: projectedLots,
    valuation: includeCosts
      ? {
          status:
            stockValue === null
              ? ("incomplete" as const)
              : ("complete" as const),
          stockValue,
          averageCost,
        }
      : null,
  };
}
async function readDetail(
  tx: InventoryTransaction,
  id: string,
  includeCosts: boolean
) {
  const [item] = await tx.select().from(stockItem).where(eq(stockItem.id, id));
  if (!item) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Artículo no encontrado",
    });
  }
  const corrections = includeCosts
    ? await tx
        .select()
        .from(stockCorrection)
        .where(eq(stockCorrection.itemId, id))
        .orderBy(desc(stockCorrection.recordedAt))
    : [];
  const receipts = await tx
    .select()
    .from(stockReceipt)
    .where(eq(stockReceipt.itemId, id))
    .orderBy(desc(stockReceipt.recordedAt));
  const movements = await tx
    .select()
    .from(stockMovement)
    .where(eq(stockMovement.itemId, id))
    .orderBy(desc(stockMovement.recordedAt));
  const removals = await tx
    .select()
    .from(stockRemoval)
    .where(eq(stockRemoval.itemId, id))
    .orderBy(desc(stockRemoval.recordedAt));
  const correctedByRemovalId = new Map<string, string>();
  for (const removal of removals) {
    if (removal.correctsRemovalId !== null) {
      correctedByRemovalId.set(removal.correctsRemovalId, removal.id);
    }
  }
  return {
    ...(await stockBalance(tx, item, businessDate(), includeCosts)),
    correctionVersion: includeCosts
      ? `${item.revision}:${businessDate()}`
      : null,
    corrections: corrections.map(
      ({ payload: _payload, ...correction }) => correction
    ),
    receipts: receipts.map(
      ({
        payload: _payload,
        totalCost,
        unitCost,
        ...receipt
      }): typeof receipt & {
        totalCost?: string | null;
        unitCost?: string | null;
        valuationStatus?: "complete" | "incomplete";
      } => ({
        ...receipt,
        ...(includeCosts
          ? {
              totalCost,
              unitCost,
              valuationStatus:
                totalCost === null
                  ? ("incomplete" as const)
                  : ("complete" as const),
            }
          : {}),
      })
    ),
    movements: movements.map(
      ({
        value,
        unitCost,
        ...movement
      }): typeof movement & {
        value?: string | null;
        unitCost?: string | null;
        valuationStatus?: "complete" | "incomplete";
      } => ({
        ...movement,
        ...(includeCosts
          ? {
              value,
              unitCost,
              valuationStatus:
                value === null
                  ? ("incomplete" as const)
                  : ("complete" as const),
            }
          : {}),
      })
    ),
    removals: removals.map(
      ({
        payload: _payload,
        value,
        unitCost,
        ...removal
      }): typeof removal & {
        value?: string | null;
        unitCost?: string | null;
        valuationStatus?: "complete" | "incomplete";
        correctedByRemovalId?: string | null;
      } => ({
        ...removal,
        correctedByRemovalId: correctedByRemovalId.get(removal.id) ?? null,
        ...(includeCosts
          ? {
              value,
              unitCost,
              valuationStatus:
                value === null
                  ? ("incomplete" as const)
                  : ("complete" as const),
            }
          : {}),
      })
    ),
  };
}

// A repeatable-read snapshot keeps item, lot, and operation projections mutually consistent.
export async function stockDetail(id: string, includeCosts = true) {
  return await db.transaction(
    async (tx) => await readDetail(tx, id, includeCosts),
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}
export async function stockList(includeArchived = false, includeCosts = true) {
  return await db.transaction(
    async (tx) => {
      const items = await tx
        .select()
        .from(stockItem)
        .where(includeArchived ? undefined : eq(stockItem.archived, false))
        .orderBy(asc(stockItem.name), asc(stockItem.id));
      return await stockBalances(tx, items, businessDate(), includeCosts);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}
