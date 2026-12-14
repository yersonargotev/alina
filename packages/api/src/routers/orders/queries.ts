import { db } from "@alina/db";
import { encargoPayment, order, orderItem } from "@alina/db/schema";
import { businessDate } from "@alina/db/store-time";
import { TRPCError } from "@trpc/server";
import { and, eq, gte, isNull, lt, notInArray } from "drizzle-orm";
import { z } from "zod";

import { bogotaPeriodBounds } from "../../lib/inventory/report-math";
import { anyRoleProcedure, cajaProcedure } from "../../middleware/rbac";
import { withKitchenFacts } from "./kitchen-board";

// Preserve the existing nested product contract while exposing the recorded agreement.
function withAgreement<
  T extends {
    items: {
      productName: string | null;
      productDescription: string | null;
      unitPrice: number;
      modifiers: { priceDelta: number }[];
      product: { name: string; description: string | null; price: number };
    }[];
  },
>(value: T): T {
  return {
    ...value,
    items: value.items.map((item) => ({
      ...item,
      product: {
        ...item.product,
        name: item.productName ?? "Descripción histórica no registrada",
        description: item.productDescription,
        price:
          item.unitPrice -
          item.modifiers.reduce((sum, option) => sum + option.priceDelta, 0),
      },
    })),
  };
}

export const ordersQueries = {
  /** Active orders (not paid or cancelled) */
  getActive: anyRoleProcedure.query(
    async () =>
      await withKitchenFacts(
        (
          await db.query.order.findMany({
            where: and(
              notInArray(order.status, ["paid", "cancelled"]),
              eq(order.kind, "table")
            ),
            with: {
              items: {
                where: isNull(orderItem.removedAt),
                with: { product: true, modifiers: true },
              },
              table: true,
              waitress: true,
            },
            orderBy: (o, { desc }) => [desc(o.createdAt)],
          })
        ).map(withAgreement)
      )
  ),

  /** Orders by table */
  getByTable: anyRoleProcedure
    .input(z.object({ tableId: z.string().uuid() }))
    .query(
      async ({ input }) =>
        await withKitchenFacts(
          (
            await db.query.order.findMany({
              where: and(
                eq(order.tableId, input.tableId),
                notInArray(order.status, ["paid", "cancelled"])
              ),
              with: {
                items: {
                  where: isNull(orderItem.removedAt),
                  with: { product: true, modifiers: true },
                },
                table: true,
                waitress: true,
              },
              orderBy: (o, { desc }) => [desc(o.createdAt)],
            })
          ).map(withAgreement)
        )
    ),

  /** Get single order by id */
  getById: anyRoleProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ input }) => {
      const found = await db.query.order.findFirst({
        where: eq(order.id, input.id),
        with: {
          items: {
            where: isNull(orderItem.removedAt),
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

      return withAgreement(found);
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
        const { start, endExclusive } = bogotaPeriodBounds(
          input.date,
          input.date
        );
        conditions.push(
          gte(order.createdAt, start),
          lt(order.createdAt, endExclusive)
        );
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
            where: isNull(orderItem.removedAt),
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
        items: results.map(withAgreement),
        nextCursor: hasMore ? results.at(-1)?.id : undefined,
      };
    }),

  /** Daily summary for caja/admin */
  getDailySummary: cajaProcedure
    .input(z.object({ date: z.string().date().optional() }))
    .query(async ({ input }) => {
      const targetDate = input.date ?? businessDate();
      const { start: dayStart, endExclusive: dayEnd } = bogotaPeriodBounds(
        targetDate,
        targetDate
      );

      // One batch, so table sales and encargo payments describe the same moment
      const [paidOrders, encargoEvents] = await db.batch([
        db.query.order.findMany({
          where: and(
            eq(order.status, "paid"),
            eq(order.kind, "table"),
            gte(order.createdAt, dayStart),
            lt(order.createdAt, dayEnd)
          ),
          with: {
            items: true,
          },
        }),
        db.query.encargoPayment.findMany({
          where: and(
            gte(encargoPayment.occurredAt, dayStart),
            lt(encargoPayment.occurredAt, dayEnd)
          ),
        }),
      ]);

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

        const { paymentMethod } = o;
        if (paymentMethod && paymentMethod in byPaymentMethod) {
          byPaymentMethod[paymentMethod] =
            (byPaymentMethod[paymentMethod] ?? 0) + 1;
        }
      }

      for (const event of encargoEvents) {
        const signed = event.kind === "refund" ? -event.amount : event.amount;
        totalSales += signed;
        if (event.kind === "refund") {
          continue;
        }
        if (event.paymentMethod in byPaymentMethod) {
          byPaymentMethod[event.paymentMethod] =
            (byPaymentMethod[event.paymentMethod] ?? 0) + 1;
        }
      }

      return {
        date: targetDate,
        totalSales,
        orderCount: paidOrders.length,
        byPaymentMethod,
      };
    }),
};
