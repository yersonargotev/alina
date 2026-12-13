import { db } from "@alina/db";
import { product, productStockMapping, stockItem } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { loadUnresolvedOrders } from "./cutover";
import {
  alreadyDebitedBlocker,
  kitchenCounterNotes,
  trackingOf,
} from "./cutover-math";
import { Exact, quantityInput, quantityString } from "./decimal";
import { offeringPolicy } from "./recipes";
import type { InventoryTransaction } from "./stock-item";

export const mappingInput = z.object({
  productId: z.string().uuid(),
  itemId: z.string(),
  quantityPerUnit: quantityInput.refine(
    (value) => new Exact(value).gt(0),
    "La cantidad debe ser positiva"
  ),
});
async function preview(
  tx: InventoryTransaction,
  input: z.infer<typeof mappingInput>
) {
  const [target] = await tx
    .select()
    .from(product)
    .where(eq(product.id, input.productId))
    .for("update");
  if (!target) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Producto no encontrado",
    });
  }
  const [item] = await tx
    .select()
    .from(stockItem)
    .where(eq(stockItem.id, input.itemId))
    .for("update");
  const [mapping] = await tx
    .select()
    .from(productStockMapping)
    .where(eq(productStockMapping.productId, input.productId));
  const unresolvedRows = await loadUnresolvedOrders(tx, input.productId);
  const policy = offeringPolicy(target.inventoryPolicy, Boolean(mapping));
  const alreadyDebited =
    trackingOf(policy, target.stockCount) === "legacy_tracked";
  const unresolved = unresolvedRows.map((row) => ({
    orderId: row.orderId,
    alreadyDebited,
  }));
  const notes = kitchenCounterNotes({
    fulfillmentMode: target.fulfillmentMode,
    legacyStockCount: target.stockCount,
    mappedItemIsRecipeIngredient: false,
  });
  const blockers: string[] = [];
  if (mapping) {
    blockers.push(
      "El producto ya tiene una asignación de inventario activa e inmutable"
    );
  }
  if (target.inventoryPolicy === "recipe") {
    blockers.push(
      "El producto usa una receta; no puede vincular existencias físicas"
    );
  }
  if (!item || item.archived) {
    blockers.push("Selecciona un artículo de inventario activo");
  }
  if (item && !new Exact(input.quantityPerUnit).mod(item.increment).isZero()) {
    blockers.push("La cantidad debe respetar el incremento del artículo");
  }
  if (unresolved.length) {
    blockers.push(
      alreadyDebited
        ? alreadyDebitedBlocker
        : "Resuelve los pedidos abiertos del producto antes de activar inventario"
    );
  }
  return {
    canActivate: blockers.length === 0,
    blockers,
    notes,
    unresolvedOrders: unresolved,
    mapping: mapping ?? null,
    legacyStockCount: target.stockCount,
    isAvailable: target.isAvailable,
    kitchenCounterCopied: false,
  };
}
export async function activationPreview(input: z.infer<typeof mappingInput>) {
  return await db.transaction(async (tx) => await preview(tx, input));
}
export async function activateDirectStock(
  input: z.infer<typeof mappingInput> & { operationId: string }
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [previous] = await tx
      .select()
      .from(productStockMapping)
      .where(eq(productStockMapping.operationId, input.operationId));
    if (
      previous &&
      (previous.productId !== input.productId ||
        previous.itemId !== input.itemId ||
        !new Exact(previous.quantityPerUnit).eq(input.quantityPerUnit))
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "La operación ya se utilizó con otra asignación",
      });
    }
    const result = await preview(tx, input);
    if (
      result.mapping?.operationId === input.operationId &&
      result.mapping.itemId === input.itemId &&
      new Exact(result.mapping.quantityPerUnit).eq(input.quantityPerUnit)
    ) {
      return result.mapping;
    }
    if (!result.canActivate) {
      throw new TRPCError({
        code: "CONFLICT",
        message: result.blockers.join("; "),
      });
    }
    const [created] = await tx
      .insert(productStockMapping)
      .values({
        ...input,
        quantityPerUnit: quantityString(new Exact(input.quantityPerUnit)),
      })
      .returning();
    if (!created) {
      throw new Error("Mapping insert returned no row");
    }
    await tx
      .update(product)
      .set({ inventoryPolicy: "direct_stock" })
      .where(eq(product.id, input.productId));
    return created;
  });
}
