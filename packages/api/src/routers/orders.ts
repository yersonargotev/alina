import { db } from "@alina/db";
import {
  modifierGroup,
  order,
  orderItem,
  orderItemModifier,
  product,
  storeTable,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, gte, lt, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure, router } from "../index";
import { emitNotification } from "../lib/notification-service";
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

/** Shared zod schema for order item input with optional modifiers */
const orderItemInput = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1),
  notes: z.string().optional(),
  modifiers: z.array(z.object({ modifierId: z.string().uuid() })).optional(),
});

type ModifierGroupWithModifiers = Awaited<
  ReturnType<
    typeof db.query.modifierGroup.findMany<{ with: { modifiers: true } }>
  >
>[number];

type ModifierRow = ModifierGroupWithModifiers["modifiers"][number];

/** Fetch modifier groups + modifiers and build lookup maps for a set of product IDs. */
async function fetchModifierLookups(productIds: string[]) {
  const groups = await db.query.modifierGroup.findMany({
    where: sql`${modifierGroup.productId} IN (${sql.join(
      productIds.map((id) => sql`${id}`),
      sql`, `
    )})`,
    with: { modifiers: true },
  });

  const groupsByProduct = new Map<string, ModifierGroupWithModifiers[]>();
  for (const g of groups) {
    const existing = groupsByProduct.get(g.productId) ?? [];
    existing.push(g);
    groupsByProduct.set(g.productId, existing);
  }

  const modifierMap = new Map<string, ModifierRow>();
  for (const g of groups) {
    for (const m of g.modifiers) {
      modifierMap.set(m.id, m);
    }
  }

  return { groups, groupsByProduct, modifierMap };
}

/** Validate that each selected modifier exists, belongs to the product, and is available. */
function validateSelectedModifiers(
  selectedIds: string[],
  productId: string,
  productName: string,
  modifierMap: Map<string, ModifierRow>,
  groups: ModifierGroupWithModifiers[]
) {
  for (const modId of selectedIds) {
    const mod = modifierMap.get(modId);
    if (!mod) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Modificador ${modId} no encontrado`,
      });
    }
    const parentGroup = groups.find((g) => g.id === mod.groupId);
    if (!parentGroup || parentGroup.productId !== productId) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Modificador '${mod.name}' no pertenece al producto '${productName}'`,
      });
    }
    if (!mod.isAvailable) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Modificador '${mod.name}' no está disponible`,
      });
    }
  }
}

/** Validate min/max selection constraints per active group. */
function validateGroupConstraints(
  selectedIds: string[],
  productGroups: ModifierGroupWithModifiers[],
  modifierMap: Map<string, ModifierRow>
) {
  for (const group of productGroups) {
    if (!group.isActive) {
      continue;
    }
    const count = selectedIds.filter((id) => {
      const mod = modifierMap.get(id);
      return mod && mod.groupId === group.id;
    }).length;

    if (count < group.minSelect) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Grupo '${group.name}' requiere al menos ${group.minSelect} selección(es)`,
      });
    }

    if (count > group.maxSelect) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Grupo '${group.name}' permite máximo ${group.maxSelect} selección(es)`,
      });
    }
  }
}

/**
 * Validate modifiers for a list of items against their product's modifier groups.
 * Returns computed unit prices (product.price + sum of modifier deltas).
 */
async function validateModifiersAndComputePrices(
  items: Array<{
    productId: string;
    modifiers?: Array<{ modifierId: string }>;
  }>,
  productMap: Map<string, typeof product.$inferSelect>
) {
  const productIds = [...new Set(items.map((i) => i.productId))];
  const { groups, groupsByProduct, modifierMap } =
    await fetchModifierLookups(productIds);

  const itemPrices: number[] = [];
  for (const item of items) {
    const p = productMap.get(item.productId);
    if (!p) {
      continue;
    }

    const productGroups = groupsByProduct.get(item.productId) ?? [];
    const selectedIds = (item.modifiers ?? []).map((m) => m.modifierId);

    validateSelectedModifiers(
      selectedIds,
      item.productId,
      p.name,
      modifierMap,
      groups
    );
    validateGroupConstraints(selectedIds, productGroups, modifierMap);

    const modifierTotal = selectedIds.reduce((sum, modId) => {
      const mod = modifierMap.get(modId);
      return sum + (mod?.priceDelta ?? 0);
    }, 0);

    itemPrices.push(p.price + modifierTotal);
  }

  return { itemPrices, modifierMap };
}

/**
 * Insert orderItemModifier snapshot rows and decrement stock within a transaction.
 */
async function insertModifiersAndDecrementStock(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  inputItems: Array<{
    productId: string;
    quantity: number;
    modifiers?: Array<{ modifierId: string }>;
  }>,
  orderItems: Array<{ id: string }>,
  modifierMap: Map<string, { id: string; name: string; priceDelta: number }>,
  productMap: Map<string, typeof product.$inferSelect>
) {
  // Insert order item modifiers (snapshot name + priceDelta)
  const modifierInserts: Array<{
    orderItemId: string;
    modifierId: string;
    name: string;
    priceDelta: number;
  }> = [];

  for (let i = 0; i < inputItems.length; i++) {
    const item = inputItems[i];
    const oItem = orderItems[i];
    for (const sel of item.modifiers ?? []) {
      const mod = modifierMap.get(sel.modifierId);
      if (mod) {
        modifierInserts.push({
          orderItemId: oItem.id,
          modifierId: mod.id,
          name: mod.name,
          priceDelta: mod.priceDelta,
        });
      }
    }
  }

  if (modifierInserts.length > 0) {
    await tx.insert(orderItemModifier).values(modifierInserts);
  }

  // Decrement stock for each product (skip if stockCount is null = unlimited)
  for (const item of inputItems) {
    const p = productMap.get(item.productId);
    if (!p || p.stockCount === null) {
      continue;
    }

    const result = await tx
      .update(product)
      .set({
        stockCount: sql`${product.stockCount} - ${item.quantity}`,
      })
      .where(
        and(
          eq(product.id, item.productId),
          gte(product.stockCount, item.quantity)
        )
      )
      .returning({ id: product.id, stockCount: product.stockCount });

    if (result.length === 0) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Producto '${p.name}' no tiene suficiente stock`,
      });
    }

    // Auto-set isAvailable = false when stock reaches 0
    if (result[0].stockCount === 0) {
      await tx
        .update(product)
        .set({ isAvailable: false })
        .where(eq(product.id, item.productId));
    }
  }
}

function getTableLabel(table?: {
  label?: string | null;
  number?: number | null;
}) {
  if (table?.label) {
    return table.label;
  }

  if (table?.number !== undefined && table.number !== null) {
    return `Mesa ${table.number}`;
  }

  return "Mesa";
}

export const ordersRouter = router({
  // ─── Queries ─────────────────────────────────────────────────

  /** Active orders (not paid or cancelled) */
  getActive: anyRoleProcedure.query(async () => {
    return await db.query.order.findMany({
      where: notInArray(order.status, ["paid", "cancelled"]),
      with: {
        items: {
          with: { product: true, modifiers: true },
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
            with: { product: true, modifiers: true },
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
            with: { product: true, modifiers: true },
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
            with: { product: true, modifiers: true },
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

      // Validate modifiers and compute unit prices
      const { itemPrices, modifierMap } =
        await validateModifiersAndComputePrices(input.items, productMap);

      // Create order and items in a transaction
      const result = await db.transaction(async (tx) => {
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
            input.items.map((item, idx) => ({
              orderId: newOrder.id,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: itemPrices[idx],
              notes: item.notes,
            }))
          )
          .returning();

        // Insert modifier snapshots and decrement stock
        await insertModifiersAndDecrementStock(
          tx,
          input.items,
          orderItems,
          modifierMap,
          productMap
        );

        return { ...newOrder, items: orderItems };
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

  /** Add items to a pending order */
  addItems: meseraProcedure
    .input(
      z.object({
        orderId: z.string().uuid(),
        items: z.array(orderItemInput).min(1),
      })
    )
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

      // Validate modifiers and compute unit prices
      const { itemPrices, modifierMap } =
        await validateModifiersAndComputePrices(input.items, productMap);

      const newItems = await db.transaction(async (tx) => {
        const items = await tx
          .insert(orderItem)
          .values(
            input.items.map((item, idx) => ({
              orderId: input.orderId,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: itemPrices[idx],
              notes: item.notes,
            }))
          )
          .returning();

        // Insert modifier snapshots and decrement stock
        await insertModifiersAndDecrementStock(
          tx,
          input.items,
          items,
          modifierMap,
          productMap
        );

        return items;
      });

      // Fire-and-forget: notify cocina + admin about items added
      // Load table context for notification message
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
      let orderTransitioned: "in_progress" | "ready" | null = null;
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

        // Validate item transition
        validateItemTransition(item.status, input.status, ctx.userRole);

        // Update item status
        const [updated] = await tx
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
          orderTransitioned = "in_progress";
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
            orderTransitioned = "ready";
          }
        }

        return updated;
      });

      // Fire-and-forget: notify about order transitions
      if (orderTransitioned && orderId) {
        const orderWithTable = await db.query.order.findFirst({
          where: eq(order.id, orderId),
          with: { table: true },
        });

        if (orderWithTable) {
          emitNotification({
            event:
              orderTransitioned === "in_progress"
                ? "order_in_progress"
                : "order_ready",
            orderId,
            actorUserId: ctx.session.user.id,
            orderContext: {
              tableLabel: getTableLabel(orderWithTable.table),
              waitressId,
            },
          }).catch(console.error);
        }
      }

      return updatedItem;
    }),

  /** Mark order as delivered (mesera) */
  markDelivered: meseraProcedure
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

      validateOrderTransition(existingOrder.status, "delivered", ctx.userRole);

      const [updated] = await db
        .update(order)
        .set({ status: "delivered" })
        .where(eq(order.id, input.orderId))
        .returning();

      // Fire-and-forget: notify caja + admin about delivery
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

        validateOrderTransition(existingOrder.status, "paid", ctx.userRole);

        // Calculate total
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

      validateOrderTransition(existingOrder.status, "cancelled", userRole);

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
});
