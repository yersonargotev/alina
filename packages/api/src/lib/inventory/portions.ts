import { db } from "@alina/db";
import {
  portionConversion,
  portionConversionOutput,
  portionConversionPolicy,
  production,
  stockItem,
  stockLot,
  stockMovement,
  stockReservation,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import {
  costString,
  Exact,
  quantityString,
  signedCostString,
  signedQuantityString,
} from "./decimal";
import { compatibilityIdentity } from "./demand";
import { allocateConversionValue } from "./production-value";
import { repairCommitments } from "./reservations";
import { lockStockItem, priceRemoval } from "./stock-item";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type { PortionConversionInput, PortionPolicyInput } from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

export interface ConversionOutputView {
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

export interface ConversionProjection {
  actorId: string;
  actualYield: string;
  compatibilityIdentity: string;
  configuredYield: string | null;
  consumedValue?: string | null;
  id: string;
  lossQuantity: string;
  lossValue?: string | null;
  modifierIds: string[];
  outputItemId: string;
  outputItemName: string;
  outputProductId: string | null;
  outputs: ConversionOutputView[];
  outputValue?: string | null;
  recordedAt: Date;
  remainingOutputQuantity: string;
  sourceItemId: string;
  sourceItemName: string;
  sourceLotId: string | null;
  sourceLotLabel: string | null;
  sourceProductId: string | null;
  sourceQuantity: string;
  valuationStatus?: "complete" | "incomplete";
}

export interface PortionPolicyProjection {
  configuredYield: string;
  outputItemId: string;
  outputItemName: string;
  outputProductId: string | null;
  sourceItemId: string;
  sourceItemName: string;
  sourceProductId: string | null;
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

async function lockConversionItems(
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

async function reservedOnLot(
  tx: InventoryTransaction,
  itemId: string,
  lotId: string | null
) {
  const rows = await tx
    .select()
    .from(stockReservation)
    .where(
      and(
        eq(stockReservation.itemId, itemId),
        eq(stockReservation.status, "active"),
        lotId === null
          ? isNull(stockReservation.lotId)
          : eq(stockReservation.lotId, lotId)
      )
    );
  let reserved = new Exact(0);
  for (const row of rows) {
    reserved = reserved.add(row.quantity);
  }
  return reserved;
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

function requirePositiveIncrement(
  item: typeof stockItem.$inferSelect,
  quantity: InstanceType<typeof Exact>,
  allowZero: boolean
) {
  if (quantity.isNegative() || (!allowZero && quantity.isZero())) {
    invalid("Cantidad incompatible con el incremento");
  }
  if (!quantity.mod(item.increment).isZero()) {
    invalid("Cantidad incompatible con el incremento");
  }
}

async function sourceIdentity(
  tx: InventoryTransaction,
  source: typeof stockItem.$inferSelect,
  lot: typeof stockLot.$inferSelect | null,
  input: PortionConversionInput
) {
  const modifierIds = [...new Set(input.modifierIds)].toSorted((left, right) =>
    left.localeCompare(right)
  );
  if (lot?.productionId) {
    const [prepared] = await tx
      .select({ compatibilityIdentity: production.compatibilityIdentity })
      .from(production)
      .where(eq(production.id, lot.productionId));
    if (prepared) {
      return prepared.compatibilityIdentity;
    }
  }
  if (input.sourceProductId) {
    return compatibilityIdentity(input.sourceProductId, modifierIds);
  }
  return `item:${source.id}`;
}

function withCosts(
  projection: ConversionProjection,
  includeCosts: boolean
): ConversionProjection {
  if (includeCosts) {
    return projection;
  }
  return {
    ...projection,
    consumedValue: undefined,
    lossValue: undefined,
    outputValue: undefined,
    valuationStatus: undefined,
    outputs: projection.outputs.map((row) => ({
      ...row,
      unitCost: undefined,
      value: undefined,
    })),
  };
}

async function remainingOutput(
  tx: InventoryTransaction,
  outputs: (typeof portionConversionOutput.$inferSelect)[]
) {
  let remaining = new Exact(0);
  const lotIds = outputs
    .map((row) => row.lotId)
    .filter((lotId): lotId is string => Boolean(lotId));
  const lots =
    lotIds.length > 0
      ? await tx.select().from(stockLot).where(inArray(stockLot.id, lotIds))
      : [];
  const lotById = new Map(lots.map((lot) => [lot.id, lot]));
  for (const row of outputs) {
    if (row.lotId) {
      remaining = remaining.add(
        lotById.get(row.lotId)?.remainingQuantity ?? "0"
      );
      continue;
    }
    remaining = remaining.add(row.quantity);
  }
  return quantityString(remaining);
}

async function projectConversion(
  tx: InventoryTransaction,
  id: string,
  includeCosts: boolean
): Promise<ConversionProjection> {
  const [row] = await tx
    .select()
    .from(portionConversion)
    .where(eq(portionConversion.id, id));
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Conversión no encontrada",
    });
  }
  const namedItems = await tx
    .select()
    .from(stockItem)
    .where(inArray(stockItem.id, [row.sourceItemId, row.outputItemId]));
  const itemName = new Map(namedItems.map((entry) => [entry.id, entry.name]));
  const outputs = await tx
    .select()
    .from(portionConversionOutput)
    .where(eq(portionConversionOutput.conversionId, row.id));
  const lotIds = [
    row.sourceLotId,
    ...outputs.map((entry) => entry.lotId),
  ].filter((lotId): lotId is string => Boolean(lotId));
  const lots =
    lotIds.length > 0
      ? await tx.select().from(stockLot).where(inArray(stockLot.id, lotIds))
      : [];
  const lotById = new Map(lots.map((lot) => [lot.id, lot]));
  const sourceLot = row.sourceLotId ? lotById.get(row.sourceLotId) : null;
  const projection: ConversionProjection = {
    actorId: row.actorId,
    actualYield: row.actualYield,
    compatibilityIdentity: row.compatibilityIdentity,
    configuredYield: row.configuredYield,
    consumedValue: row.consumedValue,
    id: row.id,
    lossQuantity: row.lossQuantity,
    lossValue: row.lossValue,
    modifierIds: row.modifierIds,
    outputItemId: row.outputItemId,
    outputItemName: itemName.get(row.outputItemId) ?? row.outputItemId,
    outputProductId: row.outputProductId,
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
    outputValue: row.outputValue,
    recordedAt: row.recordedAt,
    remainingOutputQuantity: await remainingOutput(tx, outputs),
    sourceItemId: row.sourceItemId,
    sourceItemName: itemName.get(row.sourceItemId) ?? row.sourceItemId,
    sourceLotId: row.sourceLotId,
    sourceLotLabel: sourceLot?.label ?? null,
    sourceProductId: row.sourceProductId,
    sourceQuantity: row.sourceQuantity,
    valuationStatus: row.valuationStatus,
  };
  return withCosts(projection, includeCosts);
}

export async function itemUsedByPortionPolicy(
  tx: InventoryTransaction,
  itemId: string
) {
  const [policy] = await tx
    .select({ sourceItemId: portionConversionPolicy.sourceItemId })
    .from(portionConversionPolicy)
    .where(
      or(
        eq(portionConversionPolicy.sourceItemId, itemId),
        eq(portionConversionPolicy.outputItemId, itemId)
      )
    )
    .limit(1);
  return Boolean(policy);
}

async function projectPolicy(
  tx: InventoryTransaction,
  policy: typeof portionConversionPolicy.$inferSelect
): Promise<PortionPolicyProjection> {
  const namedItems = await tx
    .select()
    .from(stockItem)
    .where(inArray(stockItem.id, [policy.sourceItemId, policy.outputItemId]));
  const itemName = new Map(namedItems.map((entry) => [entry.id, entry.name]));
  return {
    configuredYield: policy.configuredYield,
    outputItemId: policy.outputItemId,
    outputItemName: itemName.get(policy.outputItemId) ?? policy.outputItemId,
    outputProductId: policy.outputProductId,
    sourceItemId: policy.sourceItemId,
    sourceItemName: itemName.get(policy.sourceItemId) ?? policy.sourceItemId,
    sourceProductId: policy.sourceProductId,
  };
}

async function writePortionPolicy(
  tx: InventoryTransaction,
  input: PortionPolicyInput,
  actorId: string
) {
  const items = await lockConversionItems(tx, [
    input.sourceItemId,
    input.outputItemId,
  ]);
  const source = items.get(input.sourceItemId);
  const output = items.get(input.outputItemId);
  if (!(source && output)) {
    invalid("Selecciona artículos de inventario activos");
  }
  if (source.id === output.id) {
    invalid("El entero y las porciones deben ser artículos distintos");
  }
  const configuredYield = new Exact(input.configuredYield);
  if (
    configuredYield.lte(0) ||
    !configuredYield.mod(output.increment).isZero()
  ) {
    invalid("El rendimiento configurado no respeta el incremento");
  }
  const payload = JSON.stringify(input);
  const [existing] = await tx
    .select()
    .from(portionConversionPolicy)
    .where(eq(portionConversionPolicy.sourceItemId, source.id))
    .for("update");
  if (existing) {
    if (existing.payload !== payload) {
      conflict("El artículo ya tiene un rendimiento de porciones");
    }
    return existing;
  }
  const [created] = await tx
    .insert(portionConversionPolicy)
    .values({
      sourceItemId: source.id,
      outputItemId: output.id,
      configuredYield: quantityString(configuredYield),
      sourceProductId: input.sourceProductId ?? null,
      outputProductId: input.outputProductId ?? null,
      payload,
      operationId: input.operationId,
      actorId,
    })
    .returning();
  if (!created) {
    throw new Error("Portion policy insert returned no row");
  }
  return created;
}

export async function setPortionPolicy(
  input: PortionPolicyInput,
  actorId: string
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [byOperation] = await tx
      .select()
      .from(portionConversionPolicy)
      .where(eq(portionConversionPolicy.operationId, input.operationId));
    if (byOperation) {
      if (byOperation.payload !== JSON.stringify(input)) {
        conflict("La operación ya existe con otros datos");
      }
      return await projectPolicy(tx, byOperation);
    }
    return await projectPolicy(
      tx,
      await writePortionPolicy(tx, input, actorId)
    );
  });
}

export async function listPortionPolicies() {
  return await db.transaction(
    async (tx) => {
      const rows = await tx.select().from(portionConversionPolicy);
      const projections: PortionPolicyProjection[] = [];
      for (const row of rows) {
        projections.push(await projectPolicy(tx, row));
      }
      return projections;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}

async function consumeSource(
  tx: InventoryTransaction,
  source: typeof stockItem.$inferSelect,
  lot: typeof stockLot.$inferSelect | null,
  quantity: string,
  conversionId: string,
  actorId: string
) {
  const reserved = await reservedOnLot(tx, source.id, lot?.id ?? null);
  const physical = lot ? lot.remainingQuantity : source.physicalQuantity;
  if (new Exact(physical).sub(reserved).lt(quantity)) {
    conflict("La cantidad está reservada para otra operación");
  }
  if (lot && new Exact(lot.remainingQuantity).lt(quantity)) {
    conflict("Stock insuficiente para la conversión");
  }
  if (!lot && new Exact(source.physicalQuantity).lt(quantity)) {
    conflict("Stock insuficiente para la conversión");
  }
  const priced = priceRemoval(source, quantity);
  await tx.insert(stockMovement).values({
    itemId: source.id,
    conversionId,
    lotId: lot?.id ?? null,
    quantity: signedQuantityString(new Exact(quantity).neg()),
    value:
      priced.value === null
        ? null
        : signedCostString(new Exact(priced.value).neg()),
    unitCost: priced.unitCost,
    reason: "portion_conversion_source",
    actorId,
  });
  if (lot) {
    await tx
      .update(stockLot)
      .set({
        remainingQuantity: quantityString(
          new Exact(lot.remainingQuantity).sub(quantity)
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
    .where(eq(stockItem.id, source.id));
  return priced;
}

async function receivePortions(
  tx: InventoryTransaction,
  output: typeof stockItem.$inferSelect,
  sourceLot: typeof stockLot.$inferSelect | null,
  conversionId: string,
  identity: string,
  actualYield: string,
  lossQuantity: string,
  consumedValue: string | null,
  actorId: string
) {
  const quantity = new Exact(actualYield);
  if (output.lotTracked && quantity.gt(0) && !sourceLot) {
    invalid("El corte requiere el lote de origen para conservar las fechas");
  }
  const lots =
    quantity.gt(0) && output.lotTracked && sourceLot
      ? [
          {
            expiryDate: sourceLot.expiryDate,
            label: `Porción · ${sourceLot.label}`,
            quantity: actualYield,
            receivedDate: sourceLot.receivedDate,
          },
        ]
      : [];
  const allocated = allocateConversionValue({
    consumedValue,
    lossQuantity,
    lots: lots.map((lot) => ({ quantity: lot.quantity })),
    outputQuantity: actualYield,
  });
  if (quantity.isZero()) {
    return allocated;
  }
  const createdLots =
    lots.length > 0
      ? await tx
          .insert(stockLot)
          .values(
            lots.map((lot) => ({
              label: lot.label,
              quantity: lot.quantity,
              remainingQuantity: lot.quantity,
              receivedDate: lot.receivedDate,
              expiryDate: lot.expiryDate,
              itemId: output.id,
              receiptId: null,
              productionId: null,
              conversionId,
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
      itemId: output.id,
      conversionId,
      lotId: movement.lotId,
      quantity: movement.quantity,
      value: movement.value,
      unitCost: movement.unitCost,
      reason: "portion_conversion_output",
      actorId,
    });
  }
  const sourceLotIds = sourceLot ? [sourceLot.id] : [];
  const outputRows = movements.map((movement) => ({
    conversionId,
    itemId: output.id,
    lotId: movement.lotId,
    quantity: movement.quantity,
    unitCost: movement.unitCost,
    value: movement.value,
    compatibilityIdentity: identity,
    sourceLotIds,
  }));
  if (outputRows.length) {
    await tx.insert(portionConversionOutput).values(outputRows);
  }
  const next = addOutputBalance(
    output,
    actualYield,
    allocated.incomplete ? null : allocated.outputValue
  );
  await tx.update(stockItem).set(next).where(eq(stockItem.id, output.id));
  return allocated;
}

function requireDistinctConversionItems(
  source: typeof stockItem.$inferSelect,
  output: typeof stockItem.$inferSelect
) {
  if (source.id === output.id) {
    invalid("El entero y las porciones deben ser artículos distintos");
  }
  if (source.lotTracked !== output.lotTracked) {
    invalid(
      "El entero y las porciones deben compartir el seguimiento de lotes"
    );
  }
}

function requireSourceLotMatch(
  source: typeof stockItem.$inferSelect,
  sourceLotId: PortionConversionInput["sourceLotId"]
) {
  if (source.lotTracked && sourceLotId === null) {
    invalid("Se requiere el lote de origen");
  }
  if (!source.lotTracked && sourceLotId !== null) {
    invalid("El artículo no lleva lotes");
  }
}

async function convertInside(
  tx: InventoryTransaction,
  input: PortionConversionInput,
  actorId: string
) {
  const [policy] = await tx
    .select()
    .from(portionConversionPolicy)
    .where(eq(portionConversionPolicy.sourceItemId, input.sourceItemId));
  const outputItemId = input.outputItemId ?? policy?.outputItemId;
  if (!outputItemId) {
    invalid("Configura el rendimiento de porciones para este artículo");
  }
  const items = await lockConversionItems(tx, [
    input.sourceItemId,
    outputItemId,
  ]);
  const source = items.get(input.sourceItemId);
  const output = items.get(outputItemId);
  if (!(source && output)) {
    invalid("Selecciona artículos de inventario activos");
  }
  requireDistinctConversionItems(source, output);
  const sourceQuantity = new Exact(input.sourceQuantity);
  const actualYield = new Exact(input.actualYield);
  const lossQuantity = new Exact(input.lossQuantity ?? "0");
  requirePositiveIncrement(source, sourceQuantity, false);
  requirePositiveIncrement(output, actualYield, true);
  requirePositiveIncrement(output, lossQuantity, true);
  requireSourceLotMatch(source, input.sourceLotId);
  const lot = input.sourceLotId
    ? await lockLot(tx, input.sourceLotId, source.id)
    : null;
  const identity = await sourceIdentity(tx, source, lot, input);
  const modifierIds = [...new Set(input.modifierIds)].toSorted((left, right) =>
    left.localeCompare(right)
  );
  const configuredYield = policy
    ? quantityString(new Exact(policy.configuredYield))
    : null;
  await tx.insert(portionConversion).values({
    id: input.operationId,
    sourceItemId: source.id,
    sourceLotId: lot?.id ?? null,
    outputItemId: output.id,
    sourceProductId: input.sourceProductId ?? policy?.sourceProductId ?? null,
    outputProductId: input.outputProductId ?? policy?.outputProductId ?? null,
    compatibilityIdentity: identity,
    modifierIds,
    sourceQuantity: quantityString(sourceQuantity),
    configuredYield,
    actualYield: quantityString(actualYield),
    lossQuantity: quantityString(lossQuantity),
    payload: JSON.stringify(input),
    valuationStatus: "incomplete",
    actorId,
  });
  const priced = await consumeSource(
    tx,
    source,
    lot,
    quantityString(sourceQuantity),
    input.operationId,
    actorId
  );
  const allocated = await receivePortions(
    tx,
    output,
    lot,
    input.operationId,
    identity,
    quantityString(actualYield),
    quantityString(lossQuantity),
    priced.value,
    actorId
  );
  await tx
    .update(portionConversion)
    .set({
      consumedValue: priced.value,
      outputValue: allocated.outputValue,
      lossValue: allocated.lossValue,
      valuationStatus: allocated.incomplete ? "incomplete" : "complete",
    })
    .where(eq(portionConversion.id, input.operationId));
  await repairCommitments(tx, source.id, actorId);
  await repairCommitments(tx, output.id, actorId);
}

export async function convertToPortions(
  input: PortionConversionInput,
  actorId: string,
  includeCosts: boolean
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [existing] = await tx
      .select()
      .from(portionConversion)
      .where(eq(portionConversion.id, input.operationId));
    if (existing) {
      if (existing.payload !== JSON.stringify(input)) {
        conflict("La operación ya existe con otros datos");
      }
      return await projectConversion(tx, existing.id, includeCosts);
    }
    await convertInside(tx, input, actorId);
    return await projectConversion(tx, input.operationId, includeCosts);
  });
}

export async function conversionDetail(id: string, includeCosts: boolean) {
  return await db.transaction(
    async (tx) => await projectConversion(tx, id, includeCosts),
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}

export async function listConversions(includeCosts: boolean) {
  return await db.transaction(
    async (tx) => {
      const rows = await tx
        .select({ id: portionConversion.id })
        .from(portionConversion)
        .orderBy(
          desc(portionConversion.recordedAt),
          desc(portionConversion.id)
        );
      const projections: ConversionProjection[] = [];
      for (const row of rows) {
        projections.push(await projectConversion(tx, row.id, includeCosts));
      }
      return projections;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}
