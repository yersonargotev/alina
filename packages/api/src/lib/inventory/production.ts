import { db } from "@alina/db";
import {
  encargo,
  order,
  orderItem,
  product,
  production,
  productionInput,
  productionOutput,
  recipe,
  stockItem,
  stockLot,
  stockMovement,
  stockReservation,
} from "@alina/db/schema";
import type { RecipeUnitFactor } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { businessDate } from "./balance";
import {
  costString,
  Exact,
  quantityString,
  signedCostString,
  signedQuantityString,
} from "./decimal";
import {
  aggregateDemand,
  compatibilityIdentity,
  resolveLineComponents,
} from "./demand";
import type { RecipeRole } from "./demand";
import { lotEligibility } from "./eligibility";
import { allocateProductionValue } from "./production-value";
import { loadRevisionDemand, offeringPolicy } from "./recipes";
import { repairCommitments } from "./reservations";
import { lockStockItem, priceRemoval } from "./stock-item";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type {
  CompletedProductionInput,
  ProductionCompleteInput,
  ProductionStartInput,
} from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

export interface ProductionInputView {
  itemId: string;
  itemName: string;
  lotId: string | null;
  lotLabel: string | null;
  quantity: string;
  role: string;
  unitCost?: string | null;
  unitFactor: RecipeUnitFactor | null;
  value?: string | null;
}

export interface ProductionOutputView {
  compatibilityIdentity: string;
  expiryDate: string | null;
  itemId: string;
  lotId: string | null;
  lotLabel: string | null;
  quantity: string;
  receivedDate: string | null;
  sourceLotIds: string[];
  unitCost?: string | null;
  value?: string | null;
}

export interface ProductionProjection {
  actorId: string;
  assignedOrderItemId: string | null;
  compatibilityIdentity: string;
  completedAt: Date | null;
  completeOperationId: string | null;
  consumedValue?: string | null;
  id: string;
  inputs: ProductionInputView[];
  lossValue?: string | null;
  modifierIds: string[];
  outputItemId: string;
  outputItemName: string;
  outputQuantity: string | null;
  outputs: ProductionOutputView[];
  outputValue?: string | null;
  productId: string;
  productName: string;
  quantity: string;
  recipeRevisionId: string;
  recordedAt: Date;
  status: "in_progress" | "completed";
  theoreticalOutput: string;
  valuationStatus?: "complete" | "incomplete";
}

async function lockLot(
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

async function currentRevisionId(tx: InventoryTransaction, productId: string) {
  const [pointer] = await tx
    .select()
    .from(recipe)
    .where(eq(recipe.productId, productId));
  return pointer?.currentRevisionId ?? null;
}

async function resolveRecipe(
  tx: InventoryTransaction,
  input: ProductionStartInput
) {
  const [offering] = await tx
    .select()
    .from(product)
    .where(eq(product.id, input.productId))
    .for("update");
  if (!offering) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Producto no encontrado",
    });
  }
  if (offeringPolicy(offering.inventoryPolicy, false) !== "recipe") {
    invalid("El producto no usa una receta");
  }
  const revisionId =
    input.recipeRevisionId ?? (await currentRevisionId(tx, offering.id));
  if (!revisionId) {
    invalid("Falta una receta publicada");
  }
  const loaded = await loadRevisionDemand(tx, revisionId);
  if (!loaded || loaded.demand.productId !== offering.id) {
    invalid("La revisión de receta no pertenece a este producto");
  }
  return { offering, ...loaded };
}

function demandFor(
  revision: NonNullable<Awaited<ReturnType<typeof loadRevisionDemand>>>,
  quantity: number,
  modifierIds: string[]
) {
  const aggregated = aggregateDemand(
    [
      {
        productId: revision.demand.productId,
        quantity,
        modifierIds,
      },
    ],
    new Map([[revision.demand.productId, revision.demand]])
  );
  const roles = new Map<string, RecipeRole>(
    resolveLineComponents(revision.demand, modifierIds).map((row) => [
      row.itemId,
      row.role,
    ])
  );
  return aggregated.map((row) => ({
    itemId: row.itemId,
    quantity: row.quantity,
    role: roles.get(row.itemId) ?? "ingredient",
  }));
}

async function lockProductionItems(
  tx: InventoryTransaction,
  itemIds: string[]
) {
  const items = new Map<string, typeof stockItem.$inferSelect>();
  for (const id of [...new Set(itemIds)].toSorted()) {
    const item = await lockStockItem(tx, id);
    if (item.archived) {
      conflict("Artículo archivado");
    }
    items.set(id, item);
  }
  return items;
}

async function reservedByLot(tx: InventoryTransaction, itemId: string) {
  const rows = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.itemId, itemId),
        eq(stockReservation.status, "active")
      )
    );
  const reserved = new Map<string | null, InstanceType<typeof Exact>>();
  for (const row of rows) {
    const current = reserved.get(row.lotId) ?? new Exact(0);
    reserved.set(row.lotId, current.add(row.quantity));
  }
  return reserved;
}

interface InputTake {
  itemId: string;
  lotId: string | null;
  quantity: string;
  reservationId: string | null;
  role: RecipeRole;
}

function requireDemandItem(
  items: Map<string, typeof stockItem.$inferSelect>,
  row: { itemId: string; quantity: string; role: RecipeRole }
) {
  const item = items.get(row.itemId);
  if (!item) {
    invalid("La receta incluye un artículo inexistente");
  }
  const needed = new Exact(row.quantity);
  if (needed.lte(0) || !needed.mod(item.increment).isZero()) {
    invalid("Cantidad incompatible con el incremento");
  }
  return { item, needed };
}

function untrackedTake(
  item: typeof stockItem.$inferSelect,
  row: { quantity: string; role: RecipeRole },
  needed: InstanceType<typeof Exact>,
  reserved: Map<string | null, InstanceType<typeof Exact>>,
  chosen: string[] | undefined
): InputTake {
  if (chosen?.length) {
    invalid("El artículo no lleva lotes");
  }
  const available = new Exact(item.physicalQuantity).sub(
    reserved.get(null) ?? new Exact(0)
  );
  if (available.lt(needed)) {
    conflict("Stock elegible insuficiente para la producción");
  }
  return {
    itemId: item.id,
    lotId: null,
    quantity: row.quantity,
    reservationId: null,
    role: row.role,
  };
}

function candidateLots(
  item: typeof stockItem.$inferSelect,
  lots: (typeof stockLot.$inferSelect)[],
  chosen: string[] | undefined,
  asOf: string
) {
  if (!chosen?.length) {
    return lots.filter((lot) => lotEligibility(item, lot, asOf) === "eligible");
  }
  return chosen.map((lotId) => {
    const lot = lots.find((entry) => entry.id === lotId);
    if (!lot) {
      invalid("Lote incompatible con el artículo");
    }
    return lot;
  });
}

function takesFromLots(
  item: typeof stockItem.$inferSelect,
  row: { role: RecipeRole },
  needed: InstanceType<typeof Exact>,
  candidates: (typeof stockLot.$inferSelect)[],
  reserved: Map<string | null, InstanceType<typeof Exact>>,
  asOf: string
) {
  const takes: InputTake[] = [];
  let remaining = needed;
  for (const lot of candidates) {
    if (lotEligibility(item, lot, asOf) !== "eligible") {
      conflict("El lote no es elegible para la fecha de uso");
    }
    const available = new Exact(lot.remainingQuantity).sub(
      reserved.get(lot.id) ?? new Exact(0)
    );
    const taken = Exact.min(available, remaining);
    if (taken.lte(0)) {
      continue;
    }
    takes.push({
      itemId: item.id,
      lotId: lot.id,
      quantity: quantityString(taken),
      reservationId: null,
      role: row.role,
    });
    remaining = remaining.sub(taken);
    if (remaining.isZero()) {
      break;
    }
  }
  if (remaining.gt(0)) {
    conflict("Stock elegible insuficiente para la producción");
  }
  return takes;
}

async function planInputTakes(
  tx: InventoryTransaction,
  items: Map<string, typeof stockItem.$inferSelect>,
  demand: { itemId: string; quantity: string; role: RecipeRole }[],
  preferred: { itemId: string; lotId: string }[],
  asOf: string
) {
  const preferredByItem = new Map<string, string[]>();
  for (const row of preferred) {
    const group = preferredByItem.get(row.itemId) ?? [];
    group.push(row.lotId);
    preferredByItem.set(row.itemId, group);
  }
  const takes: InputTake[] = [];
  for (const row of demand) {
    const { item, needed } = requireDemandItem(items, row);
    const reserved = await reservedByLot(tx, item.id);
    const chosen = preferredByItem.get(item.id);
    if (!item.lotTracked) {
      takes.push(untrackedTake(item, row, needed, reserved, chosen));
      continue;
    }
    const lots = await tx
      .select()
      .from(stockLot)
      .where(eq(stockLot.itemId, item.id))
      .orderBy(asc(stockLot.expiryDate), asc(stockLot.id))
      .for("update");
    takes.push(
      ...takesFromLots(
        item,
        row,
        needed,
        candidateLots(item, lots, chosen, asOf),
        reserved,
        asOf
      )
    );
  }
  return takes;
}

async function planReservedTakes(
  tx: InventoryTransaction,
  items: Map<string, typeof stockItem.$inferSelect>,
  demand: { itemId: string; quantity: string; role: RecipeRole }[],
  orderItemId: string,
  actorId: string,
  asOf: string
) {
  for (const itemId of [
    ...new Set(demand.map((row) => row.itemId)),
  ].toSorted()) {
    await repairCommitments(tx, itemId, actorId);
  }
  const reservations = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.orderItemId, orderItemId),
        inArray(stockReservation.status, ["active", "shortage"])
      )
    )
    .orderBy(asc(stockReservation.createdAt), asc(stockReservation.id));
  if (reservations.some((row) => row.status === "shortage")) {
    conflict("Stock elegible insuficiente para iniciar la preparación");
  }
  const remaining = new Map(
    demand.map((row) => [row.itemId, new Exact(row.quantity)])
  );
  const roles = new Map(demand.map((row) => [row.itemId, row.role]));
  const takes: InputTake[] = [];
  for (const reservation of reservations) {
    const needed = remaining.get(reservation.itemId);
    if (!needed) {
      continue;
    }
    const item = items.get(reservation.itemId);
    if (!item) {
      invalid("La receta incluye un artículo inexistente");
    }
    if (reservation.lotId) {
      const lot = await lockLot(tx, reservation.lotId, item.id);
      const planned = reservation.plannedUseDate ?? asOf;
      const useDate = planned > asOf ? planned : asOf;
      if (lotEligibility(item, lot, useDate) !== "eligible") {
        conflict("La reserva de insumos no es elegible para la fecha de uso");
      }
    }
    takes.push({
      itemId: reservation.itemId,
      lotId: reservation.lotId,
      quantity: reservation.quantity,
      reservationId: reservation.id,
      role: roles.get(reservation.itemId) ?? "ingredient",
    });
    remaining.set(reservation.itemId, needed.sub(reservation.quantity));
  }
  for (const [, leftover] of remaining) {
    if (leftover.gt(0)) {
      conflict("La reserva de insumos no cubre la receta");
    }
  }
  return takes;
}

async function consumeTakes(
  tx: InventoryTransaction,
  items: Map<string, typeof stockItem.$inferSelect>,
  takes: InputTake[],
  productionId: string,
  actorId: string,
  unitFactors: Record<string, RecipeUnitFactor>
) {
  const posted: (typeof productionInput.$inferInsert)[] = [];
  let consumedValue: InstanceType<typeof Exact> | null = new Exact(0);
  let incomplete = false;
  for (const take of takes) {
    let item = items.get(take.itemId);
    if (!item) {
      throw new Error("Locked stock item missing during production");
    }
    const lot = take.lotId ? await lockLot(tx, take.lotId, item.id) : null;
    if (lot && new Exact(lot.remainingQuantity).lt(take.quantity)) {
      conflict("Stock elegible insuficiente para la producción");
    }
    const priced = priceRemoval(item, take.quantity);
    await tx.insert(stockMovement).values({
      itemId: item.id,
      productionId,
      reservationId: take.reservationId,
      lotId: take.lotId,
      quantity: signedQuantityString(new Exact(take.quantity).neg()),
      value:
        priced.value === null
          ? null
          : signedCostString(new Exact(priced.value).neg()),
      unitCost: priced.unitCost,
      reason: "production_input",
      actorId,
    });
    if (lot) {
      await tx
        .update(stockLot)
        .set({
          remainingQuantity: quantityString(
            new Exact(lot.remainingQuantity).sub(take.quantity)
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
    item = { ...item, ...priced };
    items.set(item.id, item);
    if (priced.value === null) {
      incomplete = true;
      consumedValue = null;
    } else if (consumedValue !== null) {
      consumedValue = consumedValue.add(priced.value);
    }
    posted.push({
      productionId,
      itemId: item.id,
      lotId: take.lotId,
      quantity: take.quantity,
      role: take.role,
      unitCost: priced.unitCost,
      value: priced.value,
      unitFactor: unitFactors[item.id] ?? null,
      reservationId: take.reservationId,
    });
    if (take.reservationId) {
      await tx
        .update(stockReservation)
        .set({
          status: "consumed",
          resolvedAt: new Date(),
          resolvedBy: actorId,
          resolutionReason: "Inicio de preparación",
        })
        .where(eq(stockReservation.id, take.reservationId));
    }
  }
  return {
    incomplete,
    consumedValue: consumedValue === null ? null : costString(consumedValue),
    posted,
  };
}

function addOutputBalance(
  item: typeof stockItem.$inferSelect,
  quantity: string,
  value: string | null
) {
  const physicalQuantity = quantityString(
    new Exact(item.physicalQuantity).add(quantity)
  );
  const previousValue = new Exact(item.physicalQuantity).isZero()
    ? "0"
    : item.stockValue;
  const stockValue =
    value === null || previousValue === null
      ? null
      : costString(new Exact(previousValue).add(value));
  const averageCost =
    stockValue === null
      ? null
      : costString(
          new Exact(stockValue).div(physicalQuantity).toDecimalPlaces(10)
        );
  return { physicalQuantity, stockValue, averageCost };
}

function validateOutputLots(
  item: typeof stockItem.$inferSelect,
  outputQuantity: string,
  lots: CompletedProductionInput["lots"]
) {
  const quantity = new Exact(outputQuantity);
  if (quantity.lt(0) || !quantity.mod(item.increment).isZero()) {
    invalid("Cantidad incompatible con el incremento");
  }
  if (quantity.isZero()) {
    if (lots.length > 0) {
      invalid("La producción sin producto no admite lotes de salida");
    }
    return;
  }
  if (item.lotTracked !== lots.length > 0) {
    invalid("Se requiere el desglose de lotes configurado");
  }
  let total = new Exact(0);
  for (const lot of lots) {
    if (
      new Exact(lot.quantity).lte(0) ||
      !new Exact(lot.quantity).mod(item.increment).isZero()
    ) {
      invalid("Cantidad de lote incompatible con el incremento");
    }
    if (item.expiryTracked && !lot.expiryDate) {
      invalid("El lote producido requiere fecha de vencimiento");
    }
    if (lot.expiryDate && lot.expiryDate < lot.receivedDate) {
      invalid("El vencimiento no puede preceder a la producción");
    }
    total = total.add(lot.quantity);
  }
  if (item.lotTracked && !total.eq(quantity)) {
    invalid("Los lotes no coinciden con la cantidad obtenida");
  }
}

async function receiveOutput(
  tx: InventoryTransaction,
  item: typeof stockItem.$inferSelect,
  productionId: string,
  identity: string,
  sourceLotIds: string[],
  outputQuantity: string,
  lots: CompletedProductionInput["lots"],
  consumedValue: string | null,
  actorId: string
) {
  validateOutputLots(item, outputQuantity, lots);
  const allocated = allocateProductionValue({
    consumedValue,
    lots,
    outputQuantity,
  });
  if (new Exact(outputQuantity).isZero()) {
    return allocated;
  }
  const createdLots =
    lots.length > 0
      ? await tx
          .insert(stockLot)
          .values(
            lots.map((lot) => ({
              ...lot,
              remainingQuantity: lot.quantity,
              itemId: item.id,
              receiptId: null,
              productionId,
            }))
          )
          .returning()
      : [];
  const movements = allocated.outputs.map((share, index) => ({
    lotId: createdLots[index]?.id ?? null,
    quantity: share.quantity,
    value: share.value,
    unitCost: share.unitCost,
  }));
  for (const movement of movements) {
    await tx.insert(stockMovement).values({
      itemId: item.id,
      productionId,
      lotId: movement.lotId,
      quantity: movement.quantity,
      value: movement.value,
      unitCost: movement.unitCost,
      reason: "production_output",
      actorId,
    });
  }
  const outputRows = movements.map((movement) => ({
    productionId,
    itemId: item.id,
    lotId: movement.lotId,
    quantity: movement.quantity,
    unitCost: movement.unitCost,
    value: movement.value,
    compatibilityIdentity: identity,
    sourceLotIds,
  }));
  if (outputRows.length) {
    await tx.insert(productionOutput).values(outputRows);
  }
  const totalValue = allocated.incomplete ? null : allocated.outputValue;
  const next = addOutputBalance(item, outputQuantity, totalValue);
  await tx.update(stockItem).set(next).where(eq(stockItem.id, item.id));
  return allocated;
}

function withCosts(
  projection: ProductionProjection,
  includeCosts: boolean
): ProductionProjection {
  if (includeCosts) {
    return projection;
  }
  return {
    ...projection,
    consumedValue: undefined,
    lossValue: undefined,
    outputValue: undefined,
    valuationStatus: undefined,
    inputs: projection.inputs.map((row) => ({
      ...row,
      unitCost: undefined,
      value: undefined,
    })),
    outputs: projection.outputs.map((row) => ({
      ...row,
      unitCost: undefined,
      value: undefined,
    })),
  };
}

async function projectProduction(
  tx: InventoryTransaction,
  id: string,
  includeCosts: boolean
): Promise<ProductionProjection> {
  const [row] = await tx.select().from(production).where(eq(production.id, id));
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Producción no encontrada",
    });
  }
  const [offering] = await tx
    .select({ name: product.name })
    .from(product)
    .where(eq(product.id, row.productId));
  const [outputItem] = await tx
    .select({ name: stockItem.name })
    .from(stockItem)
    .where(eq(stockItem.id, row.outputItemId));
  const inputs = await tx
    .select()
    .from(productionInput)
    .where(eq(productionInput.productionId, row.id));
  const outputs = await tx
    .select()
    .from(productionOutput)
    .where(eq(productionOutput.productionId, row.id));
  const itemIds = [
    ...new Set([
      ...inputs.map((entry) => entry.itemId),
      ...outputs.map((entry) => entry.itemId),
      row.outputItemId,
    ]),
  ];
  const namedItems =
    itemIds.length > 0
      ? await tx.select().from(stockItem).where(inArray(stockItem.id, itemIds))
      : [];
  const itemName = new Map(namedItems.map((entry) => [entry.id, entry.name]));
  const lotIds = [
    ...inputs.map((entry) => entry.lotId),
    ...outputs.map((entry) => entry.lotId),
  ].filter((lotId): lotId is string => Boolean(lotId));
  const lots =
    lotIds.length > 0
      ? await tx.select().from(stockLot).where(inArray(stockLot.id, lotIds))
      : [];
  const lotById = new Map(lots.map((lot) => [lot.id, lot]));
  const projection: ProductionProjection = {
    actorId: row.actorId,
    assignedOrderItemId: row.assignedOrderItemId,
    compatibilityIdentity: row.compatibilityIdentity,
    completeOperationId: row.completeOperationId,
    completedAt: row.completedAt,
    consumedValue: row.consumedValue,
    id: row.id,
    inputs: inputs.map((entry) => ({
      itemId: entry.itemId,
      itemName: itemName.get(entry.itemId) ?? entry.itemId,
      lotId: entry.lotId,
      lotLabel: entry.lotId ? (lotById.get(entry.lotId)?.label ?? null) : null,
      quantity: entry.quantity,
      role: entry.role,
      unitCost: entry.unitCost,
      unitFactor: entry.unitFactor,
      value: entry.value,
    })),
    lossValue: row.lossValue,
    modifierIds: row.modifierIds,
    outputItemId: row.outputItemId,
    outputItemName: outputItem?.name ?? row.outputItemId,
    outputQuantity: row.outputQuantity,
    outputValue: row.outputValue,
    outputs: outputs.map((entry) => {
      const lot = entry.lotId ? lotById.get(entry.lotId) : null;
      return {
        compatibilityIdentity: entry.compatibilityIdentity,
        expiryDate: lot?.expiryDate ?? null,
        itemId: entry.itemId,
        lotId: entry.lotId,
        lotLabel: lot?.label ?? null,
        quantity: entry.quantity,
        receivedDate: lot?.receivedDate ?? null,
        sourceLotIds: entry.sourceLotIds,
        unitCost: entry.unitCost,
        value: entry.value,
      };
    }),
    productId: row.productId,
    productName: offering?.name ?? row.productId,
    quantity: row.quantity,
    recipeRevisionId: row.recipeRevisionId,
    recordedAt: row.recordedAt,
    status: row.status,
    theoreticalOutput: row.theoreticalOutput,
    valuationStatus: row.valuationStatus,
  };
  return withCosts(projection, includeCosts);
}

async function startInside(
  tx: InventoryTransaction,
  input: ProductionStartInput,
  actorId: string
) {
  const resolved = await resolveRecipe(tx, input);
  const demand = demandFor(resolved, input.quantity, input.modifierIds);
  const itemIds = [
    ...demand.map((row) => row.itemId),
    resolved.demand.outputItemId,
  ];
  const items = await lockProductionItems(tx, itemIds);
  const takes = input.assignedOrderItemId
    ? await planReservedTakes(
        tx,
        items,
        demand,
        input.assignedOrderItemId,
        actorId,
        businessDate()
      )
    : await planInputTakes(
        tx,
        items,
        demand,
        input.inputLots ?? [],
        businessDate()
      );
  const identity = compatibilityIdentity(input.productId, input.modifierIds);
  const quantity = quantityString(new Exact(input.quantity));
  await tx.insert(production).values({
    id: input.operationId,
    recipeRevisionId: resolved.demand.revisionId,
    productId: input.productId,
    outputItemId: resolved.demand.outputItemId,
    compatibilityIdentity: identity,
    modifierIds: [...new Set(input.modifierIds)].toSorted((left, right) =>
      left.localeCompare(right)
    ),
    quantity,
    theoreticalOutput: quantity,
    status: "in_progress",
    startPayload: JSON.stringify(input),
    valuationStatus: "incomplete",
    actorId,
    assignedOrderItemId: input.assignedOrderItemId ?? null,
  });
  const consumed = await consumeTakes(
    tx,
    items,
    takes,
    input.operationId,
    actorId,
    resolved.revision.unitFactors
  );
  if (consumed.posted.length) {
    await tx.insert(productionInput).values(consumed.posted);
  }
  await tx
    .update(production)
    .set({
      consumedValue: consumed.consumedValue,
      valuationStatus: consumed.incomplete ? "incomplete" : "complete",
    })
    .where(eq(production.id, input.operationId));
  for (const itemId of itemIds) {
    await repairCommitments(tx, itemId, actorId);
  }
  return consumed;
}

async function completeInside(
  tx: InventoryTransaction,
  existing: typeof production.$inferSelect,
  input: ProductionCompleteInput,
  actorId: string
) {
  const inputRows = await tx
    .select()
    .from(productionInput)
    .where(eq(productionInput.productionId, existing.id));
  const itemIds = [
    ...new Set([...inputRows.map((row) => row.itemId), existing.outputItemId]),
  ];
  const items = await lockProductionItems(tx, itemIds);
  const outputItem = items.get(existing.outputItemId);
  if (!outputItem) {
    invalid("Selecciona un artículo producido activo");
  }
  const sourceLotIds = [
    ...new Set(
      inputRows
        .map((row) => row.lotId)
        .filter((lotId): lotId is string => Boolean(lotId))
    ),
  ].toSorted((left, right) => left.localeCompare(right));
  const allocated = await receiveOutput(
    tx,
    outputItem,
    existing.id,
    existing.compatibilityIdentity,
    sourceLotIds,
    input.outputQuantity,
    input.lots,
    existing.consumedValue,
    actorId
  );
  await assignOutputReservations(
    tx,
    existing,
    outputItem,
    input.outputQuantity,
    actorId
  );
  await tx
    .update(production)
    .set({
      status: "completed",
      completePayload: JSON.stringify(input),
      completeOperationId: input.operationId,
      outputQuantity: quantityString(new Exact(input.outputQuantity)),
      outputValue: allocated.outputValue,
      lossValue: allocated.lossValue,
      valuationStatus: allocated.incomplete ? "incomplete" : "complete",
      completedAt: new Date(),
      completedBy: actorId,
    })
    .where(eq(production.id, existing.id));
  for (const itemId of itemIds) {
    await repairCommitments(tx, itemId, actorId);
  }
}

async function assignedHandoverDate(
  tx: InventoryTransaction,
  orderItemId: string
) {
  const [row] = await tx
    .select({
      kind: order.kind,
      fulfillmentDate: encargo.fulfillmentDate,
    })
    .from(orderItem)
    .innerJoin(order, eq(order.id, orderItem.orderId))
    .leftJoin(encargo, eq(encargo.orderId, order.id))
    .where(eq(orderItem.id, orderItemId));
  if (row?.kind === "encargo" && row.fulfillmentDate) {
    return { plannedUseDate: row.fulfillmentDate, strict: false as const };
  }
  return { plannedUseDate: null, strict: true as const };
}

async function assignOutputReservations(
  tx: InventoryTransaction,
  existing: typeof production.$inferSelect,
  outputItem: typeof stockItem.$inferSelect,
  outputQuantity: string,
  actorId: string
) {
  const orderItemId = existing.assignedOrderItemId;
  if (!orderItemId || new Exact(outputQuantity).isZero()) {
    return;
  }
  const handover = await assignedHandoverDate(tx, orderItemId);
  const currentOutput = await lockStockItem(tx, outputItem.id);
  const outputRows = await tx
    .select()
    .from(productionOutput)
    .where(eq(productionOutput.productionId, existing.id));
  const rows = outputRows.length
    ? outputRows
    : [
        {
          quantity: quantityString(new Exact(outputQuantity)),
          lotId: null as string | null,
        },
      ];
  for (const row of rows) {
    await tx.insert(stockReservation).values({
      orderItemId,
      itemId: currentOutput.id,
      lotId: row.lotId,
      quantity: row.quantity,
      status: "active",
      plannedUseDate: handover.plannedUseDate,
      actorId,
    });
  }
}

export async function startProductionOn(
  tx: InventoryTransaction,
  input: ProductionStartInput,
  actorId: string
) {
  if (input.assignedOrderItemId) {
    const [assigned] = await tx
      .select()
      .from(production)
      .where(eq(production.assignedOrderItemId, input.assignedOrderItemId))
      .for("update");
    if (assigned) {
      return assigned.id;
    }
  }
  const [existing] = await tx
    .select()
    .from(production)
    .where(eq(production.id, input.operationId));
  if (existing) {
    if (existing.startPayload !== JSON.stringify(input)) {
      conflict("La operación ya existe con otros datos");
    }
    return existing.id;
  }
  await startInside(tx, input, actorId);
  return input.operationId;
}

export async function completeProductionOn(
  tx: InventoryTransaction,
  input: ProductionCompleteInput,
  actorId: string
) {
  const [existing] = await tx
    .select()
    .from(production)
    .where(eq(production.id, input.productionId))
    .for("update");
  if (!existing) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Producción no encontrada",
    });
  }
  if (existing.completeOperationId === input.operationId) {
    if (existing.completePayload !== JSON.stringify(input)) {
      conflict("La operación ya existe con otros datos");
    }
    return existing.id;
  }
  if (existing.status === "completed") {
    conflict("La producción ya está completada");
  }
  await completeInside(tx, existing, input, actorId);
  return existing.id;
}

export async function startProduction(
  input: ProductionStartInput,
  actorId: string,
  includeCosts: boolean
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const id = await startProductionOn(tx, input, actorId);
    return await projectProduction(tx, id, includeCosts);
  });
}

export async function completeProduction(
  input: ProductionCompleteInput,
  actorId: string,
  includeCosts: boolean
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const id = await completeProductionOn(tx, input, actorId);
    return await projectProduction(tx, id, includeCosts);
  });
}

export async function recordCompletedProduction(
  input: CompletedProductionInput,
  actorId: string,
  includeCosts: boolean
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [existing] = await tx
      .select()
      .from(production)
      .where(eq(production.id, input.operationId))
      .for("update");
    if (existing) {
      if (
        existing.startPayload !== JSON.stringify(input) ||
        existing.completePayload !== JSON.stringify(input)
      ) {
        conflict("La operación ya existe con otros datos");
      }
      return await projectProduction(tx, existing.id, includeCosts);
    }
    const startInput: ProductionStartInput = {
      operationId: input.operationId,
      productId: input.productId,
      recipeRevisionId: input.recipeRevisionId,
      quantity: input.quantity,
      modifierIds: input.modifierIds,
      inputLots: input.inputLots,
      assignedOrderItemId: input.assignedOrderItemId,
    };
    await startInside(tx, startInput, actorId);
    await tx
      .update(production)
      .set({ startPayload: JSON.stringify(input) })
      .where(eq(production.id, input.operationId));
    const [created] = await tx
      .select()
      .from(production)
      .where(eq(production.id, input.operationId))
      .for("update");
    if (!created) {
      throw new Error("Production insert returned no row");
    }
    await completeInside(
      tx,
      created,
      {
        operationId: input.operationId,
        productionId: input.operationId,
        outputQuantity: input.outputQuantity,
        lots: input.lots,
      },
      actorId
    );
    await tx
      .update(production)
      .set({
        startPayload: JSON.stringify(input),
        completePayload: JSON.stringify(input),
      })
      .where(eq(production.id, input.operationId));
    return await projectProduction(tx, input.operationId, includeCosts);
  });
}

export async function productionDetail(id: string, includeCosts: boolean) {
  return await db.transaction(
    async (tx) => await projectProduction(tx, id, includeCosts),
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}

export async function listProductions(includeCosts: boolean) {
  return await db.transaction(
    async (tx) => {
      const rows = await tx
        .select({ id: production.id })
        .from(production)
        .orderBy(desc(production.recordedAt), desc(production.id));
      const projections: ProductionProjection[] = [];
      for (const row of rows) {
        projections.push(await projectProduction(tx, row.id, includeCosts));
      }
      return projections;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}
