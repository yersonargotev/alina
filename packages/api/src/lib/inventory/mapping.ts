import { db } from "@alina/db";
import {
  order,
  orderItem,
  product,
  productStockMapping,
  stockItem,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { Exact, quantityInput, quantityString } from "./decimal";
import type { InventoryTransaction } from "./operations";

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
  const unresolved = await tx
    .select({ orderId: order.id })
    .from(orderItem)
    .innerJoin(order, eq(order.id, orderItem.orderId))
    .where(
      and(
        eq(orderItem.productId, input.productId),
        isNull(orderItem.removedAt),
        notInArray(order.status, ["paid", "cancelled"])
      )
    )
    .limit(1);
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
      "Resuelve los pedidos abiertos del producto antes de activar inventario"
    );
  }
  return {
    canActivate: blockers.length === 0,
    blockers,
    mapping: mapping ?? null,
    legacyStockCount: target.stockCount,
    isAvailable: target.isAvailable,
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
