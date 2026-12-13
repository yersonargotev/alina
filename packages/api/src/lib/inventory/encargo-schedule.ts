import { db } from "@alina/db";
import {
  encargo,
  encargoAgreementLine,
  orderItem,
  orderItemRecipe,
  product,
  productStockMapping,
} from "@alina/db/schema";
import type { stockItem } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { asc, eq, inArray } from "drizzle-orm";

import { Exact, quantityString } from "./decimal";
import { aggregateDemand, compatibilityIdentity } from "./demand";
import {
  assertNotInTransit,
  encargoSnapshot,
  handoverConflict,
  lockEncargo,
  projectEncargoTx,
} from "./encargos";
import {
  beginOrderOperation,
  previousOrderOperation,
  recordOrderOperation,
} from "./order-operation";
import {
  completeRecipePreparation,
  startRecipePreparation,
} from "./recipe-service";
import { loadRevisionDemand, offeringPolicy } from "./recipes";
import {
  allocateReservation,
  lockOrder,
  repairCommitments,
} from "./reservations";
import { lockStockItem } from "./stock-item";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type {
  EncargoCompletePreparationInput,
  EncargoRecordProductionInput,
  EncargoRevalidateInput,
  EncargoScheduleInput,
  EncargoStartPreparationInput,
} from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

async function replayOrLock(
  tx: InventoryTransaction,
  operationId: string,
  input: unknown,
  encargoId: string
) {
  const retry = await beginOrderOperation(tx, operationId, input);
  if (retry) {
    return { snapshot: encargoSnapshot.parse(retry), row: null };
  }
  const row = await lockEncargo(tx, encargoId);
  await lockOrder(tx, row.orderId);
  return { snapshot: null, row };
}

async function agreementLines(tx: InventoryTransaction, revisionId: string) {
  return await tx
    .select()
    .from(encargoAgreementLine)
    .where(eq(encargoAgreementLine.revisionId, revisionId));
}

export async function lockMappedItems(
  tx: InventoryTransaction,
  itemIds: string[]
) {
  const items = new Map<string, typeof stockItem.$inferSelect>();
  for (const itemId of [...new Set(itemIds)].toSorted()) {
    const item = await lockStockItem(tx, itemId);
    if (item.archived) {
      conflict("Artículo archivado");
    }
    items.set(itemId, item);
  }
  return items;
}

function modifierIdsOf(options: { modifierId: string | null }[]) {
  return options
    .map((option) => option.modifierId)
    .filter((id): id is string => Boolean(id));
}

async function recipeDemandForLine(
  tx: InventoryTransaction,
  line: typeof encargoAgreementLine.$inferSelect
) {
  if (!line.recipeRevisionId) {
    invalid("Falta la receta conservada del encargo");
  }
  const loaded = await loadRevisionDemand(tx, line.recipeRevisionId);
  if (!loaded || loaded.demand.productId !== line.productId) {
    invalid("La receta conservada no pertenece a este producto");
  }
  return {
    demand: aggregateDemand(
      [
        {
          productId: line.productId,
          quantity: line.quantity,
          modifierIds: modifierIdsOf(line.options),
        },
      ],
      new Map([[line.productId, loaded.demand]])
    ),
    identity:
      line.compatibilityIdentity ??
      compatibilityIdentity(line.productId, modifierIdsOf(line.options)),
    revisionId: loaded.demand.revisionId,
  };
}

export async function reserveAgreementLine(
  tx: InventoryTransaction,
  line: typeof encargoAgreementLine.$inferSelect,
  offering: typeof product.$inferSelect,
  mapping: typeof productStockMapping.$inferSelect | undefined,
  items: Map<string, typeof stockItem.$inferSelect>,
  actorId: string,
  plannedPreparationDate: string,
  fulfillmentDate: string,
  options: { bindRecipe?: boolean; strict?: boolean } = {}
) {
  const bindRecipe = options.bindRecipe ?? true;
  const strict = options.strict ?? false;
  const policy = offeringPolicy(offering.inventoryPolicy, Boolean(mapping));
  if (policy === "untracked" || policy === "legacy") {
    await tx
      .update(orderItem)
      .set({ preparationStatus: "ready" })
      .where(eq(orderItem.id, line.orderItemId));
    return { itemIds: [] as string[], needsProduction: false };
  }
  if (policy === "direct_stock") {
    if (!mapping) {
      invalid(`'${offering.name}' no tiene existencias vinculadas`);
    }
    const item = items.get(mapping.itemId);
    if (!item) {
      invalid("Artículo de existencias no encontrado");
    }
    await allocateReservation(
      tx,
      item,
      line.orderItemId,
      quantityString(new Exact(mapping.quantityPerUnit).mul(line.quantity)),
      actorId,
      strict,
      undefined,
      undefined,
      undefined,
      fulfillmentDate
    );
    return { itemIds: [item.id], needsProduction: false };
  }
  const recipe = await recipeDemandForLine(tx, line);
  for (const row of recipe.demand) {
    const item = items.get(row.itemId);
    if (!item) {
      invalid("La receta incluye un artículo inexistente");
    }
    await allocateReservation(
      tx,
      item,
      line.orderItemId,
      row.quantity,
      actorId,
      strict,
      undefined,
      undefined,
      undefined,
      plannedPreparationDate
    );
  }
  if (bindRecipe) {
    const [existing] = await tx
      .select({ orderItemId: orderItemRecipe.orderItemId })
      .from(orderItemRecipe)
      .where(eq(orderItemRecipe.orderItemId, line.orderItemId));
    if (!existing) {
      await tx.insert(orderItemRecipe).values({
        orderItemId: line.orderItemId,
        recipeRevisionId: recipe.revisionId,
        compatibilityIdentity: recipe.identity,
      });
    }
  }
  return {
    itemIds: recipe.demand.map((row) => row.itemId),
    needsProduction: true,
  };
}

async function scheduleLine(
  tx: InventoryTransaction,
  line: typeof encargoAgreementLine.$inferSelect,
  offering: typeof product.$inferSelect,
  mapping: typeof productStockMapping.$inferSelect | undefined,
  items: Map<string, typeof stockItem.$inferSelect>,
  actorId: string,
  plannedPreparationDate: string,
  fulfillmentDate: string
) {
  return await reserveAgreementLine(
    tx,
    line,
    offering,
    mapping,
    items,
    actorId,
    plannedPreparationDate,
    fulfillmentDate
  );
}

export async function collectItemIds(
  tx: InventoryTransaction,
  lines: (typeof encargoAgreementLine.$inferSelect)[],
  offerings: Map<string, typeof product.$inferSelect>,
  mappings: Map<string, typeof productStockMapping.$inferSelect>
) {
  const itemIds: string[] = [];
  for (const line of lines) {
    const offering = offerings.get(line.productId);
    if (!offering) {
      continue;
    }
    const mapping = mappings.get(line.productId);
    const policy = offeringPolicy(offering.inventoryPolicy, Boolean(mapping));
    if (policy === "direct_stock" && mapping) {
      itemIds.push(mapping.itemId);
      continue;
    }
    if (policy === "recipe") {
      const recipe = await recipeDemandForLine(tx, line);
      itemIds.push(...recipe.demand.map((row) => row.itemId));
    }
  }
  return itemIds;
}

export async function loadOfferings(
  tx: InventoryTransaction,
  productIds: string[]
) {
  if (!productIds.length) {
    return new Map<string, typeof product.$inferSelect>();
  }
  const rows = await tx
    .select()
    .from(product)
    .where(inArray(product.id, productIds))
    .orderBy(asc(product.id))
    .for("update");
  return new Map(rows.map((row) => [row.id, row]));
}

export async function loadMappings(
  tx: InventoryTransaction,
  productIds: string[]
) {
  if (!productIds.length) {
    return new Map<string, typeof productStockMapping.$inferSelect>();
  }
  const rows = await tx
    .select()
    .from(productStockMapping)
    .where(inArray(productStockMapping.productId, productIds));
  return new Map(rows.map((row) => [row.productId, row]));
}

async function finishSchedule(
  tx: InventoryTransaction,
  row: typeof encargo.$inferSelect,
  actorId: string,
  plannedPreparationDate: string,
  needsProduction: boolean,
  itemIds: string[]
) {
  for (const itemId of [...new Set(itemIds)].toSorted()) {
    await repairCommitments(tx, itemId, actorId);
  }
  const snapshot = await projectEncargoTx(tx, {
    ...row,
    preparationStatus: needsProduction ? "scheduled" : "ready",
    scheduledAt: new Date(),
    scheduledBy: actorId,
    plannedPreparationDate,
  });
  const nextStatus =
    snapshot.preparation.covered && !needsProduction ? "ready" : "scheduled";
  const [updated] = await tx
    .update(encargo)
    .set({
      preparationStatus: nextStatus,
      scheduledAt: new Date(),
      scheduledBy: actorId,
      plannedPreparationDate,
    })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!updated) {
    throw new Error("Encargo schedule update returned no row");
  }
  const readyIds = snapshot.agreement.lines
    .filter((line) => {
      const open = snapshot.reservations.filter(
        (entry) => entry.orderItemId === line.orderItemId
      );
      const recipe = Boolean(line.recipeRevisionId);
      if (recipe) {
        return false;
      }
      return !open.some((entry) => entry.status === "shortage");
    })
    .map((line) => line.orderItemId);
  if (readyIds.length) {
    await tx
      .update(orderItem)
      .set({ preparationStatus: "ready" })
      .where(inArray(orderItem.id, readyIds));
  }
  return await projectEncargoTx(tx, updated);
}

async function scheduleEncargoTx(
  tx: InventoryTransaction,
  input: EncargoScheduleInput,
  actorId: string
) {
  const replay = await replayOrLock(
    tx,
    input.operationId,
    input,
    input.encargoId
  );
  if (replay.snapshot) {
    return replay.snapshot;
  }
  const { row } = replay;
  if (!row) {
    throw new Error("Encargo lock returned no row");
  }
  if (row.cancelledAt) {
    conflict("El encargo está cancelado");
  }
  assertNotInTransit(row);
  if (row.preparationStatus !== "pending") {
    conflict("El encargo ya está programado");
  }
  const plannedPreparationDate =
    input.plannedPreparationDate ?? row.fulfillmentDate;
  if (plannedPreparationDate > row.fulfillmentDate) {
    invalid("La fecha de preparación no puede ser posterior a la entrega");
  }
  const lines = await agreementLines(tx, row.currentRevisionId);
  const productIds = lines.map((line) => line.productId);
  const offerings = await loadOfferings(tx, productIds);
  const mappings = await loadMappings(tx, productIds);
  const items = await lockMappedItems(
    tx,
    await collectItemIds(tx, lines, offerings, mappings)
  );
  const reservedItemIds: string[] = [];
  let needsProduction = false;
  for (const line of lines) {
    const offering = offerings.get(line.productId);
    if (!offering) {
      invalid("Producto no encontrado");
    }
    const result = await scheduleLine(
      tx,
      line,
      offering,
      mappings.get(line.productId),
      items,
      actorId,
      plannedPreparationDate,
      row.fulfillmentDate
    );
    reservedItemIds.push(...result.itemIds);
    needsProduction ||= result.needsProduction;
  }
  const snapshot = await finishSchedule(
    tx,
    row,
    actorId,
    plannedPreparationDate,
    needsProduction,
    reservedItemIds
  );
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function scheduleEncargo(
  input: EncargoScheduleInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await scheduleEncargoTx(tx, input, actorId)
  );
}

async function revalidateEncargoTx(
  tx: InventoryTransaction,
  input: EncargoRevalidateInput,
  actorId: string
) {
  const replay = await replayOrLock(
    tx,
    input.operationId,
    input,
    input.encargoId
  );
  if (replay.snapshot) {
    return replay.snapshot;
  }
  const { row } = replay;
  if (!row) {
    throw new Error("Encargo lock returned no row");
  }
  if (row.cancelledAt) {
    conflict("El encargo está cancelado");
  }
  handoverConflict(row);
  if (row.preparationStatus === "pending") {
    conflict("El encargo aún no está programado");
  }
  const lines = await agreementLines(tx, row.currentRevisionId);
  const productIds = lines.map((line) => line.productId);
  const offerings = await loadOfferings(tx, productIds);
  const mappings = await loadMappings(tx, productIds);
  const itemIds = await collectItemIds(tx, lines, offerings, mappings);
  const { productions } = await projectEncargoTx(tx, row);
  itemIds.push(
    ...productions
      .filter((entry) => entry.status === "completed")
      .map((entry) => entry.outputItemId)
  );
  for (const itemId of [...new Set(itemIds)].toSorted()) {
    await repairCommitments(tx, itemId, actorId);
  }
  const snapshot = await projectEncargoTx(tx, row);
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function revalidateEncargo(
  input: EncargoRevalidateInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await revalidateEncargoTx(tx, input, actorId)
  );
}

async function requireScheduledLine(
  tx: InventoryTransaction,
  row: typeof encargo.$inferSelect,
  orderItemId: string
) {
  if (row.cancelledAt) {
    conflict("El encargo está cancelado");
  }
  assertNotInTransit(row);
  if (row.preparationStatus === "pending") {
    conflict("El encargo aún no está programado");
  }
  const lines = await agreementLines(tx, row.currentRevisionId);
  const line = lines.find((entry) => entry.orderItemId === orderItemId);
  if (!line) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Ítem del encargo no encontrado",
    });
  }
  const [item] = await tx
    .select()
    .from(orderItem)
    .where(eq(orderItem.id, orderItemId));
  if (!item) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Ítem del encargo no encontrado",
    });
  }
  if (!line.recipeRevisionId) {
    invalid("Este ítem no requiere producción");
  }
  return { item, line, lines };
}

async function assertLineCovered(
  tx: InventoryTransaction,
  row: typeof encargo.$inferSelect,
  orderItemId: string,
  actorId: string
) {
  const snapshot = await projectEncargoTx(tx, row);
  const itemIds = [
    ...new Set(
      snapshot.reservations
        .filter((entry) => entry.orderItemId === orderItemId)
        .map((entry) => entry.itemId)
    ),
  ].toSorted();
  for (const itemId of itemIds) {
    await repairCommitments(tx, itemId, actorId);
  }
  const refreshed = await projectEncargoTx(tx, row);
  const open = refreshed.reservations.filter(
    (entry) =>
      entry.orderItemId === orderItemId &&
      (entry.status === "shortage" || entry.status === "active")
  );
  if (open.some((entry) => entry.status === "shortage")) {
    conflict("Stock elegible insuficiente para iniciar la preparación");
  }
  return refreshed;
}

async function startEncargoPreparationTx(
  tx: InventoryTransaction,
  input: EncargoStartPreparationInput,
  actorId: string
) {
  const replay = await replayOrLock(
    tx,
    input.operationId,
    input,
    input.encargoId
  );
  if (replay.snapshot) {
    return replay.snapshot;
  }
  const { row } = replay;
  if (!row) {
    throw new Error("Encargo lock returned no row");
  }
  const { item } = await requireScheduledLine(tx, row, input.orderItemId);
  if (item.preparationStatus === "ready") {
    conflict("El ítem ya está preparado");
  }
  await assertLineCovered(tx, row, input.orderItemId, actorId);
  await startRecipePreparation(tx, item, actorId, input.operationId);
  await tx
    .update(orderItem)
    .set({ preparationStatus: "preparing" })
    .where(eq(orderItem.id, item.id));
  const [updated] = await tx
    .update(encargo)
    .set({ preparationStatus: "in_progress" })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!updated) {
    throw new Error("Encargo preparation update returned no row");
  }
  const snapshot = await projectEncargoTx(tx, updated);
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function startEncargoPreparation(
  input: EncargoStartPreparationInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await startEncargoPreparationTx(tx, input, actorId)
  );
}

async function syncReadyStatus(
  tx: InventoryTransaction,
  row: typeof encargo.$inferSelect,
  lines: (typeof encargoAgreementLine.$inferSelect)[]
) {
  const items = await tx
    .select()
    .from(orderItem)
    .where(
      inArray(
        orderItem.id,
        lines.map((line) => line.orderItemId)
      )
    );
  const allReady = items.every((item) => item.preparationStatus === "ready");
  const nextStatus = allReady ? "ready" : "in_progress";
  const [updated] = await tx
    .update(encargo)
    .set({ preparationStatus: nextStatus })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!updated) {
    throw new Error("Encargo status update returned no row");
  }
  return updated;
}

async function completeEncargoPreparationTx(
  tx: InventoryTransaction,
  input: EncargoCompletePreparationInput,
  actorId: string
) {
  const replay = await replayOrLock(
    tx,
    input.operationId,
    input,
    input.encargoId
  );
  if (replay.snapshot) {
    return replay.snapshot;
  }
  const { row } = replay;
  if (!row) {
    throw new Error("Encargo lock returned no row");
  }
  const { item, lines } = await requireScheduledLine(
    tx,
    row,
    input.orderItemId
  );
  await completeRecipePreparation(
    tx,
    item,
    actorId,
    input.operationId,
    input.outputQuantity,
    input.lots
  );
  await tx
    .update(orderItem)
    .set({ preparationStatus: "ready" })
    .where(eq(orderItem.id, item.id));
  const updated = await syncReadyStatus(tx, row, lines);
  const snapshot = await projectEncargoTx(tx, updated);
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function completeEncargoPreparation(
  input: EncargoCompletePreparationInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await completeEncargoPreparationTx(tx, input, actorId)
  );
}

async function recordEncargoProductionTx(
  tx: InventoryTransaction,
  input: EncargoRecordProductionInput,
  actorId: string
) {
  const replay = await replayOrLock(
    tx,
    input.operationId,
    input,
    input.encargoId
  );
  if (replay.snapshot) {
    return replay.snapshot;
  }
  const { row } = replay;
  if (!row) {
    throw new Error("Encargo lock returned no row");
  }
  const { item, lines } = await requireScheduledLine(
    tx,
    row,
    input.orderItemId
  );
  await assertLineCovered(tx, row, input.orderItemId, actorId);
  await startRecipePreparation(tx, item, actorId, input.operationId);
  await completeRecipePreparation(
    tx,
    item,
    actorId,
    input.operationId,
    input.outputQuantity,
    input.lots
  );
  await tx
    .update(orderItem)
    .set({ preparationStatus: "ready" })
    .where(eq(orderItem.id, item.id));
  const updated = await syncReadyStatus(tx, row, lines);
  const snapshot = await projectEncargoTx(tx, updated);
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function recordEncargoProduction(
  input: EncargoRecordProductionInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await recordEncargoProductionTx(tx, input, actorId)
  );
}
