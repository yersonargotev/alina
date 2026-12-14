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
type ShiftReader = Pick<typeof db, "query">;

const paidOrdersSince = (reader: ShiftReader, since: Date) =>
  reader.query.order.findMany({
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

const encargoPaymentsForShift = (reader: ShiftReader, shiftId: string) =>
  reader.query.encargoPayment.findMany({
    where: eq(encargoPayment.cashShiftId, shiftId),
  });

export const cashShiftsRouter = router({
  /** Open a new shift. Only one shift may be open at a time. */
  open: cajaProcedure
    .meta({ changes: ["cash_shift"] })
    .input(openShiftInput)
    .mutation(
      async ({ ctx, input }) =>
        // The write transaction serializes concurrent opens (ADR 0006).
        await db.transaction(async (tx) => {
          const existing = await tx.query.cashShift.findFirst({
            where: eq(cashShift.status, "open"),
          });

          if (existing) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Ya hay un turno de caja abierto",
            });
          }

          const [created] = await tx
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
        })
    ),

  /** Current open shift with a live payment summary, or null. */
  getCurrent: cajaProcedure.query(async () => {
    const shift = await db.query.cashShift.findFirst({
      where: eq(cashShift.status, "open"),
      with: { openedBy: true },
    });

    if (!shift) {
      return null;
    }

    // One batch, so table orders and encargo payments agree
    const [paidOrders, encargoEvents] = await db.batch([
      paidOrdersSince(db, shift.openedAt),
      encargoPaymentsForShift(db, shift.id),
    ]);
    const summary = summarizeShiftPayments(
      paidOrders,
      shift.openingCash,
      encargoEvents
    );

    return { shift, summary };
  }),

  /** Close the open shift with the counted cash (conteo). */
  close: cajaProcedure
    .meta({ changes: ["cash_shift"] })
    .input(closeShiftInput)
    .mutation(
      async ({ ctx, input }) =>
        // The write transaction keeps the snapshot and the close atomic.
        await db.transaction(async (tx) => {
          const shift = await tx.query.cashShift.findFirst({
            where: eq(cashShift.status, "open"),
          });

          if (!shift) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "No hay un turno de caja abierto",
            });
          }

          const summary = summarizeShiftPayments(
            await paidOrdersSince(tx, shift.openedAt),
            shift.openingCash,
            await encargoPaymentsForShift(tx, shift.id)
          );
          const { difference, kind } = describeDifference(
            input.closingCash,
            summary.expectedCash
          );

          const [closed] = await tx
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
        })
    ),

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
