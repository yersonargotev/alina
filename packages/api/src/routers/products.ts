import { db } from "@pan-de-yuca/db";
import { category, product } from "@pan-de-yuca/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, type SQL } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { adminProcedure, anyRoleProcedure } from "../middleware/rbac";

export const productsRouter = router({
  /** List products with optional filters */
  list: anyRoleProcedure
    .input(
      z
        .object({
          categoryId: z.string().uuid().optional(),
          onlyAvailable: z.boolean().default(true),
        })
        .optional()
    )
    .query(async ({ input }) => {
      const conditions: SQL[] = [];

      if (input?.categoryId) {
        conditions.push(eq(product.categoryId, input.categoryId));
      }

      if (input?.onlyAvailable !== false) {
        conditions.push(eq(product.isAvailable, true));
      }

      return await db.query.product.findMany({
        where: conditions.length > 0 ? and(...conditions) : undefined,
        with: { category: true },
        orderBy: (p, { asc }) => [asc(p.sortOrder)],
      });
    }),

  /** Create a product (admin only) */
  create: adminProcedure
    .input(
      z.object({
        name: z.string().min(1).max(100),
        description: z.string().optional(),
        price: z.number().int().positive(),
        categoryId: z.string().uuid(),
        image: z.string().url().optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const cat = await db.query.category.findFirst({
        where: eq(category.id, input.categoryId),
      });

      if (!cat) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "La categoría especificada no existe",
        });
      }

      const [created] = await db
        .insert(product)
        .values({
          name: input.name,
          description: input.description,
          price: input.price,
          categoryId: input.categoryId,
          image: input.image,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();

      return created;
    }),

  /** Update a product (admin only) */
  update: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        name: z.string().min(1).max(100).optional(),
        description: z.string().optional(),
        price: z.number().int().positive().optional(),
        categoryId: z.string().uuid().optional(),
        image: z.string().url().optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { id, ...fields } = input;

      const existing = await db.query.product.findFirst({
        where: eq(product.id, id),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Producto no encontrado",
        });
      }

      if (fields.categoryId) {
        const cat = await db.query.category.findFirst({
          where: eq(category.id, fields.categoryId),
        });

        if (!cat) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "La categoría especificada no existe",
          });
        }
      }

      const [updated] = await db
        .update(product)
        .set(fields)
        .where(eq(product.id, id))
        .returning();

      return updated;
    }),

  /** Toggle product availability (admin only) */
  toggleAvailability: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ input }) => {
      const existing = await db.query.product.findFirst({
        where: eq(product.id, input.id),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Producto no encontrado",
        });
      }

      const [updated] = await db
        .update(product)
        .set({ isAvailable: !existing.isAvailable })
        .where(eq(product.id, input.id))
        .returning();

      return updated;
    }),
});
