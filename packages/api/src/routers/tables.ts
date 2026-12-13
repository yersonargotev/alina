import { db } from "@alina/db";
import { order, orderItem, storeTable } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, isNull, notInArray } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { adminProcedure, anyRoleProcedure } from "../middleware/rbac";

export const tablesRouter = router({
  /** List all store tables */
  list: anyRoleProcedure.query(
    async () =>
      await db.query.storeTable.findMany({
        orderBy: (t, { asc }) => [asc(t.number)],
      })
  ),

  /** Get tables with their active orders */
  getWithActiveOrders: anyRoleProcedure.query(
    async () =>
      await db.query.storeTable.findMany({
        where: eq(storeTable.isActive, true),
        with: {
          orders: {
            where: notInArray(order.status, ["paid", "cancelled"]),
            with: {
              items: { where: isNull(orderItem.removedAt) },
            },
          },
        },
        orderBy: (t, { asc }) => [asc(t.number)],
      })
  ),

  /** Create a table (admin only) */
  create: adminProcedure
    .input(
      z.object({
        number: z.number().int().positive(),
        label: z.string().max(30).optional(),
        capacity: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const existing = await db.query.storeTable.findFirst({
        where: eq(storeTable.number, input.number),
      });

      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `Ya existe una mesa con el número ${input.number}`,
        });
      }

      const [created] = await db
        .insert(storeTable)
        .values({
          number: input.number,
          label: input.label,
          capacity: input.capacity,
        })
        .returning();

      return created;
    }),

  /** Update a table (admin only) */
  update: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        label: z.string().max(30).optional(),
        capacity: z.number().int().positive().optional(),
        isActive: z.boolean().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { id, ...fields } = input;

      const existing = await db.query.storeTable.findFirst({
        where: eq(storeTable.id, id),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Mesa no encontrada",
        });
      }

      const [updated] = await db
        .update(storeTable)
        .set(fields)
        .where(eq(storeTable.id, id))
        .returning();

      return updated;
    }),
});
