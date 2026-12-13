import { db } from "@alina/db";
import {
  inventoryCutoverEvent,
  order,
  orderItem,
  priceHistory,
  product,
  productStockMapping,
  recipe,
  recipeRevisionComponent,
  stockItem,
  stockMovement,
  stockReceipt,
  stockReservation,
} from "@alina/db/schema";
import type { InventoryCutoverResult } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import {
  alreadyDebitedBlocker,
  kitchenCounterNotes,
  missingOpeningBlocker,
  snapshotRestoreNote,
  trackingOf,
} from "./cutover-math";
import type { CutoverTracking } from "./cutover-math";
import type { OfferingInventoryPolicy } from "./recipes";
import { offeringPolicy } from "./recipes";
import type { InventoryTransaction } from "./stock-item";

export const CUTOVER_CATALOG_LOCK = "inventory-cutover";
export const cutoverOperationInput = z.object({
  operationId: z.uuid(),
});
export const rollbackMappingInput = cutoverOperationInput.extend({
  productId: z.uuid(),
});

export interface CutoverUnresolvedOrder {
  alreadyDebited: boolean;
  orderId: string;
}

export interface CutoverProductReview {
  blockers: string[];
  fulfillmentMode: "kitchen_required" | "ready_to_serve";
  hasOpeningReceipt: boolean;
  hasPriceHistory: boolean;
  incompleteOpeningCost: boolean;
  inventoryPolicy: OfferingInventoryPolicy;
  legacyStockCount: number | null;
  mappedItemId: string | null;
  mappedItemIsRecipeIngredient: boolean;
  mappedItemName: string | null;
  name: string;
  notes: string[];
  physicalQuantity: string | null;
  productId: string;
  tracking: CutoverTracking;
  unresolvedOrders: CutoverUnresolvedOrder[];
}

export interface CutoverReview {
  blockers: string[];
  canFinalize: boolean;
  canRollbackFinalize: boolean;
  canRollbackMappings: boolean;
  finalized: boolean;
  products: CutoverProductReview[];
  rollback: {
    afterMovements: boolean;
    beforeWrites: boolean;
    snapshotRestoreIsNotRollback: true;
  };
}

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

export async function lockCutoverCatalog(tx: InventoryTransaction) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${CUTOVER_CATALOG_LOCK}, 0))`
  );
}

async function latestCutoverEvent(tx: InventoryTransaction) {
  const [event] = await tx
    .select()
    .from(inventoryCutoverEvent)
    .orderBy(
      desc(inventoryCutoverEvent.recordedAt),
      desc(inventoryCutoverEvent.id)
    )
    .limit(1);
  return event ?? null;
}

export async function cutoverIsFinalized(
  tx: Pick<InventoryTransaction, "select">
) {
  const [event] = await tx
    .select()
    .from(inventoryCutoverEvent)
    .orderBy(
      desc(inventoryCutoverEvent.recordedAt),
      desc(inventoryCutoverEvent.id)
    )
    .limit(1);
  return event?.kind === "finalize";
}

async function operationalWritesExist(
  tx: InventoryTransaction,
  itemIds: string[],
  since?: Date
) {
  if (itemIds.length === 0) {
    return false;
  }
  const reservationFilter: SQL[] = [
    inArray(stockReservation.itemId, itemIds),
    eq(stockReservation.status, "active"),
  ];
  if (since) {
    reservationFilter.push(gt(stockReservation.createdAt, since));
  }
  const [reservation] = await tx
    .select({ id: stockReservation.id })
    .from(stockReservation)
    .where(and(...reservationFilter))
    .limit(1);
  if (reservation) {
    return true;
  }
  const operational = or(
    isNotNull(stockMovement.orderItemId),
    isNotNull(stockMovement.productionId),
    isNotNull(stockMovement.conversionId),
    isNotNull(stockMovement.removalId)
  );
  if (!operational) {
    return false;
  }
  const movementFilter: SQL[] = [
    inArray(stockMovement.itemId, itemIds),
    operational,
  ];
  if (since) {
    movementFilter.push(gt(stockMovement.recordedAt, since));
  }
  const [movement] = await tx
    .select({ id: stockMovement.id })
    .from(stockMovement)
    .where(and(...movementFilter))
    .limit(1);
  return Boolean(movement);
}

async function unresolvedOrdersForProducts(
  tx: InventoryTransaction,
  productIds: string[]
) {
  if (productIds.length === 0) {
    return [];
  }
  return await tx
    .select({
      orderId: order.id,
      productId: orderItem.productId,
    })
    .from(orderItem)
    .innerJoin(order, eq(order.id, orderItem.orderId))
    .where(
      and(
        inArray(orderItem.productId, productIds),
        isNull(orderItem.removedAt),
        notInArray(order.status, ["paid", "cancelled"])
      )
    );
}

export async function loadUnresolvedOrders(
  tx: InventoryTransaction,
  productId: string
) {
  return await unresolvedOrdersForProducts(tx, [productId]);
}

async function ingredientItemIds(tx: InventoryTransaction) {
  const rows = await tx
    .select({ itemId: recipeRevisionComponent.itemId })
    .from(recipe)
    .innerJoin(
      recipeRevisionComponent,
      eq(recipeRevisionComponent.revisionId, recipe.currentRevisionId)
    )
    .where(eq(recipeRevisionComponent.role, "ingredient"));
  return new Set(rows.map((row) => row.itemId));
}

async function buildReview(tx: InventoryTransaction): Promise<CutoverReview> {
  const products = await tx.select().from(product);
  const mappings = await tx.select().from(productStockMapping);
  const items = await tx.select().from(stockItem);
  const receipts = await tx
    .select({
      itemId: stockReceipt.itemId,
      totalCost: stockReceipt.totalCost,
    })
    .from(stockReceipt);
  const history = await tx
    .select({ productId: priceHistory.productId })
    .from(priceHistory);
  const mappingByProduct = new Map(
    mappings.map((row) => [row.productId, row] as const)
  );
  const itemById = new Map(items.map((row) => [row.id, row] as const));
  const receiptItemIds = new Set(receipts.map((row) => row.itemId));
  const incompleteCostItems = new Set(
    receipts.filter((row) => row.totalCost === null).map((row) => row.itemId)
  );
  const priced = new Set(history.map((row) => row.productId));
  const ingredients = await ingredientItemIds(tx);
  const unresolved = await unresolvedOrdersForProducts(
    tx,
    products.map((row) => row.id)
  );
  const unresolvedByProduct = new Map<string, CutoverUnresolvedOrder[]>();
  for (const row of unresolved) {
    const current = unresolvedByProduct.get(row.productId) ?? [];
    const offering = products.find(
      (productRow) => productRow.id === row.productId
    );
    const mapping = mappingByProduct.get(row.productId);
    const policy = offeringPolicy(offering?.inventoryPolicy, Boolean(mapping));
    current.push({
      orderId: row.orderId,
      alreadyDebited:
        trackingOf(policy, offering?.stockCount ?? null) === "legacy_tracked",
    });
    unresolvedByProduct.set(row.productId, current);
  }
  const reviews: CutoverProductReview[] = products.map((row) => {
    const mapping = mappingByProduct.get(row.id) ?? null;
    const policy = offeringPolicy(row.inventoryPolicy, Boolean(mapping));
    const tracking = trackingOf(policy, row.stockCount);
    const item = mapping ? (itemById.get(mapping.itemId) ?? null) : null;
    const mappedItemIsRecipeIngredient = Boolean(
      mapping && ingredients.has(mapping.itemId)
    );
    const hasOpeningReceipt = Boolean(
      mapping && receiptItemIds.has(mapping.itemId)
    );
    const productUnresolved = unresolvedByProduct.get(row.id) ?? [];
    const notes = kitchenCounterNotes({
      fulfillmentMode: row.fulfillmentMode,
      legacyStockCount: row.stockCount,
      mappedItemIsRecipeIngredient,
    });
    const blockers: string[] = [];
    if (tracking === "legacy_tracked") {
      blockers.push(
        "Revisa y vincula este producto, incluida la cantidad cero. El contador de cocina no representa insumos."
      );
    }
    const alreadyDebited = productUnresolved.filter(
      (orderRow) => orderRow.alreadyDebited
    );
    if (alreadyDebited.length) {
      blockers.push(alreadyDebitedBlocker);
    }
    const opening = missingOpeningBlocker({
      tracking,
      legacyStockCount: row.stockCount,
      hasOpeningReceipt,
    });
    if (opening) {
      blockers.push(opening);
    }
    return {
      productId: row.id,
      name: row.name,
      fulfillmentMode: row.fulfillmentMode,
      inventoryPolicy: policy,
      tracking,
      legacyStockCount: row.stockCount,
      mappedItemId: mapping?.itemId ?? null,
      mappedItemName: item?.name ?? null,
      mappedItemIsRecipeIngredient,
      physicalQuantity: item?.physicalQuantity ?? null,
      hasOpeningReceipt,
      incompleteOpeningCost: Boolean(
        mapping && incompleteCostItems.has(mapping.itemId)
      ),
      hasPriceHistory: priced.has(row.id),
      unresolvedOrders: productUnresolved,
      notes,
      blockers,
    };
  });
  const catalogBlockers = [...new Set(reviews.flatMap((row) => row.blockers))];
  const mappedItemIds = mappings.map((row) => row.itemId);
  const latest = await latestCutoverEvent(tx);
  const finalized = latest?.kind === "finalize";
  const writesAfterCutoff =
    finalized && latest
      ? await operationalWritesExist(tx, mappedItemIds, latest.recordedAt)
      : false;
  return {
    finalized,
    canFinalize: !(finalized || catalogBlockers.length),
    canRollbackFinalize: finalized && !writesAfterCutoff,
    canRollbackMappings: !finalized,
    products: reviews,
    blockers: catalogBlockers,
    rollback: {
      beforeWrites: !writesAfterCutoff,
      afterMovements: writesAfterCutoff,
      snapshotRestoreIsNotRollback: true,
    },
  };
}

export async function cutoverReview() {
  return await db.transaction(
    async (tx) => {
      await lockCutoverCatalog(tx);
      return await buildReview(tx);
    },
    { isolationLevel: "repeatable read" }
  );
}

async function replayCutover(
  tx: InventoryTransaction,
  operationId: string,
  kind: "finalize" | "rollback",
  payload: string
) {
  const [previous] = await tx
    .select()
    .from(inventoryCutoverEvent)
    .where(eq(inventoryCutoverEvent.id, operationId));
  if (!previous) {
    return null;
  }
  if (previous.kind !== kind || previous.payload !== payload) {
    conflict("La operación ya se utilizó con otro corte");
  }
  return previous.result;
}

export async function finalizeCutover(
  input: z.infer<typeof cutoverOperationInput>,
  actorId: string
) {
  const payload = JSON.stringify({ kind: "finalize" });
  return await db.transaction(async (tx) => {
    await lockCutoverCatalog(tx);
    const replayed = await replayCutover(
      tx,
      input.operationId,
      "finalize",
      payload
    );
    if (replayed) {
      return replayed;
    }
    const review = await buildReview(tx);
    if (review.finalized) {
      conflict("El corte ya está cerrado");
    }
    if (!review.canFinalize) {
      conflict(review.blockers.join("; "));
    }
    const classified = review.products.filter(
      (row) => row.tracking === "untracked" && row.inventoryPolicy === "legacy"
    );
    if (classified.length) {
      await tx
        .update(product)
        .set({ inventoryPolicy: "untracked" })
        .where(
          inArray(
            product.id,
            classified.map((row) => row.productId)
          )
        );
    }
    const result: InventoryCutoverResult = {
      classifiedUntrackedProductIds: classified.map((row) => row.productId),
      productCount: review.products.length,
    };
    await tx.insert(inventoryCutoverEvent).values({
      id: input.operationId,
      kind: "finalize",
      payload,
      result,
      actorId,
    });
    return result;
  });
}

export async function rollbackCutover(
  input: z.infer<typeof cutoverOperationInput>,
  actorId: string
) {
  const payload = JSON.stringify({ kind: "rollback" });
  return await db.transaction(async (tx) => {
    await lockCutoverCatalog(tx);
    const replayed = await replayCutover(
      tx,
      input.operationId,
      "rollback",
      payload
    );
    if (replayed) {
      return replayed;
    }
    const review = await buildReview(tx);
    if (!review.finalized) {
      conflict("No hay un corte cerrado para revertir");
    }
    if (!review.canRollbackFinalize) {
      conflict(
        `Ya hay movimientos operativos después del cierre. Conserva esos movimientos. ${snapshotRestoreNote}`
      );
    }
    const latest = await latestCutoverEvent(tx);
    const restored = latest?.result.classifiedUntrackedProductIds ?? [];
    if (restored.length) {
      await tx
        .update(product)
        .set({ inventoryPolicy: null })
        .where(inArray(product.id, restored));
    }
    const result: InventoryCutoverResult = {
      classifiedUntrackedProductIds: restored,
      productCount: review.products.length,
    };
    await tx.insert(inventoryCutoverEvent).values({
      id: input.operationId,
      kind: "rollback",
      payload,
      result,
      actorId,
    });
    return result;
  });
}

export async function rollbackDirectStock(
  input: z.infer<typeof rollbackMappingInput>
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    await lockCutoverCatalog(tx);
    if (await cutoverIsFinalized(tx)) {
      conflict("El corte cerrado no permite deshacer una vinculación");
    }
    const [mapping] = await tx
      .select()
      .from(productStockMapping)
      .where(eq(productStockMapping.productId, input.productId))
      .for("update");
    if (!mapping) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "El producto no tiene una vinculación activa",
      });
    }
    if (await operationalWritesExist(tx, [mapping.itemId])) {
      conflict(
        `Ya hay reservas o movimientos operativos. Conserva esos movimientos. ${snapshotRestoreNote}`
      );
    }
    await tx
      .delete(productStockMapping)
      .where(eq(productStockMapping.productId, input.productId));
    await tx
      .update(product)
      .set({ inventoryPolicy: null })
      .where(eq(product.id, input.productId));
    return { productId: input.productId, itemId: mapping.itemId };
  });
}

export async function refuseLegacyStockWrite(
  tx: InventoryTransaction,
  productId: string
) {
  const finalized = await cutoverIsFinalized(tx);
  const [mapping] = await tx
    .select({ productId: productStockMapping.productId })
    .from(productStockMapping)
    .where(eq(productStockMapping.productId, productId));
  const [target] = await tx
    .select({ inventoryPolicy: product.inventoryPolicy })
    .from(product)
    .where(eq(product.id, productId));
  const policy = offeringPolicy(target?.inventoryPolicy, Boolean(mapping));
  if (finalized || policy !== "legacy") {
    conflict("El stock de este producto se administra desde inventario");
  }
}
