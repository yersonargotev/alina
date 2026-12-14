import { db } from "@alina/db";
import {
  order,
  orderItem,
  orderItemRecipe,
  product,
  productStockMapping,
  stockReservation,
  storeSettings,
  storeTable,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure } from "../../index";
import {
  addedSnapshot,
  beginOrderOperation,
  createdSnapshot,
  deliveredItemsSnapshot,
  deliveredOrderSnapshot,
  previousOrderOperation,
  recordOrderOperation,
  requireOrderOperation,
} from "../../lib/inventory/order-operation";
import {
  cancelRecipeOrderItems,
  completeRecipePreparation,
  ensureRecipeOutput,
  startRecipePreparation,
} from "../../lib/inventory/recipe-service";
import { usesLegacyProductCounter } from "../../lib/inventory/recipes";
import {
  consumeOrderItems,
  lockOrder,
  lockProducts,
  reserveOrderItems,
} from "../../lib/inventory/reservations";
import {
  preparedDispositionInput,
  productionLotInput,
} from "../../lib/inventory/validation";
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
  deliveryProcedure,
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

function rejectEncargoTableHandover(kind: string) {
  if (kind === "encargo") {
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "La entrega del encargo se completa en el flujo de encargos. El despacho no prueba el pago ni la recepción.",
    });
  }
}

/** Fetch and validate products from a list of item inputs. */
async function fetchAndValidateProducts(
  items: { productId: string }[],
  reader: Pick<typeof db, "query"> = db
) {
  const productIds = items.map((i) => i.productId);
  const products = await reader.query.product.findMany({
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
        operationId: z.string().uuid().optional(),
        tableId: z.string().uuid(),
        items: z.array(orderItemInput).min(1),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const previous = await previousOrderOperation(input.operationId, input);
      if (previous) {
        return createdSnapshot.parse(previous);
      }
      let tableLabel: string | undefined;
      // Create order and items in a transaction
      const result = await db.transaction(async (tx) => {
        const retry = await beginOrderOperation(tx, input.operationId, input);
        if (retry) {
          return createdSnapshot.parse(retry);
        }
        // Verify table exists and is active
        const table = await tx.query.storeTable.findFirst({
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

        const productMap = await fetchAndValidateProducts(input.items, tx);

        // Validate modifiers and compute unit prices
        const { itemPrices, modifierMap } =
          await validateModifiersAndComputePrices(input.items, productMap, tx);

        tableLabel = getTableLabel(table);
        const currentProducts = await lockProducts(
          tx,
          input.items.map((item) => item.productId)
        );
        if (currentProducts.some((p) => !p.isAvailable)) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Producto deshabilitado",
          });
        }
        await requireOrderOperation(
          tx,
          input.operationId,
          input.items.map((item) => item.productId)
        );
        const rows = await tx
          .insert(order)
          .values({
            tableId: input.tableId,
            waitressId: ctx.session.user.id,
            notes: input.notes,
          })
          .returning();
        const [newOrder] = rows;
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
            productName: p?.name,
            productDescription: p?.description,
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
        ctx.events.changed("order", "order_item");
        ctx.events.order({
          type: "order.created",
          orderId: newOrder.id,
          waitressId: newOrder.waitressId,
        });

        const stockChanged = await insertModifiersAndDecrementStock(
          tx,
          input.items,
          orderItems,
          modifierMap,
          productMap
        );
        if (stockChanged) {
          ctx.events.changed("product");
        }

        await reserveOrderItems(
          tx,
          orderItems.map((item, index) => ({
            id: item.id,
            productId: item.productId,
            quantity: item.quantity,
            modifierIds: (input.items[index]?.modifiers ?? []).map(
              (modifier) => modifier.modifierId
            ),
          })),
          ctx.session.user.id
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
          ctx.events.order({
            type: "order.status_changed",
            orderId: newOrder.id,
            from: newOrder.status,
            to: derivedStatus,
            waitressId: newOrder.waitressId,
          });
        }

        await recordOrderOperation(tx, input.operationId, input, {
          ...newOrder,
          status: derivedStatus,
          items: orderItems,
        });
        return { ...newOrder, status: derivedStatus, items: orderItems };
      });

      // A failed notification never fails the order: notify cocina + admin about new order
      if (tableLabel) {
        await emitNotification({
          event: "order_created",
          orderId: result.id,
          actorUserId: ctx.session.user.id,
          orderContext: {
            tableLabel,
            waitressId: ctx.session.user.id,
          },
        }).catch(console.error);
      }

      return result;
    }),

  /** Add items to an active order (pending, in_progress, or ready) */
  addItems: protectedProcedure
    .input(
      z.object({
        operationId: z.string().uuid().optional(),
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

      const previous = await previousOrderOperation(input.operationId, input);
      if (previous) {
        return addedSnapshot.parse(previous);
      }
      const newItems = await db.transaction(async (tx) => {
        const retry = await beginOrderOperation(tx, input.operationId, input);
        if (retry) {
          return addedSnapshot.parse(retry);
        }
        const locked = await lockOrder(tx, input.orderId);
        if (!canEditOrder(locked.status)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Solo se pueden agregar ítems a órdenes activas",
          });
        }
        const productMap = await fetchAndValidateProducts(input.items, tx);
        const { itemPrices, modifierMap } =
          await validateModifiersAndComputePrices(input.items, productMap, tx);
        const currentProducts = await lockProducts(
          tx,
          input.items.map((item) => item.productId)
        );
        if (currentProducts.some((p) => !p.isAvailable)) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Producto deshabilitado",
          });
        }
        await requireOrderOperation(
          tx,
          input.operationId,
          input.items.map((item) => item.productId)
        );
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
            productName: p?.name,
            productDescription: p?.description,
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
        ctx.events.changed("order_item");
        ctx.events.order({
          type: "order.items_added",
          orderId: input.orderId,
          waitressId: locked.waitressId,
        });

        const stockChanged = await insertModifiersAndDecrementStock(
          tx,
          input.items,
          items,
          modifierMap,
          productMap
        );
        if (stockChanged) {
          ctx.events.changed("product");
        }

        await reserveOrderItems(
          tx,
          items.map((item, index) => ({
            id: item.id,
            productId: item.productId,
            quantity: item.quantity,
            modifierIds: (input.items[index]?.modifiers ?? []).map(
              (modifier) => modifier.modifierId
            ),
          })),
          ctx.session.user.id
        );
        const allItems = await tx.query.orderItem.findMany({
          where: and(
            eq(orderItem.orderId, input.orderId),
            isNull(orderItem.removedAt)
          ),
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
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: input.orderId,
          from: locked.status,
          to: derivedStatus,
          waitressId: locked.waitressId,
        });

        await recordOrderOperation(tx, input.operationId, input, items);
        return items;
      });

      // A failed notification never fails the order: notify cocina + admin about items added
      const orderWithTable = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { table: true },
      });

      if (orderWithTable) {
        await emitNotification({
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

      if (item.removedAt) {
        return;
      }

      if (!canEditOrder(item.order.status)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Solo se pueden eliminar ítems de órdenes activas",
        });
      }

      if (
        item.fulfillmentMode !== "ready_to_serve" &&
        item.preparationStatus !== "pending" &&
        userRole === "mesera"
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No puedes eliminar un ítem que ya está en preparación",
        });
      }

      // Check that there's more than one item
      const itemCount = await db
        .select({ count: sql<number>`count(*)` })
        .from(orderItem)
        .where(
          and(eq(orderItem.orderId, item.orderId), isNull(orderItem.removedAt))
        );

      if (Number(itemCount[0]?.count) <= 1) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "No se puede eliminar el último ítem. Cancele la orden en su lugar.",
        });
      }

      await db.transaction(async (tx) => {
        const locked = await lockOrder(tx, item.orderId);
        const current = await tx.query.orderItem.findFirst({
          where: and(eq(orderItem.id, item.id), isNull(orderItem.removedAt)),
        });
        if (!current) {
          return;
        }
        if (!canEditOrder(locked.status)) {
          throw new TRPCError({ code: "CONFLICT", message: "Orden no activa" });
        }
        const [consumed] = await tx
          .select()
          .from(stockReservation)
          .where(
            and(
              eq(stockReservation.orderItemId, item.id),
              eq(stockReservation.status, "consumed")
            )
          );
        if (consumed) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "El inventario ya fue entregado",
          });
        }
        if (current.deliveryStatus === "delivered") {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Ítem ya entregado",
          });
        }
        const remaining = await tx
          .select()
          .from(orderItem)
          .where(
            and(
              eq(orderItem.orderId, item.orderId),
              isNull(orderItem.removedAt)
            )
          );
        if (remaining.length <= 1) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Cancela la orden para retirar el último ítem",
          });
        }
        if (
          current.fulfillmentMode !== "ready_to_serve" &&
          current.preparationStatus !== "pending" &&
          userRole === "mesera"
        ) {
          throw new TRPCError({ code: "FORBIDDEN" });
        }
        await lockProducts(tx, [item.productId]);
        const [mapping] = await tx
          .select()
          .from(productStockMapping)
          .where(eq(productStockMapping.productId, item.productId));
        const [offering] = await tx
          .select()
          .from(product)
          .where(eq(product.id, item.productId));
        await cancelRecipeOrderItems(
          tx,
          [current],
          ctx.session.user.id,
          "Order line removed"
        );
        await tx
          .update(orderItem)
          .set({ removedAt: new Date() })
          .where(eq(orderItem.id, input.orderItemId));
        ctx.events.changed("order_item");

        if (
          !mapping &&
          usesLegacyProductCounter(offering?.inventoryPolicy, false) &&
          (item.preparationStatus === "preparing" ||
            item.preparationStatus === "ready")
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
          ctx.events.changed("product");
        }

        const remainingItems = await tx.query.orderItem.findMany({
          where: and(
            eq(orderItem.orderId, item.orderId),
            isNull(orderItem.removedAt)
          ),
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
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: item.orderId,
          from: locked.status,
          to: derivedStatus,
          waitressId: locked.waitressId,
        });
      });
    }),

  updateItemStatus: cocinaProcedure
    .input(
      z.object({
        itemId: z.string().uuid(),
        status: z.enum(["preparing", "ready"]),
        operationId: z.string().uuid().optional(),
        outputQuantity: z.string().optional(),
        lots: z.array(productionLotInput).max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      let previousOrderStatus = "";
      let orderId = "";
      let waitressId = "";

      const updatedItem = await db.transaction(async (tx) => {
        const reference = await tx.query.orderItem.findFirst({
          where: eq(orderItem.id, input.itemId),
        });
        if (!reference) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        const locked = await lockOrder(tx, reference.orderId);
        if (!canEditOrder(locked.status)) {
          throw new TRPCError({ code: "CONFLICT", message: "Orden no activa" });
        }
        const item = await tx.query.orderItem.findFirst({
          where: and(
            eq(orderItem.id, input.itemId),
            isNull(orderItem.removedAt)
          ),
          with: { order: true },
        });

        if (!item) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Ítem no encontrado",
          });
        }

        ({ orderId } = item);
        ({ waitressId } = item.order);
        previousOrderStatus = item.order.status;

        if (item.preparationStatus === input.status) {
          return { ...item, derivedStatus: locked.status };
        }

        validateItemPreparationTransition(
          item.preparationStatus,
          input.status,
          item.fulfillmentMode,
          ctx.userRole
        );

        const operationId = input.operationId ?? crypto.randomUUID();
        if (input.status === "preparing") {
          await startRecipePreparation(
            tx,
            item,
            ctx.session.user.id,
            operationId
          );
        }
        if (input.status === "ready") {
          await completeRecipePreparation(
            tx,
            item,
            ctx.session.user.id,
            operationId,
            input.outputQuantity,
            input.lots
          );
        }

        const [updated] = await tx
          .update(orderItem)
          .set({ preparationStatus: input.status })
          .where(eq(orderItem.id, input.itemId))
          .returning();
        ctx.events.changed("order_item");

        const allItems = await tx.query.orderItem.findMany({
          where: and(
            eq(orderItem.orderId, item.orderId),
            isNull(orderItem.removedAt)
          ),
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
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: item.orderId,
          from: locked.status,
          to: derivedStatus,
          waitressId: locked.waitressId,
        });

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
            await emitNotification({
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

  markDelivered: meseraProcedure
    .input(
      z.object({
        operationId: z.string().uuid().optional(),
        orderId: z.string().uuid(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const previous = await previousOrderOperation(input.operationId, input);
      if (previous) {
        return deliveredOrderSnapshot.parse(previous);
      }
      let notificationContext:
        | { tableLabel: string; waitressId: string }
        | undefined;
      const updated = await db.transaction(async (tx) => {
        const retry = await beginOrderOperation(tx, input.operationId, input);
        if (retry) {
          return deliveredOrderSnapshot.parse(retry);
        }
        const locked = await lockOrder(tx, input.orderId);
        rejectEncargoTableHandover(locked.kind);
        const existingOrder = await tx.query.order.findFirst({
          where: eq(order.id, input.orderId),
          with: { table: true, items: { where: isNull(orderItem.removedAt) } },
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

        notificationContext = {
          tableLabel: getTableLabel(existingOrder.table),
          waitressId: existingOrder.waitressId,
        };
        if (!canEditOrder(locked.status)) {
          throw new TRPCError({ code: "CONFLICT", message: "Orden no activa" });
        }
        await requireOrderOperation(
          tx,
          input.operationId,
          existingOrder.items
            .filter((item) => deliverableIds.includes(item.id))
            .map((item) => item.productId)
        );
        const deliverableItems = existingOrder.items.filter((item) =>
          deliverableIds.includes(item.id)
        );
        for (const line of deliverableItems) {
          await ensureRecipeOutput(
            tx,
            line,
            ctx.session.user.id,
            crypto.randomUUID()
          );
        }
        await consumeOrderItems(tx, deliverableIds, ctx.session.user.id);
        await tx
          .update(orderItem)
          .set({ deliveryStatus: "delivered" })
          .where(inArray(orderItem.id, deliverableIds));
        ctx.events.changed("order_item");

        const allItems = await tx.query.orderItem.findMany({
          where: and(
            eq(orderItem.orderId, input.orderId),
            isNull(orderItem.removedAt)
          ),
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

        if (!result) {
          throw new Error("Updated order missing");
        }
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: input.orderId,
          from: locked.status,
          to: derivedStatus,
          waitressId: locked.waitressId,
        });
        await recordOrderOperation(tx, input.operationId, input, result);
        return result;
      });

      if (notificationContext) {
        await emitNotification({
          event: "order_delivered",
          orderId: input.orderId,
          actorUserId: ctx.session.user.id,
          orderContext: notificationContext,
        }).catch(console.error);
      }

      return updated;
    }),

  markItemsDelivered: deliveryProcedure
    .input(
      z.object({
        operationId: z.string().uuid().optional(),
        orderId: z.string().uuid(),
        itemIds: z.array(z.string().uuid()).min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const previous = await previousOrderOperation(input.operationId, input);
      if (previous) {
        return deliveredItemsSnapshot.parse(previous).items;
      }
      const { userRole } = ctx;

      const settingRow = await db.query.storeSettings.findFirst({
        where: eq(storeSettings.key, "caja_can_manage_orders"),
      });
      const cajaCanManageOrders = settingRow?.value === true;

      let notificationContext:
        | { tableLabel: string; waitressId: string }
        | undefined;
      const result = await db.transaction(async (tx) => {
        const retry = await beginOrderOperation(tx, input.operationId, input);
        if (retry) {
          return deliveredItemsSnapshot.parse(retry);
        }
        const locked = await lockOrder(tx, input.orderId);
        rejectEncargoTableHandover(locked.kind);
        const existingOrder = await tx.query.order.findFirst({
          where: eq(order.id, input.orderId),
          with: { table: true, items: { where: isNull(orderItem.removedAt) } },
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
            userRole,
            cajaCanManageOrders
          );
        }

        notificationContext = {
          tableLabel: getTableLabel(existingOrder.table),
          waitressId: existingOrder.waitressId,
        };
        if (!canEditOrder(locked.status) && locked.status !== "delivered") {
          throw new TRPCError({ code: "CONFLICT", message: "Orden no activa" });
        }
        await requireOrderOperation(
          tx,
          input.operationId,
          targetItems.map((item) => item.productId)
        );
        for (const line of targetItems) {
          await ensureRecipeOutput(
            tx,
            line,
            ctx.session.user.id,
            crypto.randomUUID()
          );
        }
        await consumeOrderItems(tx, input.itemIds, ctx.session.user.id);
        await tx
          .update(orderItem)
          .set({ deliveryStatus: "delivered" })
          .where(inArray(orderItem.id, input.itemIds));
        ctx.events.changed("order_item");

        const allItems = await tx.query.orderItem.findMany({
          where: and(
            eq(orderItem.orderId, input.orderId),
            isNull(orderItem.removedAt)
          ),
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
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: input.orderId,
          from: locked.status,
          to: derivedStatus,
          waitressId: locked.waitressId,
        });

        const response = {
          items: allItems.filter((item) => input.itemIds.includes(item.id)),
          derivedStatus,
        };
        await recordOrderOperation(tx, input.operationId, input, response);
        return response;
      });

      if (
        notificationContext &&
        (result.derivedStatus === "partially_delivered" ||
          result.derivedStatus === "delivered")
      ) {
        const event =
          result.derivedStatus === "delivered"
            ? "order_delivered"
            : "order_partially_delivered";
        await emitNotification({
          event,
          orderId: input.orderId,
          actorUserId: ctx.session.user.id,
          orderContext: notificationContext,
        }).catch(console.error);
      }

      return result.items.filter((i) => input.itemIds.includes(i.id));
    }),

  unmarkItemsDelivered: deliveryProcedure
    .input(
      z.object({
        orderId: z.string().uuid(),
        itemIds: z.array(z.string().uuid()).min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { userRole } = ctx;

      const settingRow = await db.query.storeSettings.findFirst({
        where: eq(storeSettings.key, "caja_can_manage_orders"),
      });
      const cajaCanManageOrders = settingRow?.value === true;

      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { items: { where: isNull(orderItem.removedAt) } },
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
          userRole,
          cajaCanManageOrders
        );
      }

      const result = await db.transaction(async (tx) => {
        const locked = await lockOrder(tx, input.orderId);
        rejectEncargoTableHandover(locked.kind);
        if (locked.status === "cancelled" || locked.status === "paid") {
          throw new TRPCError({ code: "CONFLICT", message: "Orden cerrada" });
        }
        const current = await tx
          .select()
          .from(orderItem)
          .where(
            and(
              inArray(orderItem.id, input.itemIds),
              isNull(orderItem.removedAt)
            )
          );
        if (current.length !== new Set(input.itemIds).size) {
          throw new TRPCError({ code: "CONFLICT", message: "Ítem retirado" });
        }
        for (const line of current) {
          validateItemDeliveryTransition(
            line.deliveryStatus,
            "pending",
            line.preparationStatus,
            userRole,
            cajaCanManageOrders
          );
        }

        await tx
          .update(orderItem)
          .set({ deliveryStatus: "pending" })
          .where(inArray(orderItem.id, input.itemIds));
        ctx.events.changed("order_item");

        const allItems = await tx.query.orderItem.findMany({
          where: and(
            eq(orderItem.orderId, input.orderId),
            isNull(orderItem.removedAt)
          ),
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
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: input.orderId,
          from: locked.status,
          to: derivedStatus,
          waitressId: locked.waitressId,
        });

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
        const locked = await lockOrder(tx, input.orderId);
        if (locked.kind === "encargo") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Registre el cobro del encargo en el flujo de encargos",
          });
        }
        if (locked.status === "paid") {
          return locked;
        }
        if (locked.status === "cancelled") {
          throw new TRPCError({ code: "CONFLICT", message: "Orden cancelada" });
        }

        const existingOrder = await tx.query.order.findFirst({
          where: eq(order.id, input.orderId),
          with: { items: { where: isNull(orderItem.removedAt) } },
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
            paidAt: new Date(),
          })
          .where(eq(order.id, input.orderId))
          .returning();
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: input.orderId,
          from: locked.status,
          to: "paid",
          waitressId: locked.waitressId,
        });

        return result;
      });

      // A failed notification never fails the order: notify mesera + admin about payment
      const orderWithTable = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
        with: { table: true },
      });

      if (orderWithTable) {
        await emitNotification({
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
    .input(
      z.object({
        orderId: z.string().uuid(),
        preparedDisposition: z.array(preparedDispositionInput).optional(),
      })
    )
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

      const updated = await db.transaction(async (tx) => {
        const locked = await lockOrder(tx, input.orderId);
        if (
          locked.status === "cancelled" &&
          (userRole === "admin" || userRole === "mesera")
        ) {
          return locked;
        }
        const items = await tx
          .select()
          .from(orderItem)
          .where(
            and(
              eq(orderItem.orderId, input.orderId),
              isNull(orderItem.removedAt)
            )
          );
        const mappings = await tx
          .select()
          .from(productStockMapping)
          .where(
            inArray(
              productStockMapping.productId,
              items.map((item) => item.productId)
            )
          );
        const recipeBindings =
          items.length > 0
            ? await tx
                .select()
                .from(orderItemRecipe)
                .where(
                  inArray(
                    orderItemRecipe.orderItemId,
                    items.map((item) => item.id)
                  )
                )
            : [];
        const trackedReady =
          locked.status === "ready" &&
          items.length > 0 &&
          items.every(
            (item) =>
              mappings.some(
                (mapping) => mapping.productId === item.productId
              ) || recipeBindings.some((row) => row.orderItemId === item.id)
          ) &&
          (userRole === "admin" || userRole === "mesera");
        if (!(canCancel(locked.status, userRole) || trackedReady)) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "No se puede cancelar esta orden",
          });
        }
        await cancelRecipeOrderItems(
          tx,
          items,
          ctx.session.user.id,
          "Order cancelled",
          input.preparedDisposition ?? []
        );
        const [result] = await tx
          .update(order)
          .set({ status: "cancelled" })
          .where(eq(order.id, input.orderId))
          .returning();
        ctx.events.changed("order");
        ctx.events.order({
          type: "order.status_changed",
          orderId: input.orderId,
          from: locked.status,
          to: "cancelled",
          waitressId: locked.waitressId,
        });
        return result;
      });

      // A failed notification never fails the order: notify cocina + admin about cancellation
      await emitNotification({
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
