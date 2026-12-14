import { db } from "@alina/db";
import { category } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { adminProcedure, anyRoleProcedure } from "../middleware/rbac";

export const categoriesRouter = router({
  /** List all categories ordered by sortOrder */
  list: anyRoleProcedure.query(
    async () =>
      await db.query.category.findMany({
        orderBy: (cat, { asc }) => [asc(cat.sortOrder)],
      })
  ),

  /** Create a new category (admin only) */
  create: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        name: z.string().min(1).max(50),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const [created] = await db
        .insert(category)
        .values({
          name: input.name,
          color: input.color,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();

      return created;
    }),

  /** Update a category (admin only) */
  update: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        id: z.string().uuid(),
        name: z.string().min(1).max(50).optional(),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        isActive: z.boolean().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { id, ...fields } = input;

      const existing = await db.query.category.findFirst({
        where: eq(category.id, id),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Categoría no encontrada",
        });
      }

      const [updated] = await db
        .update(category)
        .set(fields)
        .where(eq(category.id, id))
        .returning();

      return updated;
    }),

  /** Reorder categories (admin only) */
  reorder: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.array(
        z.object({
          id: z.string().uuid(),
          sortOrder: z.number().int().min(0),
        })
      )
    )
    .mutation(async ({ input }) => {
      await db.transaction(async (tx) => {
        for (const item of input) {
          await tx
            .update(category)
            .set({ sortOrder: item.sortOrder })
            .where(eq(category.id, item.id));
        }
      });
    }),
});
