import { db } from "@alina/db";
import { order, orderItem, product, storeTable } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../index";
import { emitNotification } from "../../lib/notification-service";
import {
  canCancel,
  canEditOrder,
  canOrderBePaid,
  deriveOrderStatus,
  isItemReadyForDelivery,
  validateItemDeliveryTransition,
  validateItemPreparationTransition,
} from "../../lib/order-state-machine";
import {
  cajaProcedure,
  cocinaProcedure,
  meseraProcedure,
} from "../../middleware/rbac";
import {
  getTableLabel,
  insertModifiersAndDecrementStock,
  validateModifiersAndComputePrices,
} from "./helpers";

/** Shared zod schema for order item input with optional modifiers */
export const orderItemInput = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1),
  notes: z.string().optional(),
  modifiers: z.array(z.object({ modifierId: z.string().uuid() })).optional(),
});

/** Fetch and validate products from a list of item inputs. */
async function fetchAndValidateProducts(items: Array<{ productId: string }>) {
  const productIds = items.map((i) => i.productId);
  const products = await db.query.product.findMany({
    where: sql`${product.id} IN (${sql.join(
      productIds.map((id) => sql`${id}`),
      sql`, `
    )})`,
  });

  const productMap = new Map(products.map((p) => [p.id, p]));

  for (const item of items) {
    const p = productMap.get(item.productId);

    if (!p) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Producto ${item.productId} no encontrado`,
      });
    }

    if (!p.isAvailable) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Producto '${p.name}' no está disponible`,
      });
    }
  }

  return productMap;
}

export const ordersMutations = {
  /** Create a new order */
  create: meseraProcedure
    .input(
      z.object({
        tableId: z.string().uuid(),
        items: z.array(orderItemInput).min(1),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Verify table exists and is active
      const table = await db.query.storeTable.findFirst({
        where: and(
          eq(storeTable.id, input.tableId),
          eq(storeTable.isActive, true)
        ),
      });

      if (!table) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "La mesa no existe o no está activa",
        });
      }

      const productMap = await fetchAndValidateProducts(input.items);

      // Validate modifiers and compute unit prices
      const { itemPrices, modifierMap } =
        await validateModifiersAndComputePrices(input.items, productMap);

      // Create order and items in a transaction
      const result = await db.transaction(async (tx) => {
        const rows = await tx
          .insert(order)
          .values({
            tableId: input.tableId,
            waitressId: ctx.session.user.id,
            notes: input.notes,
          })
          .returning();
        const newOrder = rows[0];
        if (!newOrder) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Error al crear la orden",
          });
        }

        const itemValues = input.items.map((item, idx) => {
          const p = productMap.get(item.productId);
          const mode = p?.fulfillmentMode ?? "kitchen_required";
          const price = itemPrices[idx];
          if (price === undefined) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "Error al calcular precio del ítem",
            });
          }
          return {
            orderId: newOrder.id,
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: price,
            notes: item.notes,
            fulfillmentMode: mode,
            preparationStatus:
              mode === "ready_to_serve"
                ? ("ready" as const)
                : ("pending" as const),
            deliveryStatus: "pending" as const,
          };
        });

        const orderItems = await tx
          .insert(orderItem)
          .values(itemValues)
          .returning();

        await insertModifiersAndDecrementStock(
          tx,
          input.items,
          orderItems,
          modifierMap,
          productMap
        );

        const derivedStatus = deriveOrderStatus(
          orderItems.map((i) => ({
            fulfillmentMode: i.fulfillmentMode,
            preparationStatus: i.preparationStatus,
            deliveryStatus: i.deliveryStatus,
          }))
        );
        if (derivedStatus !== "pending") {
          await tx
            .update(order)
            .set({ status: derivedStatus })
            .where(eq(order.id, newOrder.id));
        }

        return { ...newOrder, status: derivedStatus, items: orderItems };
      });

      // Fire-and-forget: notify cocina + admin about new order
      emitNotification({
        event: "order_created",
        orderId: result.id,
        actorUserId: ctx.session.user.id,
        orderContext: {
          tableLabel: getTableLabel(table),
          waitressId: ctx.session.user.id,
        },
      }).catch(console.error);

      return result;
    }),

  /** Add items to an active order (pending, in_progress, or ready) */
  addItems: protectedProcedure
    .input(
      z.object({
        orderId: z.string().uuid(),
        items: z.array(orderItemInput).min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userRole = (ctx.session.user as { role?: string }).role as
        | "admin"
        | "mesera"
        | "cocina"
        | "caja";

      if (userRole !== "admin" && userRole !== "mesera") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No tienes permisos para agregar ítems",
        });
      }

      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
      });

      if (!existingOrder) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      if (!canEditOrder(existingOrder.status)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Solo se pueden agregar ítems a órdenes activas",
        });
      }

      const productMap = await fetchAndValidateProducts(input.items);

      // Validate modifiers and compute unit prices
      const { itemPrices, modifierMap } =
        await validateModifiersAndComputePrices(input.items, productMap);

      const newItems = await db.transaction(async (tx) => {
        const itemValues = input.items.map((item, idx) => {
          const p = productMap.get(item.productId);
          const mode = p?.fulfillmentMode ?? "kitchen_required";
          const price = itemPrices[idx];
          if (price === undefined) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "Error al calcular precio del ítem",
            });
          }
          return {
            orderId: input.orderId,
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: price,
            notes: item.notes,
            fulfillmentMode: mode,
            preparationStatus:
              mode === "ready_to_serve"
                ? ("ready" as const)
                : ("pending" as const),
            deliveryStatus: "pending" as const,
          };
        });

        const items = await tx.insert(orderItem).values(itemValues).returning();

        await insertModifiersAndDecrementStock(
          tx,
          input.items,
          items,
          modifierMap,
          productMap
        );

        const allItems = await tx.query.orderItem.findMany({
          where: eq(orderItem.orderId, input.orderId),
        });
        const derivedStatus = deriveOrderStatus(
          allItems.map((i) => ({
            fulfillmentMode: i.fulfillmentMode,
            preparationStatus: i.preparationStatus,
            deliveryStatus: i.deliveryStatus,
          }))
        );
        await tx
          .update(order)
          .set({ status: derivedStatus })
          .where(eq(order.id, input.orderId));

        return items;
      });

      // Fire-and-forget: notify cocina + admin about items added
      const orderWithTable = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { table: true },
      });

      if (orderWithTable) {
        emitNotification({
          event: "items_added",
          orderId: input.orderId,
          actorUserId: ctx.session.user.id,
          orderContext: {
            tableLabel: getTableLabel(orderWithTable.table),
            waitressId: orderWithTable.waitressId,
          },
        }).catch(console.error);
      }

      return newItems;
    }),

  /** Remove an item from an active order */
  removeItem: protectedProcedure
    .input(z.object({ orderItemId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const userRole = (ctx.session.user as { role?: string }).role as
        | "admin"
        | "mesera"
        | "cocina"
        | "caja";

      if (userRole !== "admin" && userRole !== "mesera") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No tienes permisos para eliminar ítems",
        });
      }

      const item = await db.query.orderItem.findFirst({
        where: eq(orderItem.id, input.orderItemId),
        with: { order: true },
      });

      if (!item) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Ítem no encontrado",
        });
      }

      if (!canEditOrder(item.order.status)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Solo se pueden eliminar ítems de órdenes activas",
        });
      }

      if (item.preparationStatus !== "pending" && userRole === "mesera") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No puedes eliminar un ítem que ya está en preparación",
        });
      }

      // Check that there's more than one item
      const itemCount = await db
        .select({ count: sql<number>`count(*)` })
        .from(orderItem)
        .where(eq(orderItem.orderId, item.orderId));

      if (Number(itemCount[0]?.count) <= 1) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "No se puede eliminar el último ítem. Cancele la orden en su lugar.",
        });
      }

      await db.transaction(async (tx) => {
        await tx.delete(orderItem).where(eq(orderItem.id, input.orderItemId));

        if (
          item.preparationStatus === "preparing" ||
          item.preparationStatus === "ready"
        ) {
          await tx
            .update(product)
            .set({ stockCount: sql`${product.stockCount} + ${item.quantity}` })
            .where(
              and(
                eq(product.id, item.productId),
                sql`${product.stockCount} IS NOT NULL`
              )
            );
        }

        const remainingItems = await tx.query.orderItem.findMany({
          where: eq(orderItem.orderId, item.orderId),
        });
        const derivedStatus = deriveOrderStatus(
          remainingItems.map((i) => ({
            fulfillmentMode: i.fulfillmentMode,
            preparationStatus: i.preparationStatus,
            deliveryStatus: i.deliveryStatus,
          }))
        );
        await tx
          .update(order)
          .set({ status: derivedStatus })
          .where(eq(order.id, item.orderId));
      });
    }),

  updateItemStatus: cocinaProcedure
    .input(
      z.object({
        itemId: z.string().uuid(),
        status: z.enum(["preparing", "ready"]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      let previousOrderStatus = "";
      let orderId = "";
      let waitressId = "";

      const updatedItem = await db.transaction(async (tx) => {
        const item = await tx.query.orderItem.findFirst({
          where: eq(orderItem.id, input.itemId),
          with: { order: true },
        });

        if (!item) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Ítem no encontrado",
          });
        }

        orderId = item.orderId;
        waitressId = item.order.waitressId;
        previousOrderStatus = item.order.status;

        validateItemPreparationTransition(
          item.preparationStatus,
          input.status,
          item.fulfillmentMode,
          ctx.userRole
        );

        const [updated] = await tx
          .update(orderItem)
          .set({ preparationStatus: input.status })
          .where(eq(orderItem.id, input.itemId))
          .returning();

        const allItems = await tx.query.orderItem.findMany({
          where: eq(orderItem.orderId, item.orderId),
        });
        const derivedStatus = deriveOrderStatus(
          allItems.map((i) => ({
            fulfillmentMode: i.fulfillmentMode,
            preparationStatus:
              i.id === input.itemId ? input.status : i.preparationStatus,
            deliveryStatus: i.deliveryStatus,
          }))
        );
        await tx
          .update(order)
          .set({ status: derivedStatus })
          .where(eq(order.id, item.orderId));

        return { ...updated, derivedStatus };
      });

      const { derivedStatus } = updatedItem;
      if (derivedStatus !== previousOrderStatus && orderId) {
        const orderWithTable = await db.query.order.findFirst({
          where: eq(order.id, orderId),
          with: { table: true },
        });

        if (orderWithTable) {
          let event: "order_in_progress" | "order_ready" | null = null;
          if (derivedStatus === "in_progress") {
            event = "order_in_progress";
          } else if (derivedStatus === "ready") {
            event = "order_ready";
          }

          if (event) {
            emitNotification({
              event,
              orderId,
              actorUserId: ctx.session.user.id,
              orderContext: {
                tableLabel: getTableLabel(orderWithTable.table),
                waitressId,
              },
            }).catch(console.error);
          }
        }
      }

      return updatedItem;
    }),

  markDelivered: protectedProcedure
    .input(z.object({ orderId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const userRole = (ctx.session.user as { role?: string }).role as
        | "admin"
        | "mesera"
        | "cocina"
        | "caja";

      if (userRole !== "admin" && userRole !== "mesera") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No tienes permisos para entregar órdenes",
        });
      }

      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { table: true, items: true },
      });

      if (!existingOrder) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      const deliverableIds = existingOrder.items
        .filter(
          (i) => isItemReadyForDelivery(i) && i.deliveryStatus === "pending"
        )
        .map((i) => i.id);

      if (deliverableIds.length === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "No hay ítems listos para entregar",
        });
      }

      const updated = await db.transaction(async (tx) => {
        await tx
          .update(orderItem)
          .set({ deliveryStatus: "delivered" })
          .where(inArray(orderItem.id, deliverableIds));

        const allItems = await tx.query.orderItem.findMany({
          where: eq(orderItem.orderId, input.orderId),
        });
        const derivedStatus = deriveOrderStatus(
          allItems.map((i) => ({
            fulfillmentMode: i.fulfillmentMode,
            preparationStatus: i.preparationStatus,
            deliveryStatus: i.deliveryStatus,
          }))
        );

        const [result] = await tx
          .update(order)
          .set({ status: derivedStatus })
          .where(eq(order.id, input.orderId))
          .returning();

        return result;
      });

      emitNotification({
        event: "order_delivered",
        orderId: input.orderId,
        actorUserId: ctx.session.user.id,
        orderContext: {
          tableLabel: getTableLabel(existingOrder.table),
          waitressId: existingOrder.waitressId,
        },
      }).catch(console.error);

      return updated;
    }),

  markItemsDelivered: protectedProcedure
    .input(
      z.object({
        orderId: z.string().uuid(),
        itemIds: z.array(z.string().uuid()).min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userRole = (ctx.session.user as { role?: string }).role as
        | "admin"
        | "mesera"
        | "cocina"
        | "caja";

      if (userRole !== "admin" && userRole !== "mesera") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No tienes permisos para entregar ítems",
        });
      }

      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { table: true, items: true },
      });

      if (!existingOrder) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      const orderItemIds = new Set(existingOrder.items.map((i) => i.id));
      for (const id of input.itemIds) {
        if (!orderItemIds.has(id)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Ítem ${id} no pertenece a esta orden`,
          });
        }
      }

      const targetItems = existingOrder.items.filter((i) =>
        input.itemIds.includes(i.id)
      );
      for (const item of targetItems) {
        validateItemDeliveryTransition(
          item.deliveryStatus,
          "delivered",
          item.preparationStatus,
          userRole
        );
      }

      const result = await db.transaction(async (tx) => {
        await tx
          .update(orderItem)
          .set({ deliveryStatus: "delivered" })
          .where(inArray(orderItem.id, input.itemIds));

        const allItems = await tx.query.orderItem.findMany({
          where: eq(orderItem.orderId, input.orderId),
        });
        const derivedStatus = deriveOrderStatus(
          allItems.map((i) => ({
            fulfillmentMode: i.fulfillmentMode,
            preparationStatus: i.preparationStatus,
            deliveryStatus: i.deliveryStatus,
          }))
        );

        await tx
          .update(order)
          .set({ status: derivedStatus })
          .where(eq(order.id, input.orderId));

        return { items: allItems, derivedStatus };
      });

      if (
        result.derivedStatus === "partially_delivered" ||
        result.derivedStatus === "delivered"
      ) {
        const event =
          result.derivedStatus === "delivered"
            ? "order_delivered"
            : "order_partially_delivered";
        emitNotification({
          event,
          orderId: input.orderId,
          actorUserId: ctx.session.user.id,
          orderContext: {
            tableLabel: getTableLabel(existingOrder.table),
            waitressId: existingOrder.waitressId,
          },
        }).catch(console.error);
      }

      return result.items.filter((i) => input.itemIds.includes(i.id));
    }),

  unmarkItemsDelivered: protectedProcedure
    .input(
      z.object({
        orderId: z.string().uuid(),
        itemIds: z.array(z.string().uuid()).min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const userRole = (ctx.session.user as { role?: string }).role as
        | "admin"
        | "mesera"
        | "cocina"
        | "caja";

      if (userRole !== "admin" && userRole !== "mesera") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No tienes permisos para revertir entrega de ítems",
        });
      }

      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { items: true },
      });

      if (!existingOrder) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      const orderItemIds = new Set(existingOrder.items.map((i) => i.id));
      for (const id of input.itemIds) {
        if (!orderItemIds.has(id)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Ítem ${id} no pertenece a esta orden`,
          });
        }
      }

      const targetItems = existingOrder.items.filter((i) =>
        input.itemIds.includes(i.id)
      );
      for (const item of targetItems) {
        validateItemDeliveryTransition(
          item.deliveryStatus,
          "pending",
          item.preparationStatus,
          userRole
        );
      }

      const result = await db.transaction(async (tx) => {
        await tx
          .update(orderItem)
          .set({ deliveryStatus: "pending" })
          .where(inArray(orderItem.id, input.itemIds));

        const allItems = await tx.query.orderItem.findMany({
          where: eq(orderItem.orderId, input.orderId),
        });
        const derivedStatus = deriveOrderStatus(
          allItems.map((i) => ({
            fulfillmentMode: i.fulfillmentMode,
            preparationStatus: i.preparationStatus,
            deliveryStatus: i.deliveryStatus,
          }))
        );

        await tx
          .update(order)
          .set({ status: derivedStatus })
          .where(eq(order.id, input.orderId));

        return allItems;
      });

      return result.filter((i) => input.itemIds.includes(i.id));
    }),

  /** Process payment (caja) */
  processPayment: cajaProcedure
    .input(
      z.object({
        orderId: z.string().uuid(),
        paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const updated = await db.transaction(async (tx) => {
        const existingOrder = await tx.query.order.findFirst({
          where: eq(order.id, input.orderId),
          with: { items: true },
        });

        if (!existingOrder) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Orden no encontrada",
          });
        }

        if (
          !canOrderBePaid(
            existingOrder.items.map((i) => ({
              fulfillmentMode: i.fulfillmentMode,
              preparationStatus: i.preparationStatus,
              deliveryStatus: i.deliveryStatus,
            }))
          )
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "No se puede cobrar un pedido con ítems no entregados",
          });
        }

        const totalAmount = existingOrder.items.reduce(
          (sum, item) => sum + item.unitPrice * item.quantity,
          0
        );

        const [result] = await tx
          .update(order)
          .set({
            status: "paid",
            totalAmount,
            cashierId: ctx.session.user.id,
            paymentMethod: input.paymentMethod,
          })
          .where(eq(order.id, input.orderId))
          .returning();

        return result;
      });

      // Fire-and-forget: notify mesera + admin about payment
      const orderWithTable = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { table: true },
      });

      if (orderWithTable) {
        emitNotification({
          event: "order_paid",
          orderId: input.orderId,
          actorUserId: ctx.session.user.id,
          orderContext: {
            tableLabel: getTableLabel(orderWithTable.table),
            waitressId: orderWithTable.waitressId,
          },
        }).catch(console.error);
      }

      return updated;
    }),

  /** Cancel an order */
  cancel: protectedProcedure
    .input(z.object({ orderId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { table: true },
      });

      if (!existingOrder) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      const userRole = (ctx.session.user as { role?: string }).role as
        | "admin"
        | "mesera"
        | "cocina"
        | "caja";

      if (!canCancel(existingOrder.status, userRole)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "No se puede cancelar esta orden en su estado actual",
        });
      }

      const [updated] = await db
        .update(order)
        .set({ status: "cancelled" })
        .where(eq(order.id, input.orderId))
        .returning();

      // Fire-and-forget: notify cocina + admin about cancellation
      emitNotification({
        event: "order_cancelled",
        orderId: input.orderId,
        actorUserId: ctx.session.user.id,
        orderContext: {
          tableLabel: getTableLabel(existingOrder.table),
          waitressId: existingOrder.waitressId,
        },
      }).catch(console.error);

      return updated;
    }),
};
