import { db } from "@alina/db";
import { orderOperation } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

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
  input: unknown
) {
  if (!id) {
    return null;
  }
  const [existing] = await db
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
