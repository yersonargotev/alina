import { db } from "@alina/db";
import {
  order,
  orderItem,
  orderItemRecipe,
  product,
  production,
  productStockMapping,
  recipe,
  stockItem,
  stockLot,
  stockMovement,
  stockReservation,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { businessDate } from "./balance";
import {
  Exact,
  quantityString,
  signedCostString,
  signedQuantityString,
} from "./decimal";
import { aggregateDemand, compatibilityIdentity } from "./demand";
import type { RecipeRevisionDemand } from "./demand";
import { lotEligibility } from "./eligibility";
import { beginOrderOperation, recordOrderOperation } from "./order-operation";
import { loadRevisionDemand, offeringPolicy } from "./recipes";
import { lockStockItem, priceRemoval } from "./stock-item";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

export async function lockOrder(tx: InventoryTransaction, id: string) {
  const [found] = await tx
    .select()
    .from(order)
    .where(eq(order.id, id))
    .for("update");
  if (!found) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Orden no encontrada" });
  }
  return found;
}

export async function lockProducts(tx: InventoryTransaction, ids: string[]) {
  return await tx
    .select()
    .from(product)
    .where(inArray(product.id, [...new Set(ids)].toSorted()))
    .orderBy(asc(product.id))
    .for("update");
}

export interface ReservableOrderLine {
  id: string;
  modifierIds?: string[];
  productId: string;
  quantity: number;
}

async function recipeDemandForLines(
  tx: InventoryTransaction,
  lines: ReservableOrderLine[]
) {
  const productIds = [...new Set(lines.map((line) => line.productId))];
  const offerings =
    productIds.length > 0
      ? await tx.select().from(product).where(inArray(product.id, productIds))
      : [];
  const mappings =
    productIds.length > 0
      ? await tx
          .select()
          .from(productStockMapping)
          .where(inArray(productStockMapping.productId, productIds))
      : [];
  const mapped = new Set(mappings.map((row) => row.productId));
  const recipeLines: {
    compatibilityIdentity: string;
    demand: { itemId: string; quantity: string }[];
    line: ReservableOrderLine;
    revisionId: string;
  }[] = [];
  const revisions = new Map<string, RecipeRevisionDemand>();
  for (const line of lines) {
    const offering = offerings.find((row) => row.id === line.productId);
    const policy = offeringPolicy(
      offering?.inventoryPolicy,
      mapped.has(line.productId)
    );
    if (policy !== "recipe") {
      continue;
    }
    const [pointer] = await tx
      .select()
      .from(recipe)
      .where(eq(recipe.productId, line.productId));
    if (!pointer) {
      invalid("Falta una receta publicada");
    }
    const loaded = await loadRevisionDemand(tx, pointer.currentRevisionId);
    if (!loaded || loaded.demand.productId !== line.productId) {
      invalid("Falta una receta publicada");
    }
    revisions.set(line.productId, loaded.demand);
    const modifierIds = line.modifierIds ?? [];
    recipeLines.push({
      line,
      revisionId: loaded.demand.revisionId,
      compatibilityIdentity: compatibilityIdentity(line.productId, modifierIds),
      demand: aggregateDemand(
        [
          {
            productId: line.productId,
            quantity: line.quantity,
            modifierIds,
          },
        ],
        revisions
      ),
    });
  }
  return { mappings, recipeLines };
}

export async function reserveOrderItems(
  tx: InventoryTransaction,
  lines: ReservableOrderLine[],
  actorId: string
) {
  const { mappings, recipeLines } = await recipeDemandForLines(tx, lines);
  const itemIds = [
    ...new Set([
      ...mappings.map((row) => row.itemId),
      ...recipeLines.flatMap((row) => row.demand.map((entry) => entry.itemId)),
    ]),
  ].toSorted();
  const items = new Map<string, typeof stockItem.$inferSelect>();
  for (const itemId of itemIds) {
    const item = await lockStockItem(tx, itemId);
    if (item.archived) {
      conflict("Artículo archivado");
    }
    items.set(itemId, item);
  }
  for (const itemId of itemIds) {
    const item = items.get(itemId);
    if (!item) {
      continue;
    }
    for (const line of lines) {
      const mapping = mappings.find(
        (row) => row.productId === line.productId && row.itemId === itemId
      );
      if (!mapping) {
        continue;
      }
      await allocate(
        tx,
        item,
        line.id,
        quantityString(new Exact(mapping.quantityPerUnit).mul(line.quantity)),
        actorId,
        true
      );
    }
  }
  for (const recipeLine of recipeLines) {
    for (const row of recipeLine.demand) {
      const item = items.get(row.itemId);
      if (!item) {
        invalid("La receta incluye un artículo inexistente");
      }
      await allocate(tx, item, recipeLine.line.id, row.quantity, actorId, true);
    }
    await tx.insert(orderItemRecipe).values({
      orderItemId: recipeLine.line.id,
      recipeRevisionId: recipeLine.revisionId,
      compatibilityIdentity: recipeLine.compatibilityIdentity,
    });
  }
}

export async function allocateReservation(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  orderItemId: string,
  quantity: string,
  actorId: string,
  strict: boolean,
  preferredLotId?: string,
  replacesReservationId?: string,
  resolutionReason?: string,
  plannedUseDate?: string | null
) {
  await allocate(
    tx,
    item,
    orderItemId,
    quantity,
    actorId,
    strict,
    preferredLotId,
    replacesReservationId,
    resolutionReason,
    plannedUseDate
  );
}

function reservationAsOf(plannedUseDate: string | null | undefined) {
  return plannedUseDate ?? businessDate();
}

async function allocate(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  orderItemId: string,
  quantity: string,
  actorId: string,
  strict: boolean,
  preferredLotId?: string,
  replacesReservationId?: string,
  resolutionReason?: string,
  plannedUseDate?: string | null
) {
  const asOf = reservationAsOf(plannedUseDate);
  const reservations = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.itemId, item.id),
        eq(stockReservation.status, "active")
      )
    );
  const lots = item.lotTracked
    ? await tx
        .select()
        .from(stockLot)
        .where(eq(stockLot.itemId, item.id))
        .orderBy(asc(stockLot.expiryDate), asc(stockLot.id))
    : [];
  const candidates = item.lotTracked
    ? lots
        .filter(
          (lot) =>
            lotEligibility(item, lot, asOf) === "eligible" &&
            (!preferredLotId || lot.id === preferredLotId)
        )
        .map((lot) => ({ id: lot.id, quantity: lot.remainingQuantity }))
    : [{ id: null, quantity: item.physicalQuantity }];
  let remaining = new Exact(quantity);
  for (const candidate of candidates) {
    let available = new Exact(candidate.quantity);
    for (const reservation of reservations) {
      if (reservation.lotId === candidate.id) {
        available = available.sub(reservation.quantity);
      }
    }
    const taken = Exact.min(available, remaining);
    if (taken.lte(0)) {
      continue;
    }
    await tx.insert(stockReservation).values({
      orderItemId,
      itemId: item.id,
      lotId: candidate.id,
      quantity: quantityString(taken),
      status: "active",
      plannedUseDate: plannedUseDate ?? null,
      replacesReservationId,
      resolutionReason,
      actorId,
    });
    remaining = remaining.sub(taken);
    if (remaining.isZero()) {
      break;
    }
  }
  if (remaining.gt(0)) {
    if (strict) {
      conflict(
        "Stock elegible insuficiente para reservar la cantidad completa"
      );
    }
    await tx.insert(stockReservation).values({
      orderItemId,
      itemId: item.id,
      lotId: null,
      quantity: quantityString(remaining),
      status: "shortage",
      plannedUseDate: plannedUseDate ?? null,
      replacesReservationId,
      resolutionReason,
      actorId,
    });
  }
}

export async function releaseOrderItems(
  tx: InventoryTransaction,
  ids: string[],
  actorId: string,
  reason: string
) {
  if (!ids.length) {
    return;
  }
  const reservations = await tx
    .select()
    .from(stockReservation)
    .where(inArray(stockReservation.orderItemId, ids));
  for (const id of [
    ...new Set(reservations.map((row) => row.itemId)),
  ].toSorted()) {
    await lockStockItem(tx, id);
  }
  await tx
    .update(stockReservation)
    .set({
      status: "released",
      resolvedAt: new Date(),
      resolvedBy: actorId,
      resolutionReason: reason,
    })
    .where(
      and(
        inArray(stockReservation.orderItemId, ids),
        inArray(stockReservation.status, ["active", "shortage"])
      )
    );
}

export async function releaseReservedQuantity(
  tx: InventoryTransaction,
  orderItemId: string,
  itemId: string,
  lotId: string | null,
  quantity: string,
  actorId: string,
  reason: string
) {
  let remaining = new Exact(quantity);
  if (remaining.lte(0)) {
    return;
  }
  const rows = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.orderItemId, orderItemId),
        eq(stockReservation.itemId, itemId),
        inArray(stockReservation.status, ["active", "shortage"])
      )
    )
    .orderBy(asc(stockReservation.createdAt), asc(stockReservation.id));
  const matching = [
    ...rows.filter((row) => (row.lotId ?? null) === lotId),
    ...rows.filter(
      (row) => (row.lotId ?? null) !== lotId && row.lotId === null
    ),
  ];
  for (const row of matching) {
    if (remaining.lte(0)) {
      break;
    }
    const rowQty = new Exact(row.quantity);
    const take = rowQty.lt(remaining) ? rowQty : remaining;
    await tx
      .update(stockReservation)
      .set({
        status: "released",
        resolvedAt: new Date(),
        resolvedBy: actorId,
        resolutionReason: reason,
      })
      .where(eq(stockReservation.id, row.id));
    const leftover = rowQty.sub(take);
    if (leftover.gt(0)) {
      await tx.insert(stockReservation).values({
        orderItemId,
        itemId,
        lotId: row.lotId,
        quantity: quantityString(leftover),
        status: "active",
        plannedUseDate: row.plannedUseDate,
        replacesReservationId: row.id,
        resolutionReason: reason,
        actorId,
      });
    }
    remaining = remaining.sub(take);
  }
  if (remaining.gt(0)) {
    conflict("No hay cantidad preparada reservada para disponer");
  }
}

export async function consumeOrderItems(
  tx: InventoryTransaction,
  ids: string[],
  actorId: string
) {
  if (!ids.length) {
    return;
  }
  const lines = await tx
    .select()
    .from(orderItem)
    .where(and(inArray(orderItem.id, ids), isNull(orderItem.removedAt)));
  if (lines.length !== new Set(ids).size) {
    conflict("Ítem retirado");
  }
  if (lines.some((line) => line.preparationStatus !== "ready")) {
    conflict("Ítem no listo para entregar");
  }
  const reservations = await tx
    .select()
    .from(stockReservation)
    .where(inArray(stockReservation.orderItemId, ids));
  for (const itemId of [
    ...new Set(reservations.map((row) => row.itemId)),
  ].toSorted()) {
    let item = await lockStockItem(tx, itemId);
    for (const orderItemId of ids) {
      const current = await tx
        .select()
        .from(stockReservation)
        .where(
          and(
            eq(stockReservation.itemId, itemId),
            eq(stockReservation.orderItemId, orderItemId),
            inArray(stockReservation.status, ["active", "shortage"])
          )
        );
      if (!current.length) {
        continue;
      }
      await repairCommitments(tx, itemId, actorId);
      const [shortage] = await tx
        .select()
        .from(stockReservation)
        .where(
          and(
            eq(stockReservation.itemId, itemId),
            eq(stockReservation.orderItemId, orderItemId),
            eq(stockReservation.status, "shortage")
          )
        );
      if (shortage) {
        conflict("Stock elegible insuficiente para entregar");
      }
      const assigned = await tx
        .select()
        .from(stockReservation)
        .where(
          and(
            eq(stockReservation.itemId, itemId),
            eq(stockReservation.orderItemId, orderItemId),
            eq(stockReservation.status, "active")
          )
        );
      for (const reservation of assigned) {
        item = await consumeAllocation(tx, item, reservation, actorId);
      }
    }
  }
}

export async function consumeEligibleReservations(
  tx: InventoryTransaction,
  targets: { itemId: string; orderItemId: string }[],
  actorId: string
) {
  if (!targets.length) {
    return;
  }
  const allowed = new Set(
    targets.map((row) => `${row.orderItemId}:${row.itemId}`)
  );
  const orderItemIds = [...new Set(targets.map((row) => row.orderItemId))];
  for (const itemId of [
    ...new Set(targets.map((row) => row.itemId)),
  ].toSorted()) {
    let item = await lockStockItem(tx, itemId);
    await repairCommitments(tx, itemId, actorId);
    const current = await tx
      .select()
      .from(stockReservation)
      .where(
        and(
          eq(stockReservation.itemId, itemId),
          inArray(stockReservation.orderItemId, orderItemIds),
          inArray(stockReservation.status, ["active", "shortage"])
        )
      );
    const eligible = current.filter((row) =>
      allowed.has(`${row.orderItemId}:${row.itemId}`)
    );
    if (eligible.some((row) => row.status === "shortage")) {
      conflict("Stock elegible insuficiente para entregar");
    }
    const asOf = businessDate();
    const active = eligible.filter((row) => row.status === "active");
    for (const reservation of active) {
      if (!item.lotTracked) {
        item = await consumeAllocation(tx, item, reservation, actorId);
        continue;
      }
      if (!reservation.lotId) {
        conflict("Stock elegible insuficiente para entregar");
      }
      const [lot] = await tx
        .select()
        .from(stockLot)
        .where(eq(stockLot.id, reservation.lotId));
      if (!lot || lotEligibility(item, lot, asOf) !== "eligible") {
        conflict("Stock elegible insuficiente para entregar");
      }
      item = await consumeAllocation(tx, item, reservation, actorId);
    }
  }
}

async function consumeAllocation(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  reservation: typeof stockReservation.$inferSelect,
  actorId: string
) {
  const itemId = item.id;
  const { orderItemId } = reservation;
  const priced = priceRemoval(item, reservation.quantity);
  await tx.insert(stockMovement).values({
    itemId,
    orderItemId,
    reservationId: reservation.id,
    lotId: reservation.lotId,
    quantity: signedQuantityString(new Exact(reservation.quantity).neg()),
    value:
      priced.value === null
        ? null
        : signedCostString(new Exact(priced.value).neg()),
    unitCost: priced.unitCost,
    reason: "sale",
    actorId,
  });
  if (reservation.lotId) {
    const [lot] = await tx
      .select({ remainingQuantity: stockLot.remainingQuantity })
      .from(stockLot)
      .where(eq(stockLot.id, reservation.lotId));
    if (!lot) {
      conflict("Stock elegible insuficiente para entregar");
    }
    await tx
      .update(stockLot)
      .set({
        remainingQuantity: quantityString(
          new Exact(lot.remainingQuantity).sub(reservation.quantity)
        ),
      })
      .where(eq(stockLot.id, reservation.lotId));
  }
  await tx
    .update(stockItem)
    .set({
      physicalQuantity: priced.physicalQuantity,
      stockValue: priced.stockValue,
      averageCost: priced.averageCost,
    })
    .where(eq(stockItem.id, itemId));
  await tx
    .update(stockReservation)
    .set({
      status: "consumed",
      resolvedAt: new Date(),
      resolvedBy: actorId,
      resolutionReason: "Customer handover",
    })
    .where(eq(stockReservation.id, reservation.id));
  return { ...item, ...priced };
}

export async function protectRemoval(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  lotId: string | null,
  quantity: string,
  reason: "waste" | "own_consumption"
) {
  const active = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.itemId, item.id),
        eq(stockReservation.status, "active")
      )
    );
  const affected = active.filter((row) => row.lotId === lotId);
  let reserved = new Exact(0);
  for (const row of affected) {
    reserved = reserved.add(row.quantity);
  }
  let physical = item.physicalQuantity;
  if (lotId) {
    const [lot] = await tx
      .select()
      .from(stockLot)
      .where(eq(stockLot.id, lotId));
    if (lot) {
      physical = lot.remainingQuantity;
    }
  }
  if (
    reason === "own_consumption" &&
    new Exact(physical).sub(reserved).lt(quantity)
  ) {
    conflict("La cantidad está reservada para otra operación");
  }
}

export async function repairCommitments(
  tx: InventoryTransaction,
  itemId: string,
  actorId: string
) {
  const item = await lockStockItem(tx, itemId);
  const active = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.itemId, itemId),
        inArray(stockReservation.status, ["active", "shortage"])
      )
    )
    .orderBy(asc(stockReservation.createdAt), asc(stockReservation.id));
  const lots = await tx
    .select()
    .from(stockLot)
    .where(eq(stockLot.itemId, itemId));
  const lotById = new Map(lots.map((lot) => [lot.id, lot]));
  const capacity = new Map<string | null, InstanceType<typeof Exact>>();
  if (!item.lotTracked) {
    capacity.set(null, new Exact(item.physicalQuantity));
  }
  for (const lot of lots) {
    capacity.set(lot.id, new Exact(lot.remainingQuantity));
  }
  const assignedOrderItemIds = [
    ...new Set(active.map((row) => row.orderItemId)),
  ];
  const assignedOutputs = new Set(
    assignedOrderItemIds.length
      ? (
          await tx
            .select({
              itemId: production.outputItemId,
              orderItemId: production.assignedOrderItemId,
            })
            .from(production)
            .where(
              and(
                eq(production.outputItemId, itemId),
                eq(production.status, "completed"),
                inArray(production.assignedOrderItemId, assignedOrderItemIds)
              )
            )
        ).flatMap((row) =>
          row.orderItemId ? [`${row.orderItemId}:${row.itemId}`] : []
        )
      : []
  );
  const displaced: (typeof stockReservation.$inferSelect)[] = [];
  for (const row of active) {
    const asOf = reservationAsOf(row.plannedUseDate);
    const lot = row.lotId ? lotById.get(row.lotId) : null;
    const preparedOutput = assignedOutputs.has(
      `${row.orderItemId}:${row.itemId}`
    );
    const eligible =
      preparedOutput ||
      !item.lotTracked ||
      (lot !== undefined &&
        lot !== null &&
        lotEligibility(item, lot, asOf) === "eligible");
    const available = capacity.get(row.lotId) ?? new Exact(0);
    if (row.status === "active" && eligible && available.gte(row.quantity)) {
      capacity.set(row.lotId, available.sub(row.quantity));
    } else {
      displaced.push(row);
    }
  }
  if (!displaced.length) {
    return;
  }
  await tx
    .update(stockReservation)
    .set({
      status: "released",
      resolvedAt: new Date(),
      resolvedBy: actorId,
      resolutionReason: "Eligibility or physical balance changed",
    })
    .where(
      inArray(
        stockReservation.id,
        displaced.map((row) => row.id)
      )
    );
  for (const row of displaced) {
    await allocate(
      tx,
      item,
      row.orderItemId,
      row.quantity,
      actorId,
      false,
      undefined,
      row.id,
      "Reassignment after eligibility or physical balance changed",
      row.plannedUseDate
    );
  }
}

export async function orderCommitments(orderId: string) {
  return await db
    .select({
      id: stockReservation.id,
      orderItemId: stockReservation.orderItemId,
      itemId: stockReservation.itemId,
      lotId: stockReservation.lotId,
      quantity: stockReservation.quantity,
      status: stockReservation.status,
      createdAt: stockReservation.createdAt,
      resolvedAt: stockReservation.resolvedAt,
      resolvedBy: stockReservation.resolvedBy,
      resolutionReason: stockReservation.resolutionReason,
      replacesReservationId: stockReservation.replacesReservationId,
      plannedUseDate: stockReservation.plannedUseDate,
      lotLabel: stockLot.label,
      expiryDate: stockLot.expiryDate,
    })
    .from(stockReservation)
    .innerJoin(orderItem, eq(orderItem.id, stockReservation.orderItemId))
    .leftJoin(stockLot, eq(stockLot.id, stockReservation.lotId))
    .where(eq(orderItem.orderId, orderId));
}

export async function substituteReservation(
  input: {
    operationId: string;
    reservationId: string;
    lotId: string;
    reason: string;
  },
  actorId: string
) {
  return await db.transaction(async (tx) => {
    const previous = await beginOrderOperation(tx, input.operationId, input);
    if (previous) {
      return { operationId: input.operationId };
    }
    const [reference] = await tx
      .select({ reservation: stockReservation, orderId: orderItem.orderId })
      .from(stockReservation)
      .innerJoin(orderItem, eq(orderItem.id, stockReservation.orderItemId))
      .where(eq(stockReservation.id, input.reservationId));
    if (!reference) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Reserva no encontrada",
      });
    }
    await lockOrder(tx, reference.orderId);
    const item = await lockStockItem(tx, reference.reservation.itemId);
    const [current] = await tx
      .select()
      .from(stockReservation)
      .where(eq(stockReservation.id, input.reservationId));
    if (
      !current ||
      (current.status !== "active" && current.status !== "shortage")
    ) {
      conflict("Reserva no activa");
    }
    await tx
      .update(stockReservation)
      .set({
        status: "released",
        resolvedAt: new Date(),
        resolvedBy: actorId,
        resolutionReason: input.reason,
      })
      .where(eq(stockReservation.id, current.id));
    await allocate(
      tx,
      item,
      current.orderItemId,
      current.quantity,
      actorId,
      true,
      input.lotId,
      current.id,
      input.reason,
      current.plannedUseDate
    );
    await recordOrderOperation(tx, input.operationId, input, {
      reservationId: current.id,
      lotId: input.lotId,
      reason: input.reason,
      actorId,
    });
    return { operationId: input.operationId };
  });
}
