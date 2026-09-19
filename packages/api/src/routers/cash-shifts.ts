import { db } from "@alina/db";
import { cashShift, encargoPayment, order } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, isNull, or } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { describeDifference, summarizeShiftPayments } from "../lib/cash-shift";
import { cajaProcedure } from "../middleware/rbac";

const centsSchema = z.number().int().min(0).max(999_999_999);

const openShiftInput = z.object({
  openingCash: centsSchema.default(0),
  notes: z.string().trim().max(500).optional(),
});

const closeShiftInput = z.object({
  closingCash: centsSchema,
  notes: z.string().trim().max(500).optional(),
});

/**
 * Paid table orders whose payment belongs to a shift opened at `since`.
 * Prefers paidAt; falls back to updatedAt for rows paid before the
 * paid_at column existed (backfilled by migration 0005).
 * Encargo collections are attributed separately via cash_shift_id.
 */
async function paidOrdersSince(since: Date) {
  return await db.query.order.findMany({
    where: and(
      eq(order.status, "paid"),
      eq(order.kind, "table"),
      or(
        gte(order.paidAt, since),
        and(isNull(order.paidAt), gte(order.updatedAt, since))
      )
    ),
    with: { items: true },
  });
}

async function encargoPaymentsForShift(shiftId: string) {
  return await db.query.encargoPayment.findMany({
    where: eq(encargoPayment.cashShiftId, shiftId),
  });
}

async function shiftSummary(shift: {
  id: string;
  openedAt: Date;
  openingCash: number;
}) {
  const [paidOrders, encargoEvents] = await Promise.all([
    paidOrdersSince(shift.openedAt),
    encargoPaymentsForShift(shift.id),
  ]);
  return summarizeShiftPayments(paidOrders, shift.openingCash, encargoEvents);
}

export const cashShiftsRouter = router({
  /** Open a new shift. Only one shift may be open at a time. */
  open: cajaProcedure.input(openShiftInput).mutation(async ({ ctx, input }) => {
    const existing = await db.query.cashShift.findFirst({
      where: eq(cashShift.status, "open"),
    });

    if (existing) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Ya hay un turno de caja abierto",
      });
    }

    const [created] = await db
      .insert(cashShift)
      .values({
        status: "open",
        openedById: ctx.session.user.id,
        openingCash: input.openingCash,
        notes: input.notes,
      })
      .returning();

    if (!created) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "No se pudo abrir el turno",
      });
    }

    return created;
  }),

  /** Current open shift with a live payment summary, or null. */
  getCurrent: cajaProcedure.query(async () => {
    const shift = await db.query.cashShift.findFirst({
      where: eq(cashShift.status, "open"),
      with: { openedBy: true },
    });

    if (!shift) {
      return null;
    }

    const summary = await shiftSummary(shift);

    return { shift, summary };
  }),

  /** Close the open shift with the counted cash (conteo). */
  close: cajaProcedure
    .input(closeShiftInput)
    .mutation(async ({ ctx, input }) => {
      const shift = await db.query.cashShift.findFirst({
        where: eq(cashShift.status, "open"),
      });

      if (!shift) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "No hay un turno de caja abierto",
        });
      }

      const summary = await shiftSummary(shift);
      const { difference, kind } = describeDifference(
        input.closingCash,
        summary.expectedCash
      );

      const [closed] = await db
        .update(cashShift)
        .set({
          status: "closed",
          closedAt: new Date(),
          closedById: ctx.session.user.id,
          expectedCash: summary.expectedCash,
          closingCash: input.closingCash,
          cashSales: summary.cashSales,
          cardSales: summary.cardSales,
          transferSales: summary.transferSales,
          otherSales: summary.otherSales,
          orderCount: summary.orderCount,
          notes: input.notes ?? shift.notes,
        })
        .where(eq(cashShift.id, shift.id))
        .returning();

      if (!closed) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "No se pudo cerrar el turno",
        });
      }

      return { shift: closed, summary, difference, kind };
    }),

  /** Closed shifts, newest first, with their counted difference. */
  getHistory: cajaProcedure
    .input(z.object({ limit: z.number().int().min(1).max(100).default(20) }))
    .query(async ({ input }) => {
      const shifts = await db.query.cashShift.findMany({
        where: eq(cashShift.status, "closed"),
        with: { openedBy: true, closedBy: true },
        orderBy: [desc(cashShift.closedAt)],
        limit: input.limit,
      });

      return shifts.map((shift) => {
        const expected = shift.expectedCash ?? 0;
        const counted = shift.closingCash ?? 0;
        const { difference, kind } = describeDifference(counted, expected);
        return { shift, difference, kind };
      });
    }),
});
