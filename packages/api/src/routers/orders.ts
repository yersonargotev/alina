import { db } from "@pan-de-yuca/db";
import { order, orderItem, product, storeTable } from "@pan-de-yuca/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, gte, lt, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure, router } from "../index";
import {
  validateItemTransition,
  validateOrderTransition,
} from "../lib/order-state-machine";
import {
  anyRoleProcedure,
  cajaProcedure,
  cocinaProcedure,
  meseraProcedure,
} from "../middleware/rbac";

export const ordersRouter = router({
  // ─── Queries ─────────────────────────────────────────────────

  /** Active orders (not paid or cancelled) */
  getActive: anyRoleProcedure.query(async () => {
    return await db.query.order.findMany({
      where: notInArray(order.status, ["paid", "cancelled"]),
      with: {
        items: {
          with: { product: true },
        },
        table: true,
        waitress: true,
      },
      orderBy: (o, { desc }) => [desc(o.createdAt)],
    });
  }),

  /** Orders by table */
  getByTable: anyRoleProcedure
    .input(z.object({ tableId: z.string().uuid() }))
    .query(async ({ input }) => {
      return await db.query.order.findMany({
        where: and(
          eq(order.tableId, input.tableId),
          notInArray(order.status, ["paid", "cancelled"])
        ),
        with: {
          items: {
            with: { product: true },
          },
          table: true,
          waitress: true,
        },
        orderBy: (o, { desc }) => [desc(o.createdAt)],
      });
    }),

  /** Get single order by id */
  getById: anyRoleProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ input }) => {
      const found = await db.query.order.findFirst({
        where: eq(order.id, input.id),
        with: {
          items: {
            with: { product: true },
          },
          table: true,
          waitress: true,
          cashier: true,
        },
      });

      if (!found) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      return found;
    }),

  /** Order history (paid orders) for caja/admin */
  getHistory: cajaProcedure
    .input(
      z.object({
        date: z.string().date().optional(),
        cursor: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(100).default(20),
      })
    )
    .query(async ({ input }) => {
      const conditions = [eq(order.status, "paid")];

      if (input.date) {
        const dayStart = new Date(`${input.date}T00:00:00`);
        const dayEnd = new Date(`${input.date}T23:59:59.999`);
        conditions.push(gte(order.createdAt, dayStart));
        conditions.push(lt(order.createdAt, dayEnd));
      }

      if (input.cursor) {
        const cursorOrder = await db.query.order.findFirst({
          where: eq(order.id, input.cursor),
        });

        if (cursorOrder) {
          conditions.push(lt(order.createdAt, cursorOrder.createdAt));
        }
      }

      const items = await db.query.order.findMany({
        where: and(...conditions),
        with: {
          items: {
            with: { product: true },
          },
          table: true,
          waitress: true,
          cashier: true,
        },
        orderBy: (o, { desc }) => [desc(o.createdAt)],
        limit: input.limit + 1,
      });

      const hasMore = items.length > input.limit;
      const results = hasMore ? items.slice(0, input.limit) : items;

      return {
        items: results,
        nextCursor: hasMore ? results.at(-1)?.id : undefined,
      };
    }),

  /** Daily summary for caja/admin */
  getDailySummary: cajaProcedure
    .input(z.object({ date: z.string().date().optional() }))
    .query(async ({ input }) => {
      const targetDate = input.date ?? new Date().toISOString().split("T")[0];
      const dayStart = new Date(`${targetDate}T00:00:00`);
      const dayEnd = new Date(`${targetDate}T23:59:59.999`);

      const paidOrders = await db.query.order.findMany({
        where: and(
          eq(order.status, "paid"),
          gte(order.createdAt, dayStart),
          lt(order.createdAt, dayEnd)
        ),
        with: {
          items: true,
        },
      });

      let totalSales = 0;
      const byPaymentMethod: Record<string, number> = {
        efectivo: 0,
        tarjeta: 0,
        transferencia: 0,
      };

      for (const o of paidOrders) {
        const orderTotal =
          o.totalAmount ??
          o.items.reduce(
            (sum, item) => sum + item.unitPrice * item.quantity,
            0
          );
        totalSales += orderTotal;
      }

      return {
        date: targetDate,
        totalSales,
        orderCount: paidOrders.length,
        byPaymentMethod,
      };
    }),

  // ─── Mutations ───────────────────────────────────────────────

  /** Create a new order */
  create: meseraProcedure
    .input(
      z.object({
        tableId: z.string().uuid(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              quantity: z.number().int().min(1),
              notes: z.string().optional(),
            })
          )
          .min(1),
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

      // Fetch all products and verify availability
      const productIds = input.items.map((i) => i.productId);
      const products = await db.query.product.findMany({
        where: sql`${product.id} IN (${sql.join(
          productIds.map((id) => sql`${id}`),
          sql`, `
        )})`,
      });

      const productMap = new Map(products.map((p) => [p.id, p]));

      for (const item of input.items) {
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

      // Create order and items in a transaction
      return await db.transaction(async (tx) => {
        const [newOrder] = await tx
          .insert(order)
          .values({
            tableId: input.tableId,
            waitressId: ctx.session.user.id,
            notes: input.notes,
          })
          .returning();

        const orderItems = await tx
          .insert(orderItem)
          .values(
            input.items.map((item) => ({
              orderId: newOrder.id,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: productMap.get(item.productId)?.price ?? 0,
              notes: item.notes,
            }))
          )
          .returning();

        return { ...newOrder, items: orderItems };
      });
    }),

  /** Add items to a pending order */
  addItems: meseraProcedure
    .input(
      z.object({
        orderId: z.string().uuid(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              quantity: z.number().int().min(1),
              notes: z.string().optional(),
            })
          )
          .min(1),
      })
    )
    .mutation(async ({ input }) => {
      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
      });

      if (!existingOrder) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      if (existingOrder.status !== "pending") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Solo se pueden agregar ítems a órdenes en estado pendiente",
        });
      }

      // Verify products
      const productIds = input.items.map((i) => i.productId);
      const products = await db.query.product.findMany({
        where: sql`${product.id} IN (${sql.join(
          productIds.map((id) => sql`${id}`),
          sql`, `
        )})`,
      });

      const productMap = new Map(products.map((p) => [p.id, p]));

      for (const item of input.items) {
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

      const newItems = await db
        .insert(orderItem)
        .values(
          input.items.map((item) => ({
            orderId: input.orderId,
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: productMap.get(item.productId)?.price ?? 0,
            notes: item.notes,
          }))
        )
        .returning();

      return newItems;
    }),

  /** Remove an item from a pending order */
  removeItem: meseraProcedure
    .input(z.object({ orderItemId: z.string().uuid() }))
    .mutation(async ({ input }) => {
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

      if (item.order.status !== "pending") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Solo se pueden eliminar ítems de órdenes en estado pendiente",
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

      await db.delete(orderItem).where(eq(orderItem.id, input.orderItemId));
    }),

  /** Update item status (cocina) — handles auto-transitions for order */
  updateItemStatus: cocinaProcedure
    .input(
      z.object({
        itemId: z.string().uuid(),
        status: z.enum(["preparing", "ready"]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      return await db.transaction(async (tx) => {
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

        // Validate item transition
        validateItemTransition(item.status, input.status, ctx.userRole);

        // Update item status
        const [updatedItem] = await tx
          .update(orderItem)
          .set({ status: input.status })
          .where(eq(orderItem.id, input.itemId))
          .returning();

        // Auto-transition: if first item starts preparing, move order to in_progress
        if (input.status === "preparing" && item.order.status === "pending") {
          await tx
            .update(order)
            .set({ status: "in_progress" })
            .where(eq(order.id, item.orderId));
        }

        // Auto-transition: if all items are ready, move order to ready
        if (input.status === "ready") {
          const allItems = await tx.query.orderItem.findMany({
            where: eq(orderItem.orderId, item.orderId),
          });

          const allReady = allItems.every(
            (i) => i.id === input.itemId || i.status === "ready"
          );

          if (allReady) {
            await tx
              .update(order)
              .set({ status: "ready" })
              .where(eq(order.id, item.orderId));
          }
        }

        return updatedItem;
      });
    }),

  /** Mark order as delivered (mesera) */
  markDelivered: meseraProcedure
    .input(z.object({ orderId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
      });

      if (!existingOrder) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Orden no encontrada",
        });
      }

      validateOrderTransition(existingOrder.status, "delivered", ctx.userRole);

      const [updated] = await db
        .update(order)
        .set({ status: "delivered" })
        .where(eq(order.id, input.orderId))
        .returning();

      return updated;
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
      return await db.transaction(async (tx) => {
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

        validateOrderTransition(existingOrder.status, "paid", ctx.userRole);

        // Calculate total
        const totalAmount = existingOrder.items.reduce(
          (sum, item) => sum + item.unitPrice * item.quantity,
          0
        );

        const [updated] = await tx
          .update(order)
          .set({
            status: "paid",
            totalAmount,
            cashierId: ctx.session.user.id,
          })
          .where(eq(order.id, input.orderId))
          .returning();

        return updated;
      });
    }),

  /** Cancel an order */
  cancel: protectedProcedure
    .input(z.object({ orderId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const existingOrder = await db.query.order.findFirst({
        where: eq(order.id, input.orderId),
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

      validateOrderTransition(existingOrder.status, "cancelled", userRole);

      const [updated] = await db
        .update(order)
        .set({ status: "cancelled" })
        .where(eq(order.id, input.orderId))
        .returning();

      return updated;
    }),
});
