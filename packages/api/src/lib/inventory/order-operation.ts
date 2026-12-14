import { db } from "@alina/db";
import { orderOperation, product, productStockMapping } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";

import type { InventoryTransaction } from "./stock-item";

const line = z.object({
  id: z.string(),
  orderId: z.string(),
  productId: z.string(),
  quantity: z.number(),
  unitPrice: z.number(),
  currency: z.string(),
  productName: z.string().nullable(),
  productDescription: z.string().nullable(),
  fulfillmentMode: z.enum(["kitchen_required", "ready_to_serve"]),
  preparationStatus: z.enum(["pending", "preparing", "ready"]),
  deliveryStatus: z.enum(["pending", "delivered"]),
  notes: z.string().nullable(),
  createdAt: z.coerce.date(),
  removedAt: z.coerce.date().nullable(),
});
export const createdSnapshot = z.object({
  id: z.string(),
  tableId: z.string(),
  kind: z.enum(["table", "encargo"]).default("table"),
  status: z.enum([
    "pending",
    "in_progress",
    "partially_ready",
    "ready",
    "partially_delivered",
    "delivered",
    "paid",
    "cancelled",
  ]),
  waitressId: z.string(),
  cashierId: z.string().nullable(),
  paymentMethod: z.string().nullable(),
  paidAt: z.coerce.date().nullable(),
  notes: z.string().nullable(),
  totalAmount: z.number().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  items: z.array(line),
});
export const addedSnapshot = z.array(line);

export async function previousOrderOperation(
  id: string | undefined,
  input: unknown,
  reader: Pick<InventoryTransaction, "select"> = db
) {
  if (!id) {
    return null;
  }
  const [existing] = await reader
    .select()
    .from(orderOperation)
    .where(eq(orderOperation.id, id));
  if (!existing) {
    return null;
  }
  if (existing.payload !== JSON.stringify(input)) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Operación con otros datos",
    });
  }
  return existing.result;
}

export const deliveredOrderSnapshot = createdSnapshot.omit({ items: true });
export const deliveredItemsSnapshot = z.object({
  items: addedSnapshot,
  derivedStatus: createdSnapshot.shape.status,
});

// Looks up a retried operation inside the caller's write transaction, so no other
// writer can record the same id between this lookup and recordOrderOperation.
export async function beginOrderOperation(
  tx: InventoryTransaction,
  id: string | undefined,
  input: unknown
) {
  return await previousOrderOperation(id, input, tx);
}

export async function requireOrderOperation(
  tx: InventoryTransaction,
  id: string | undefined,
  productIds: string[]
) {
  if (id || !productIds.length) {
    return;
  }
  const [mapping] = await tx
    .select()
    .from(productStockMapping)
    .where(inArray(productStockMapping.productId, productIds))
    .limit(1);
  const offerings = await tx
    .select({ inventoryPolicy: product.inventoryPolicy })
    .from(product)
    .where(inArray(product.id, productIds));
  if (mapping || offerings.some((row) => row.inventoryPolicy === "recipe")) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Se requiere operationId para inventario activado",
    });
  }
}

export async function recordOrderOperation(
  tx: InventoryTransaction,
  id: string | undefined,
  input: unknown,
  result: unknown
) {
  if (id) {
    await tx
      .insert(orderOperation)
      .values({ id, payload: JSON.stringify(input), result });
  }
}
