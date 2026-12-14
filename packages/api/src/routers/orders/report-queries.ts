import { db } from "@alina/db";
import { order, orderItem, product } from "@alina/db/schema";
import { storeHour } from "@alina/db/store-time";
import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";

import { bogotaPeriodBounds } from "../../lib/inventory/report-math";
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

/** Paid orders created within the inclusive store-day range (America/Bogota) */
const buildPaidOrderConditions = (
  dateFrom: string,
  dateTo: string,
  paymentMethod?: string
) => {
  const { start, endExclusive } = bogotaPeriodBounds(dateFrom, dateTo);

  const conditions = [
    eq(order.status, "paid"),
    gte(order.createdAt, start),
    lt(order.createdAt, endExclusive),
  ];

  if (paymentMethod) {
    conditions.push(eq(order.paymentMethod, paymentMethod));
  }

  return conditions;
};

interface TimedRevenue {
  createdAt: Date;
  orderId: string;
  revenue: number;
}

const HOURS_PER_DAY = 24;

/** Buckets revenue by store hour, counting each order once per hour */
const revenueByStoreHour = (rows: TimedRevenue[]): HourlyRevenue[] => {
  const buckets = Array.from({ length: HOURS_PER_DAY }, () => ({
    orderIds: new Set<string>(),
    totalRevenue: 0,
  }));

  for (const row of rows) {
    const bucket = buckets[storeHour(row.createdAt)];
    if (bucket) {
      bucket.orderIds.add(row.orderId);
      bucket.totalRevenue += row.revenue;
    }
  }

  return buckets.map((bucket, hour) => ({
    hour,
    orderCount: bucket.orderIds.size,
    totalRevenue: bucket.totalRevenue,
  }));
};

/** A period's paid orders and its best-selling product */
const periodQueries = (dateFrom: string, dateTo: string) => {
  const conditions = buildPaidOrderConditions(dateFrom, dateTo);
  return [
    db.query.order.findMany({
      where: and(...conditions),
      with: { items: { where: isNull(orderItem.removedAt) } },
    }),
    db
      .select({
        productId: orderItem.productId,
        productName: product.name,
        totalQuantity: sql<number>`cast(sum(${orderItem.quantity}) as int)`,
      })
      .from(orderItem)
      .innerJoin(order, eq(orderItem.orderId, order.id))
      .innerJoin(product, eq(orderItem.productId, product.id))
      .where(and(...conditions, isNull(orderItem.removedAt)))
      .groupBy(orderItem.productId, product.name)
      .orderBy(sql`sum(${orderItem.quantity}) desc`)
      .limit(1),
  ] as const;
};

const summarizePeriod = (
  paidOrders: Awaited<ReturnType<typeof periodQueries>[0]>,
  topProductRows: Awaited<ReturnType<typeof periodQueries>[1]>
): ComparativePeriod => {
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
      const orderConditions = buildPaidOrderConditions(
        input.dateFrom,
        input.dateTo,
        input.paymentMethod
      );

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
      const conditions = buildPaidOrderConditions(input.dateFrom, input.dateTo);

      // Bucketed in JS: SQL hour extraction differs between databases and
      // would read UTC rather than the store's clock.
      // When filtering by category, revenue comes from that category's lines.
      const rows: TimedRevenue[] = input.categoryId
        ? await db
            .select({
              orderId: order.id,
              createdAt: order.createdAt,
              revenue: sql<number>`cast(${orderItem.quantity} * ${orderItem.unitPrice} as int)`,
            })
            .from(order)
            .innerJoin(orderItem, eq(orderItem.orderId, order.id))
            .innerJoin(product, eq(orderItem.productId, product.id))
            .where(
              and(
                ...conditions,
                isNull(orderItem.removedAt),
                eq(product.categoryId, input.categoryId)
              )
            )
        : await db
            .select({
              orderId: order.id,
              createdAt: order.createdAt,
              revenue: sql<number>`cast(coalesce(${order.totalAmount}, 0) as int)`,
            })
            .from(order)
            .where(and(...conditions));

      return revenueByStoreHour(rows);
    }),

  /** Compare two non-overlapping periods */
  getComparativeSummary: cajaProcedure
    .input(comparativeInputSchema)
    .query(async ({ input }): Promise<ComparativeResponse> => {
      // One batch, so both periods are compared at the same moment
      const [ordersA, topA, ordersB, topB] = await db.batch([
        ...periodQueries(input.periodA.dateFrom, input.periodA.dateTo),
        ...periodQueries(input.periodB.dateFrom, input.periodB.dateTo),
      ]);
      const periodA = summarizePeriod(ordersA, topA);
      const periodB = summarizePeriod(ordersB, topB);

      return { periodA, periodB };
    }),
};
