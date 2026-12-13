import { db } from "@alina/db";
import {
  encargo,
  encargoAgreementLine,
  encargoAgreementRevision,
  order,
  orderItem,
  orderItemModifier,
} from "@alina/db/schema";
import type {
  EncargoOptionSnapshot,
  EncargoRevisionChange,
  EncargoRevisionSummary,
  product,
  productStockMapping,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import type { z } from "zod";

import { validateModifiersAndComputePrices } from "../../routers/orders/helpers";
import { Exact } from "./decimal";
import { compatibilityIdentity } from "./demand";
import {
  applyPreparedChanges,
  preparedEffectsFor,
  preparedLineIds,
} from "./encargo-disposition";
import {
  insertAuthorization,
  supersedePendingAuthorizations,
} from "./encargo-refunds";
import {
  collectItemIds,
  loadMappings,
  loadOfferings,
  lockMappedItems,
  reserveAgreementLine,
} from "./encargo-schedule";
import {
  agreementTotal,
  assertNotInTransit,
  encargoSnapshot,
  futureDemand,
  latestPriceHistoryIds,
  loadProducts,
  lockEncargo,
  mappingsByProduct,
  paymentProjection,
  previewRequirements,
  projectEncargoTx,
  recordRequirements,
  requireCreated,
  revisionSummarySnapshot,
} from "./encargos";
import type { EncargoSnapshot } from "./encargos";
import {
  beginOrderOperation,
  previousOrderOperation,
  recordOrderOperation,
} from "./order-operation";
import { currentRecipeDemand, offeringPolicy } from "./recipes";
import {
  lockOrder,
  lockProducts,
  releaseOrderItems,
  repairCommitments,
} from "./reservations";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type { EncargoQuoteInput, EncargoReviseInput } from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

export const encargoQuoteResult = encargoSnapshot.extend({
  quote: revisionSummarySnapshot,
});
export type EncargoQuoteResult = z.infer<typeof encargoQuoteResult>;

interface PlannedLine {
  catalogPriceHistoryId: string | null;
  compatibilityIdentity: string;
  createOrderItem: boolean;
  currency: string;
  kind: EncargoRevisionChange["kind"];
  modifiers: { modifierId: string }[];
  notes?: string;
  options: EncargoOptionSnapshot[];
  orderItemId: string | null;
  previousQuantity: number | null;
  previousUnitPrice: number | null;
  productDescription: string | null;
  productId: string;
  productName: string;
  quantity: number;
  recipeRevisionId: string | null;
  sourceOrderItemId: string | null;
  unitPrice: number;
}

function modifierKey(
  modifiers?: { modifierId: string }[] | EncargoOptionSnapshot[]
) {
  return (modifiers ?? [])
    .map((row) => ("modifierId" in row ? row.modifierId : null))
    .filter((id): id is string => Boolean(id))
    .toSorted()
    .join(",");
}

function optionsFor(
  modifiers: { modifierId: string }[],
  lookup: Map<string, { id: string; name: string; priceDelta: number }>
) {
  return modifiers.flatMap((selected) => {
    const modifier = lookup.get(selected.modifierId);
    if (!modifier) {
      return [];
    }
    return [
      {
        modifierId: modifier.id,
        name: modifier.name,
        priceDelta: modifier.priceDelta,
      },
    ];
  });
}

async function recipeIdFor(
  tx: InventoryTransaction,
  productId: string,
  offering: typeof product.$inferSelect,
  mapping: typeof productStockMapping.$inferSelect | undefined
) {
  const policy = offeringPolicy(offering.inventoryPolicy, Boolean(mapping));
  if (policy !== "recipe") {
    return null;
  }
  const demand = await currentRecipeDemand(tx, productId);
  if (!demand) {
    invalid(`Falta una receta publicada para '${offering.name}'`);
  }
  return demand.revisionId;
}

function existingModifiers(options: EncargoOptionSnapshot[]) {
  return options.flatMap((option) =>
    option.modifierId ? [{ modifierId: option.modifierId }] : []
  );
}

function keepLine(
  existing: AgreementLine,
  kind: EncargoRevisionChange["kind"],
  quantity: number
): PlannedLine {
  return {
    kind,
    createOrderItem: false,
    orderItemId: existing.orderItemId,
    sourceOrderItemId: existing.orderItemId,
    productId: existing.productId,
    productName: existing.productName,
    productDescription: existing.productDescription,
    quantity,
    unitPrice: existing.unitPrice,
    currency: existing.currency,
    catalogPriceHistoryId: existing.catalogPriceHistoryId,
    recipeRevisionId: existing.recipeRevisionId,
    compatibilityIdentity: existing.compatibilityIdentity ?? "",
    options: existing.options,
    modifiers: existingModifiers(existing.options),
    previousQuantity: existing.quantity,
    previousUnitPrice: existing.unitPrice,
  };
}

interface RevisionCatalog {
  catalogRevisions: Map<string, string>;
  mappings: Map<string, typeof productStockMapping.$inferSelect>;
  nextCatalogPrice: (agreed?: number) => number;
  priced: {
    itemPrices: number[];
    modifierMap: Map<string, { id: string; name: string; priceDelta: number }>;
  };
  productMap: Map<string, typeof product.$inferSelect>;
}

interface AgreementLine {
  catalogPriceHistoryId: string | null;
  compatibilityIdentity: string | null;
  currency: string;
  options: EncargoOptionSnapshot[];
  orderItemId: string;
  productDescription: string | null;
  productId: string;
  productName: string;
  quantity: number;
  recipeRevisionId: string | null;
  unitPrice: number;
}

interface RevisionLineInput {
  agreedUnitPrice?: number;
  modifiers?: { modifierId: string }[];
  notes?: string;
  orderItemId?: string;
  productId: string;
  quantity: number;
}

async function loadRevisionCatalog(
  tx: InventoryTransaction,
  input: EncargoQuoteInput,
  currentById: Map<string, AgreementLine>
): Promise<RevisionCatalog> {
  const addedInputs = input.lines.filter((line) => !line.orderItemId);
  const increaseInputs = input.lines.filter((line) => {
    const existing = currentById.get(line.orderItemId ?? "");
    return Boolean(existing && line.quantity > existing.quantity);
  });
  const priceProductIds = [
    ...addedInputs.map((line) => line.productId),
    ...increaseInputs.map((line) => line.productId),
  ];
  if (priceProductIds.length) {
    const locked = await lockProducts(tx, priceProductIds);
    if (locked.some((row) => !row.isAvailable)) {
      conflict("Producto deshabilitado");
    }
  }
  const productIds = [...new Set(input.lines.map((line) => line.productId))];
  const productMap = await loadProducts(tx, productIds);
  const pricedItems = [
    ...addedInputs,
    ...increaseInputs.map((line) => {
      const existing = currentById.get(line.orderItemId ?? "");
      return {
        productId: line.productId,
        modifiers:
          line.modifiers ??
          (existing ? existingModifiers(existing.options) : []),
        agreedUnitPrice: line.agreedUnitPrice,
      };
    }),
  ];
  const priced =
    pricedItems.length > 0
      ? await validateModifiersAndComputePrices(pricedItems, productMap, tx)
      : { itemPrices: [] as number[], modifierMap: new Map() };
  let pricedIndex = 0;
  return {
    catalogRevisions: await latestPriceHistoryIds(tx, priceProductIds),
    mappings: await mappingsByProduct(tx, productIds),
    nextCatalogPrice: (agreed?: number) => {
      const catalog = priced.itemPrices[pricedIndex];
      pricedIndex += 1;
      if (agreed !== undefined) {
        return agreed;
      }
      if (catalog === undefined) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Error al calcular precio del ítem",
        });
      }
      return catalog;
    },
    priced,
    productMap,
  };
}

async function planAddedLine(
  tx: InventoryTransaction,
  line: RevisionLineInput,
  catalog: RevisionCatalog
): Promise<PlannedLine> {
  const offering = catalog.productMap.get(line.productId);
  if (!offering) {
    invalid("Producto no encontrado");
  }
  const modifiers = line.modifiers ?? [];
  return {
    kind: "added",
    createOrderItem: true,
    orderItemId: null,
    sourceOrderItemId: null,
    productId: line.productId,
    productName: offering.name,
    productDescription: offering.description,
    quantity: line.quantity,
    unitPrice: catalog.nextCatalogPrice(line.agreedUnitPrice),
    currency: "USD",
    catalogPriceHistoryId: catalog.catalogRevisions.get(line.productId) ?? null,
    recipeRevisionId: await recipeIdFor(
      tx,
      line.productId,
      offering,
      catalog.mappings.get(line.productId)
    ),
    compatibilityIdentity: compatibilityIdentity(
      line.productId,
      modifiers.map((row) => row.modifierId)
    ),
    options: optionsFor(modifiers, catalog.priced.modifierMap),
    modifiers,
    notes: line.notes,
    previousQuantity: null,
    previousUnitPrice: null,
  };
}

async function planKeptLine(
  tx: InventoryTransaction,
  line: RevisionLineInput,
  existing: AgreementLine,
  catalog: RevisionCatalog
): Promise<PlannedLine[]> {
  if (existing.productId !== line.productId) {
    invalid("No cambie el producto de una línea existente; cancele y agregue");
  }
  const incomingKey = line.modifiers
    ? modifierKey(line.modifiers)
    : modifierKey(existing.options);
  if (modifierKey(existing.options) !== incomingKey) {
    invalid(
      "Para cambiar opciones, cancele la cantidad y agregue una línea nueva"
    );
  }
  if (line.quantity === existing.quantity) {
    return [keepLine(existing, "unchanged", existing.quantity)];
  }
  if (line.quantity < existing.quantity) {
    return [keepLine(existing, "reduced", line.quantity)];
  }
  const offering = catalog.productMap.get(line.productId);
  if (!offering) {
    invalid("Producto no encontrado");
  }
  const modifiers = line.modifiers ?? existingModifiers(existing.options);
  return [
    keepLine(existing, "unchanged", existing.quantity),
    {
      kind: "increased",
      createOrderItem: true,
      orderItemId: null,
      sourceOrderItemId: existing.orderItemId,
      productId: line.productId,
      productName: offering.name,
      productDescription: offering.description,
      quantity: line.quantity - existing.quantity,
      unitPrice: catalog.nextCatalogPrice(line.agreedUnitPrice),
      currency: existing.currency,
      catalogPriceHistoryId:
        catalog.catalogRevisions.get(line.productId) ?? null,
      recipeRevisionId: await recipeIdFor(
        tx,
        line.productId,
        offering,
        catalog.mappings.get(line.productId)
      ),
      compatibilityIdentity: compatibilityIdentity(
        line.productId,
        modifiers.map((row) => row.modifierId)
      ),
      options: optionsFor(modifiers, catalog.priced.modifierMap),
      modifiers,
      notes: line.notes,
      previousQuantity: existing.quantity,
      previousUnitPrice: existing.unitPrice,
    },
  ];
}

function cancelledOmissions(current: AgreementLine[], seen: Set<string>) {
  return current.flatMap((existing) => {
    if (seen.has(existing.orderItemId)) {
      return [];
    }
    return [keepLine(existing, "cancelled", 0)];
  });
}

async function planRevision(
  tx: InventoryTransaction,
  input: EncargoQuoteInput,
  snapshot: EncargoSnapshot
) {
  const current = snapshot.agreement.lines;
  const currentById = new Map(current.map((line) => [line.orderItemId, line]));
  const catalog = await loadRevisionCatalog(tx, input, currentById);
  const planned: PlannedLine[] = [];
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (!line.orderItemId) {
      planned.push(await planAddedLine(tx, line, catalog));
      continue;
    }
    if (seen.has(line.orderItemId)) {
      invalid("Línea duplicada en la revisión");
    }
    seen.add(line.orderItemId);
    const existing = currentById.get(line.orderItemId);
    if (!existing) {
      invalid("Ítem del acuerdo no encontrado");
    }
    planned.push(...(await planKeptLine(tx, line, existing, catalog)));
  }
  const cancelled = cancelledOmissions(current, seen);
  if (!planned.length) {
    invalid("Use la cancelación del encargo para anular todas las cantidades");
  }
  if (![...planned, ...cancelled].some((row) => row.kind !== "unchanged")) {
    invalid("La revisión no cambia el acuerdo");
  }
  return {
    cancelled,
    mappings: catalog.mappings,
    planned,
    productMap: catalog.productMap,
  };
}

function remainingPreparedByItem(
  snapshot: EncargoSnapshot,
  planned: PlannedLine[],
  cancelled: PlannedLine[]
) {
  const prepared = preparedLineIds(snapshot);
  const remaining = new Map<string, number>();
  for (const line of planned) {
    if (
      line.orderItemId &&
      prepared.has(line.orderItemId) &&
      line.kind === "reduced"
    ) {
      remaining.set(line.orderItemId, line.quantity);
    }
  }
  for (const line of cancelled) {
    if (line.orderItemId && prepared.has(line.orderItemId)) {
      remaining.set(line.orderItemId, 0);
    }
  }
  return remaining;
}

function toChange(line: PlannedLine): EncargoRevisionChange {
  return {
    kind: line.kind,
    orderItemId: line.orderItemId ?? line.sourceOrderItemId,
    productId: line.productId,
    productName: line.productName,
    quantityBefore: line.previousQuantity,
    quantityAfter: line.kind === "cancelled" ? 0 : line.quantity,
    unitPriceBefore: line.previousUnitPrice,
    unitPriceAfter: line.kind === "cancelled" ? null : line.unitPrice,
  };
}

async function quotePlan(tx: InventoryTransaction, input: EncargoQuoteInput) {
  const row = await lockEncargo(tx, input.encargoId);
  await lockOrder(tx, row.orderId);
  if (row.cancelledAt) {
    conflict("El encargo está cancelado");
  }
  assertNotInTransit(row);
  if (row.currentRevisionId !== input.expectedRevisionId) {
    conflict("La cotización ya no está vigente");
  }
  const snapshot = await projectEncargoTx(tx, row);
  const planned = await planRevision(tx, input, snapshot);
  const nextTotal = agreementTotal(planned.planned);
  const extraAvailable = new Map<string, string>();
  if (row.preparationStatus !== "pending") {
    const totals = new Map<string, InstanceType<typeof Exact>>();
    for (const reservation of snapshot.reservations) {
      if (reservation.status !== "active") {
        continue;
      }
      totals.set(
        reservation.itemId,
        (totals.get(reservation.itemId) ?? new Exact(0)).add(
          reservation.quantity
        )
      );
    }
    for (const [itemId, quantity] of totals) {
      extraAvailable.set(itemId, quantity.toFixed(6));
    }
  }
  const demand = await futureDemand(
    tx,
    planned.planned.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      modifiers: line.modifiers,
    })),
    planned.productMap,
    planned.mappings
  );
  const requirements = await previewRequirements(
    tx,
    row.fulfillmentDate,
    demand,
    extraAvailable
  );
  const { payment } = snapshot;
  let executedRetention: (typeof snapshot.refundAuthorizations)[number] | null =
    null;
  for (const auth of snapshot.refundAuthorizations) {
    if (auth.status === "executed") {
      executedRetention = auth;
    }
  }
  const previousRetained = executedRetention?.retainedAmount ?? 0;
  const extraRetention = input.retainedAmount ?? 0;
  if (extraRetention > 0 && !input.reason) {
    invalid("Indique el motivo de la retención");
  }
  const remainingPrepared = remainingPreparedByItem(
    snapshot,
    planned.planned,
    planned.cancelled
  );
  const preparedEffects = await preparedEffectsFor(
    tx,
    snapshot,
    remainingPrepared
  );
  const trial = paymentProjection(
    nextTotal,
    payment.events,
    false,
    0,
    previousRetained
  );
  if (extraRetention > trial.excessAmount) {
    invalid("La retención supera el excedente de la revisión");
  }
  const projected = paymentProjection(
    nextTotal,
    payment.events,
    false,
    0,
    previousRetained + extraRetention
  );
  const summary: EncargoRevisionSummary = {
    baseRevisionId: snapshot.agreement.revisionId,
    changes: [...planned.planned, ...planned.cancelled].map(toChange),
    payment: {
      previousTotal: payment.totalAmount,
      nextTotal,
      paidAmount: projected.paidAmount,
      allocatedAmount: projected.allocatedAmount,
      excessAmount: projected.excessAmount,
      remainingDue: projected.balance,
      retainedAmount: projected.retainedAmount,
    },
    preparedEffects,
    shortages: requirements
      .filter((entry) => entry.shortageQuantity !== "0.000000")
      .map((entry) => ({
        itemId: entry.itemId,
        itemName: entry.itemName,
        requiredQuantity: entry.requiredQuantity,
        shortageQuantity: entry.shortageQuantity,
      })),
  };
  return { planned, remainingPrepared, requirements, row, snapshot, summary };
}

function agreementShape(line: PlannedLine) {
  return {
    id: line.orderItemId ?? "",
    revisionId: "",
    orderItemId: line.orderItemId ?? "",
    productId: line.productId,
    productName: line.productName,
    productDescription: line.productDescription,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    currency: line.currency,
    catalogPriceHistoryId: line.catalogPriceHistoryId,
    recipeRevisionId: line.recipeRevisionId,
    compatibilityIdentity: line.compatibilityIdentity,
    options: line.options,
  };
}

async function applyScheduledReservations(
  tx: InventoryTransaction,
  row: typeof encargo.$inferSelect,
  snapshot: EncargoSnapshot,
  planned: PlannedLine[],
  cancelled: PlannedLine[],
  actorId: string
) {
  if (row.preparationStatus === "pending") {
    return { needsProduction: false };
  }
  const prepared = preparedLineIds(snapshot);
  const releaseIds = [
    ...cancelled.flatMap((line) =>
      line.orderItemId && !prepared.has(line.orderItemId)
        ? [line.orderItemId]
        : []
    ),
    ...planned.flatMap((line) =>
      line.kind === "reduced" &&
      line.orderItemId &&
      !prepared.has(line.orderItemId)
        ? [line.orderItemId]
        : []
    ),
  ];
  await releaseOrderItems(
    tx,
    releaseIds,
    actorId,
    "Revisión de encargo sin preparar"
  );
  const allocate = planned.filter(
    (line) =>
      line.kind === "added" ||
      line.kind === "increased" ||
      (line.kind === "reduced" &&
        line.orderItemId &&
        !prepared.has(line.orderItemId))
  );
  if (!allocate.length) {
    return { needsProduction: false };
  }
  const productIds = allocate.map((line) => line.productId);
  const offerings = await loadOfferings(tx, productIds);
  const mappings = await loadMappings(tx, productIds);
  const items = await lockMappedItems(
    tx,
    await collectItemIds(tx, allocate.map(agreementShape), offerings, mappings)
  );
  const reservedItemIds: string[] = [];
  let needsProduction = snapshot.preparation.status === "in_progress";
  const plannedDate = row.plannedPreparationDate ?? row.fulfillmentDate;
  for (const line of allocate) {
    const offering = offerings.get(line.productId);
    if (!offering) {
      invalid("Producto no encontrado");
    }
    if (!line.orderItemId) {
      throw new Error("Scheduled allocation missing order item");
    }
    const result = await reserveAgreementLine(
      tx,
      agreementShape(line),
      offering,
      mappings.get(line.productId),
      items,
      actorId,
      plannedDate,
      row.fulfillmentDate,
      {
        bindRecipe: line.kind !== "reduced",
        strict: line.kind === "added" || line.kind === "increased",
      }
    );
    reservedItemIds.push(...result.itemIds);
    needsProduction ||= result.needsProduction;
  }
  for (const itemId of [...new Set(reservedItemIds)].toSorted()) {
    await repairCommitments(tx, itemId, actorId);
  }
  return { needsProduction };
}

async function persistNewOrderItem(
  tx: InventoryTransaction,
  orderId: string,
  line: PlannedLine
) {
  const offering = await loadProducts(tx, [line.productId]);
  const target = offering.get(line.productId);
  if (!target) {
    invalid("Producto no encontrado");
  }
  const [created] = await tx
    .insert(orderItem)
    .values({
      orderId,
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      currency: line.currency,
      productName: line.productName,
      productDescription: line.productDescription,
      notes: line.notes,
      fulfillmentMode: target.fulfillmentMode,
      preparationStatus: "pending",
      deliveryStatus: "pending",
    })
    .returning();
  const item = requireCreated(created, "Error al agregar el ítem del encargo");
  const modifiers = line.options.flatMap((option) => {
    if (!option.modifierId) {
      return [];
    }
    return [
      {
        orderItemId: item.id,
        modifierId: option.modifierId,
        name: option.name,
        priceDelta: option.priceDelta,
      },
    ];
  });
  if (modifiers.length) {
    await tx.insert(orderItemModifier).values(modifiers);
  }
  return item.id;
}

async function reviseEncargoTx(
  tx: InventoryTransaction,
  input: EncargoReviseInput,
  actorId: string
) {
  const retry = await beginOrderOperation(tx, input.operationId, input);
  if (retry) {
    return encargoSnapshot.parse(retry);
  }
  const quoted = await quotePlan(tx, input);
  const { cancelled, planned } = quoted.planned;
  for (const line of planned) {
    if (!line.createOrderItem) {
      continue;
    }
    line.orderItemId = await persistNewOrderItem(tx, quoted.row.orderId, line);
  }
  for (const line of planned) {
    if (line.kind !== "reduced" || !line.orderItemId) {
      continue;
    }
    await tx
      .update(orderItem)
      .set({ quantity: line.quantity })
      .where(eq(orderItem.id, line.orderItemId));
  }
  const cancelIds = cancelled.flatMap((line) =>
    line.orderItemId ? [line.orderItemId] : []
  );
  if (cancelIds.length) {
    await tx
      .update(orderItem)
      .set({ removedAt: new Date() })
      .where(inArray(orderItem.id, cancelIds));
  }
  const schedule = await applyScheduledReservations(
    tx,
    quoted.row,
    quoted.snapshot,
    planned,
    cancelled,
    actorId
  );
  const totalAmount = agreementTotal(planned);
  await tx.insert(encargoAgreementRevision).values({
    id: input.operationId,
    encargoId: quoted.row.id,
    revisionNumber: quoted.snapshot.agreement.revisionNumber + 1,
    baseRevisionId: quoted.snapshot.agreement.revisionId,
    payload: JSON.stringify(input),
    totalAmount,
    actorId,
    summary: quoted.summary,
  });
  const preparedSchedule = await applyPreparedChanges(
    tx,
    quoted.snapshot,
    quoted.remainingPrepared,
    input.dispositions ?? [],
    actorId,
    quoted.row.id,
    input.operationId,
    input.operationId
  );
  await supersedePendingAuthorizations(tx, quoted.row.id);
  if ((input.retainedAmount ?? 0) > 0) {
    await insertAuthorization(
      tx,
      {
        id: crypto.randomUUID(),
        encargoId: quoted.row.id,
        amount: 0,
        retainedAmount: quoted.summary.payment.retainedAmount,
        reason: input.reason ?? "Retención de la revisión del encargo",
      },
      actorId,
      quoted.summary.payment.retainedAmount
    );
  }
  await tx.insert(encargoAgreementLine).values(
    planned.map((line) => ({
      revisionId: input.operationId,
      orderItemId: requireCreated(
        line.orderItemId ?? undefined,
        "Error al registrar la línea revisada"
      ),
      productId: line.productId,
      productName: line.productName,
      productDescription: line.productDescription,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      currency: line.currency,
      catalogPriceHistoryId: line.catalogPriceHistoryId,
      recipeRevisionId: line.recipeRevisionId,
      compatibilityIdentity: line.compatibilityIdentity,
      options: line.options,
    }))
  );
  const demand = await futureDemand(
    tx,
    planned.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      modifiers: line.modifiers,
    })),
    quoted.planned.productMap,
    quoted.planned.mappings
  );
  await recordRequirements(
    tx,
    input.operationId,
    quoted.row.fulfillmentDate,
    demand
  );
  await tx
    .update(order)
    .set({ totalAmount, updatedAt: new Date() })
    .where(eq(order.id, quoted.row.orderId));
  let nextStatus = quoted.row.preparationStatus;
  if (preparedSchedule.needsProduction && nextStatus !== "pending") {
    nextStatus = "scheduled";
  } else if (
    quoted.row.preparationStatus === "ready" &&
    schedule.needsProduction
  ) {
    nextStatus = "scheduled";
  }
  const [updated] = await tx
    .update(encargo)
    .set({
      currentRevisionId: input.operationId,
      totalAmount,
      preparationStatus: nextStatus,
    })
    .where(eq(encargo.id, quoted.row.id))
    .returning();
  const encargoRow = requireCreated(
    updated,
    "Error al registrar la revisión del encargo"
  );
  const snapshot = await projectEncargoTx(tx, encargoRow);
  await tx
    .update(encargo)
    .set({
      paidAmount: snapshot.payment.paidAmount,
      paymentStatus: snapshot.payment.status,
    })
    .where(eq(encargo.id, encargoRow.id));
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function quoteEncargoRevision(input: EncargoQuoteInput) {
  return await db.transaction(async (tx) => {
    const quoted = await quotePlan(tx, input);
    return encargoQuoteResult.parse({
      ...quoted.snapshot,
      quote: quoted.summary,
    });
  });
}

export async function reviseEncargo(
  input: EncargoReviseInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await reviseEncargoTx(tx, input, actorId)
  );
}
