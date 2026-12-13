import { db } from "@alina/db";
import { order, orderItem, product } from "@alina/db/schema";
import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";

import { cajaProcedure } from "../../middleware/rbac";

// ── Shared Zod Schemas ────────────────────────────────────────────────────

/** Validates that dateFrom <= dateTo and range <= 90 days */
const validateDateRange = (
  dateFrom: string,
  dateTo: string,
  ctx: z.core.$RefinementCtx
) => {
  const from = new Date(dateFrom);
  const to = new Date(dateTo);
  const diffMs = to.getTime() - from.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);

  if (from > to) {
    ctx.addIssue({
      code: "custom",
      input: dateFrom,
      message: "dateFrom debe ser anterior o igual a dateTo",
      path: ["dateFrom"],
    });
  }

  if (diffDays > 90) {
    ctx.addIssue({
      code: "custom",
      input: dateTo,
      message: "El rango de fechas no puede exceder 90 días",
      path: ["dateTo"],
    });
  }
};

export const reportFiltersSchema = z
  .object({
    dateFrom: z.string().date(),
    dateTo: z.string().date(),
    categoryId: z.string().uuid().optional(),
    paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]).optional(),
  })
  .superRefine((data, ctx) => {
    validateDateRange(data.dateFrom, data.dateTo, ctx);
  });

const periodSchema = z
  .object({
    dateFrom: z.string().date(),
    dateTo: z.string().date(),
  })
  .superRefine((data, ctx) => {
    validateDateRange(data.dateFrom, data.dateTo, ctx);
  });

export const comparativeInputSchema = z
  .object({
    periodA: periodSchema,
    periodB: periodSchema,
  })
  .superRefine((data, ctx) => {
    const aFrom = new Date(data.periodA.dateFrom);
    const aTo = new Date(data.periodA.dateTo);
    const bFrom = new Date(data.periodB.dateFrom);
    const bTo = new Date(data.periodB.dateTo);

    // Overlap: A starts before B ends AND B starts before A ends
    const overlaps = aFrom <= bTo && bFrom <= aTo;
    if (overlaps) {
      ctx.addIssue({
        code: "custom",
        input: data.periodB,
        message: "Los períodos no pueden solaparse",
        path: ["periodB"],
      });
    }
  });

// ── Types ─────────────────────────────────────────────────────────────────

export interface TopProduct {
  categoryName: string;
  productId: string;
  productName: string;
  totalQuantity: number;
  totalRevenue: number;
}

export interface HourlyRevenue {
  hour: number;
  orderCount: number;
  totalRevenue: number;
}

export interface ComparativePeriod {
  avgTicket: number;
  byPaymentMethod: Record<string, number>;
  orderCount: number;
  topProduct: string;
  totalRevenue: number;
}

export interface ComparativeResponse {
  periodA: ComparativePeriod;
  periodB: ComparativePeriod;
}

// ── Helper functions ──────────────────────────────────────────────────────

const buildPaidOrderConditions = (
  dateFrom: string,
  dateTo: string,
  paymentMethod?: string
) => {
  const dayStart = new Date(`${dateFrom}T00:00:00`);
  const dayEnd = new Date(`${dateTo}T23:59:59.999`);

  const conditions = [
    eq(order.status, "paid"),
    gte(order.createdAt, dayStart),
    lt(order.createdAt, dayEnd),
  ];

  if (paymentMethod) {
    conditions.push(eq(order.paymentMethod, paymentMethod));
  }

  return { dayStart, dayEnd, conditions };
};

const getPeriodSummary = async (
  dateFrom: string,
  dateTo: string
): Promise<ComparativePeriod> => {
  const { conditions } = buildPaidOrderConditions(dateFrom, dateTo);
  const dayStart = new Date(`${dateFrom}T00:00:00`);
  const dayEnd = new Date(`${dateTo}T23:59:59.999`);

  const paidOrders = await db.query.order.findMany({
    where: and(...conditions),
    with: { items: { where: isNull(orderItem.removedAt) } },
  });

  let totalRevenue = 0;
  const byPaymentMethod: Record<string, number> = {
    efectivo: 0,
    tarjeta: 0,
    transferencia: 0,
  };

  for (const o of paidOrders) {
    const orderTotal =
      o.totalAmount ??
      o.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    totalRevenue += orderTotal;

    const { paymentMethod } = o;
    if (paymentMethod && paymentMethod in byPaymentMethod) {
      byPaymentMethod[paymentMethod] =
        (byPaymentMethod[paymentMethod] ?? 0) + 1;
    }
  }

  // Top product query for this period
  const topProductRows = await db
    .select({
      productId: orderItem.productId,
      productName: product.name,
      totalQuantity: sql<number>`cast(sum(${orderItem.quantity}) as int)`,
    })
    .from(orderItem)
    .innerJoin(order, eq(orderItem.orderId, order.id))
    .innerJoin(product, eq(orderItem.productId, product.id))
    .where(
      and(
        eq(order.status, "paid"),
        isNull(orderItem.removedAt),
        gte(order.createdAt, dayStart),
        lt(order.createdAt, dayEnd)
      )
    )
    .groupBy(orderItem.productId, product.name)
    .orderBy(sql`sum(${orderItem.quantity}) desc`)
    .limit(1);

  const topProduct = topProductRows[0]?.productName ?? "—";
  const orderCount = paidOrders.length;
  const avgTicket = orderCount > 0 ? Math.round(totalRevenue / orderCount) : 0;

  return {
    totalRevenue,
    orderCount,
    avgTicket,
    topProduct,
    byPaymentMethod,
  };
};

// ── Queries ───────────────────────────────────────────────────────────────

export const reportQueries = {
  /** Top 10 products by quantity sold in a date range */
  getTopProducts: cajaProcedure
    .input(reportFiltersSchema)
    .query(async ({ input }): Promise<TopProduct[]> => {
      const dayStart = new Date(`${input.dateFrom}T00:00:00`);
      const dayEnd = new Date(`${input.dateTo}T23:59:59.999`);

      const orderConditions = [
        eq(order.status, "paid"),
        gte(order.createdAt, dayStart),
        lt(order.createdAt, dayEnd),
      ];

      if (input.paymentMethod) {
        orderConditions.push(eq(order.paymentMethod, input.paymentMethod));
      }

      // Build the query with optional category filter
      const rows = await db
        .select({
          productId: orderItem.productId,
          productName: product.name,
          categoryName: sql<string>`(
            select c.name from category c where c.id = ${product.categoryId}
          )`,
          totalQuantity: sql<number>`cast(sum(${orderItem.quantity}) as int)`,
          totalRevenue: sql<number>`cast(sum(${orderItem.quantity} * ${orderItem.unitPrice}) as int)`,
        })
        .from(orderItem)
        .innerJoin(order, eq(orderItem.orderId, order.id))
        .innerJoin(product, eq(orderItem.productId, product.id))
        .where(
          and(
            ...orderConditions,
            isNull(orderItem.removedAt),
            ...(input.categoryId
              ? [eq(product.categoryId, input.categoryId)]
              : [])
          )
        )
        .groupBy(orderItem.productId, product.name, product.categoryId)
        .orderBy(sql`sum(${orderItem.quantity}) desc`)
        .limit(10);

      return rows.map((row) => ({
        productId: row.productId,
        productName: row.productName,
        categoryName: row.categoryName,
        totalQuantity: row.totalQuantity,
        totalRevenue: row.totalRevenue,
      }));
    }),

  /** Revenue distribution by hour of day (0-23) */
  getRevenueByHour: cajaProcedure
    .input(
      z
        .object({
          dateFrom: z.string().date(),
          dateTo: z.string().date(),
          categoryId: z.string().uuid().optional(),
        })
        .superRefine((data, ctx) => {
          validateDateRange(data.dateFrom, data.dateTo, ctx);
        })
    )
    .query(async ({ input }): Promise<HourlyRevenue[]> => {
      const dayStart = new Date(`${input.dateFrom}T00:00:00`);
      const dayEnd = new Date(`${input.dateTo}T23:59:59.999`);

      // When filtering by category, join through orderItem + product
      const rows: {
        hour: number;
        orderCount: number;
        totalRevenue: number;
      }[] = input.categoryId
        ? await db
            .select({
              hour: sql<number>`cast(extract(hour from ${order.createdAt}) as int)`,
              orderCount: sql<number>`cast(count(distinct ${order.id}) as int)`,
              totalRevenue: sql<number>`cast(sum(${orderItem.quantity} * ${orderItem.unitPrice}) as int)`,
            })
            .from(order)
            .innerJoin(orderItem, eq(orderItem.orderId, order.id))
            .innerJoin(product, eq(orderItem.productId, product.id))
            .where(
              and(
                eq(order.status, "paid"),
                gte(order.createdAt, dayStart),
                lt(order.createdAt, dayEnd),
                isNull(orderItem.removedAt),
                eq(product.categoryId, input.categoryId)
              )
            )
            .groupBy(sql`extract(hour from ${order.createdAt})`)
            .orderBy(sql`extract(hour from ${order.createdAt})`)
        : await db
            .select({
              hour: sql<number>`cast(extract(hour from ${order.createdAt}) as int)`,
              orderCount: sql<number>`cast(count(${order.id}) as int)`,
              totalRevenue: sql<number>`cast(coalesce(sum(${order.totalAmount}), 0) as int)`,
            })
            .from(order)
            .where(
              and(
                eq(order.status, "paid"),
                gte(order.createdAt, dayStart),
                lt(order.createdAt, dayEnd)
              )
            )
            .groupBy(sql`extract(hour from ${order.createdAt})`)
            .orderBy(sql`extract(hour from ${order.createdAt})`);

      // Build complete 24-hour array, filling missing hours with 0
      const byHour = new Map<
        number,
        { orderCount: number; totalRevenue: number }
      >(
        rows.map((r) => [
          r.hour,
          { orderCount: r.orderCount, totalRevenue: r.totalRevenue },
        ])
      );

      return Array.from({ length: 24 }, (_, hour) => ({
        hour,
        orderCount: byHour.get(hour)?.orderCount ?? 0,
        totalRevenue: byHour.get(hour)?.totalRevenue ?? 0,
      }));
    }),

  /** Compare two non-overlapping periods */
  getComparativeSummary: cajaProcedure
    .input(comparativeInputSchema)
    .query(async ({ input }): Promise<ComparativeResponse> => {
      const [periodA, periodB] = await Promise.all([
        getPeriodSummary(input.periodA.dateFrom, input.periodA.dateTo),
        getPeriodSummary(input.periodB.dateFrom, input.periodB.dateTo),
      ]);

      return { periodA, periodB };
    }),
};
