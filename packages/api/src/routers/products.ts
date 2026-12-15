import { db } from "@alina/db";
import {
  category,
  modifier,
  modifierGroup,
  product,
  productStockMapping,
  stockItem,
  stockLot,
  stockReservation,
} from "@alina/db/schema";
import { priceHistory } from "@alina/db/schema/price-history";
import { businessDate } from "@alina/db/store-time";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { projectBalances } from "../lib/inventory/balance";
import {
  cutoverIsFinalized,
  refuseLegacyStockWrite,
} from "../lib/inventory/cutover";
import { Exact } from "../lib/inventory/decimal";
import {
  projectOfferings,
  usesLegacyProductCounter,
} from "../lib/inventory/recipes";
import { adminProcedure, anyRoleProcedure } from "../middleware/rbac";

export const productsRouter = router({
  priceHistory: adminProcedure
    .input(z.object({ productId: z.uuid() }))
    .query(
      async ({ input }) =>
        await db
          .select()
          .from(priceHistory)
          .where(eq(priceHistory.productId, input.productId))
          .orderBy(desc(priceHistory.recordedAt), desc(priceHistory.sequence))
    ),
  /** List products with optional filters */
  list: anyRoleProcedure
    .input(
      z
        .object({
          categoryId: z.uuid().optional(),
          /** Part of the product's name, in any letter case */
          name: z.string().trim().min(1).max(100).optional(),
          onlyAvailable: z.boolean().default(true),
        })
        .optional()
    )
    .query(async ({ input, ctx }) => {
      const conditions: SQL[] = [];

      if (input?.categoryId) {
        conditions.push(eq(product.categoryId, input.categoryId));
      }

      if (input?.name) {
        conditions.push(
          sql`instr(lower(${product.name}), lower(${input.name})) > 0`
        );
      }

      if (input?.onlyAvailable !== false) {
        conditions.push(eq(product.isAvailable, true));
      }

      // One batch reads the products, their stock mappings and the stock
      // balances from a single snapshot, so available units match the
      // catalog (ADR 0006: no read-only transactions).
      const [products, mappings, items, lots, reservations] = await db.batch([
        db.query.product.findMany({
          where: conditions.length > 0 ? and(...conditions) : undefined,
          with: {
            category: true,
            modifierGroups: {
              with: { modifiers: true },
              orderBy: (mg, { asc }) => [asc(mg.sortOrder)],
            },
          },
          orderBy: (p, { asc }) => [asc(p.sortOrder)],
        }),
        db.select().from(productStockMapping),
        db.select().from(stockItem),
        db.select().from(stockLot),
        db
          .select()
          .from(stockReservation)
          .where(eq(stockReservation.status, "active")),
      ]);
      // Recipe projections read the current recipes after the snapshot; they
      // decide only a recipe product's status, never its stock balance.
      const offerings = await projectOfferings(
        db,
        products,
        mappings,
        ctx.userRole === "admin"
      );
      const mappedItemIds = new Set(
        offerings.flatMap((offering) =>
          offering.mapping ? [offering.mapping.itemId] : []
        )
      );
      const balances = projectBalances(
        items.filter((item) => mappedItemIds.has(item.id)),
        lots,
        reservations,
        businessDate(),
        false
      );
      const balancesByItem = new Map(
        balances.map((balance) => [balance.id, balance])
      );
      return products.map((entry, index) => {
        const offering = offerings[index];
        if (!offering) {
          throw new Error("Offering projection missing product");
        }
        if (offering.inventoryPolicy === "direct_stock" && offering.mapping) {
          const balance = balancesByItem.get(offering.mapping.itemId);
          return {
            ...entry,
            inventoryPolicy: offering.inventoryPolicy,
            recipeStatus: null,
            recipe: null,
            availableUnits:
              balance && !balance.archived
                ? new Exact(balance.availableQuantity)
                    .div(offering.mapping.quantityPerUnit)
                    .floor()
                    .toFixed(0)
                : "0",
            stockMapping: {
              itemId: offering.mapping.itemId,
              quantityPerUnit: offering.mapping.quantityPerUnit,
            },
          };
        }
        return {
          ...entry,
          inventoryPolicy: offering.inventoryPolicy,
          recipeStatus: offering.recipeStatus,
          recipe: offering.recipe,
          availableUnits:
            offering.inventoryPolicy === "recipe" &&
            offering.recipeStatus !== "valid"
              ? "0"
              : null,
          stockMapping: null,
        };
      });
    }),

  /** Create a product (admin only) */
  create: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        name: z.string().min(1).max(100),
        description: z.string().optional(),
        price: z.number().int().positive(),
        categoryId: z.uuid(),
        image: z.url().optional(),
        sortOrder: z.number().int().min(0).optional(),
        fulfillmentMode: z
          .enum(["kitchen_required", "ready_to_serve"])
          .default("kitchen_required"),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const cat = await db.query.category.findFirst({
        where: eq(category.id, input.categoryId),
      });

      if (!cat) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "La categoría especificada no existe",
        });
      }

      return await db.transaction(async (tx) => {
        const finalized = await cutoverIsFinalized(tx);
        const [created] = await tx
          .insert(product)
          .values({
            name: input.name,
            description: input.description,
            price: input.price,
            categoryId: input.categoryId,
            image: input.image,
            sortOrder: input.sortOrder ?? 0,
            fulfillmentMode: input.fulfillmentMode,
            ...(finalized ? { inventoryPolicy: "untracked" as const } : {}),
          })
          .returning();

        if (!created) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "No se pudo crear el registro",
          });
        }
        await tx.insert(priceHistory).values({
          productId: created.id,
          subjectName: created.name,
          previousAmount: null,
          newAmount: created.price,
          actorId: ctx.session.user.id,
          reason: "Registro inicial del catálogo",
        });
        return created;
      });
    }),

  /** Update a product (admin only) */
  update: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        id: z.uuid(),
        name: z.string().min(1).max(100).optional(),
        description: z.string().optional(),
        price: z.number().int().positive().optional(),
        reason: z.string().trim().min(1).max(500).optional(),
        categoryId: z.uuid().optional(),
        isAvailable: z.boolean().optional(),
        image: z.url().optional(),
        sortOrder: z.number().int().min(0).optional(),
        fulfillmentMode: z
          .enum(["kitchen_required", "ready_to_serve"])
          .optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { id, reason, ...fields } = input;
      return await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(product)
          .where(eq(product.id, id));

        if (!existing) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Producto no encontrado",
          });
        }

        if (fields.categoryId) {
          const cat = await tx.query.category.findFirst({
            where: eq(category.id, fields.categoryId),
          });

          if (!cat) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "La categoría especificada no existe",
            });
          }
        }

        const [updated] = await tx
          .update(product)
          .set(fields)
          .where(eq(product.id, id))
          .returning();

        if (fields.price !== undefined && fields.price !== existing.price) {
          await tx.insert(priceHistory).values({
            productId: id,
            subjectName: existing.name,
            previousAmount: existing.price,
            newAmount: fields.price,
            actorId: ctx.session.user.id,
            reason,
          });
        }
        return updated;
      });
    }),

  /** Toggle product availability (admin only) */
  toggleAvailability: adminProcedure
    .meta({ changes: ["product"] })
    .input(z.object({ id: z.uuid() }))
    .mutation(
      async ({ input }) =>
        // Read and flip in one write transaction so toggles never get lost.
        await db.transaction(async (tx) => {
          const existing = await tx.query.product.findFirst({
            where: eq(product.id, input.id),
          });

          if (!existing) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Producto no encontrado",
            });
          }

          const [updated] = await tx
            .update(product)
            .set({ isAvailable: !existing.isAvailable })
            .where(eq(product.id, input.id))
            .returning();

          return updated;
        })
    ),

  /** Update product stock (admin only) */
  updateStock: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        id: z.uuid(),
        stockCount: z.number().int().min(0),
        lowStockThreshold: z.number().int().min(0).optional(),
      })
    )
    .mutation(
      async ({ input }) =>
        await db.transaction(async (tx) => {
          const [existing] = await tx
            .select()
            .from(product)
            .where(eq(product.id, input.id));
          const [mapping] = await tx
            .select()
            .from(productStockMapping)
            .where(eq(productStockMapping.productId, input.id));
          await refuseLegacyStockWrite(tx, input.id);
          if (
            mapping ||
            !usesLegacyProductCounter(
              existing?.inventoryPolicy,
              Boolean(mapping)
            )
          ) {
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "El stock de este producto se administra desde inventario",
            });
          }

          if (!existing) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Producto no encontrado",
            });
          }

          const updates: Record<string, unknown> = {
            stockCount: input.stockCount,
          };

          if (input.lowStockThreshold !== undefined) {
            updates.lowStockThreshold = input.lowStockThreshold;
          }

          // Auto-set isAvailable based on stock
          if (input.stockCount === 0) {
            updates.isAvailable = false;
          } else if (existing.stockCount === 0 && !existing.isAvailable) {
            updates.isAvailable = true;
          }

          const [updated] = await tx
            .update(product)
            .set(updates)
            .where(eq(product.id, input.id))
            .returning();

          return updated;
        })
    ),

  /** Create a modifier group (admin only) */
  createModifierGroup: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        productId: z.uuid(),
        name: z.string().min(1).max(100),
        minSelect: z.number().int().min(0).default(0),
        maxSelect: z.number().int().min(1).default(1),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const prod = await db.query.product.findFirst({
        where: eq(product.id, input.productId),
      });

      if (!prod) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "El producto especificado no existe",
        });
      }

      const [created] = await db
        .insert(modifierGroup)
        .values({
          productId: input.productId,
          name: input.name,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();

      if (!created) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "No se pudo crear el registro",
        });
      }
      return { ...created, modifiers: [] };
    }),

  /** Update a modifier group (admin only) */
  updateModifierGroup: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        id: z.uuid(),
        name: z.string().min(1).max(100).optional(),
        minSelect: z.number().int().min(0).optional(),
        maxSelect: z.number().int().min(1).optional(),
        isActive: z.boolean().optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { id, ...fields } = input;

      const existing = await db.query.modifierGroup.findFirst({
        where: eq(modifierGroup.id, id),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Grupo de modificadores no encontrado",
        });
      }

      const [updated] = await db
        .update(modifierGroup)
        .set(fields)
        .where(eq(modifierGroup.id, id))
        .returning();

      return updated;
    }),

  /** Delete a modifier group (admin only) — cascades to modifiers */
  deleteModifierGroup: adminProcedure
    .meta({ changes: ["product"] })
    .input(z.object({ id: z.uuid() }))
    .mutation(async ({ input }) => {
      const existing = await db.query.modifierGroup.findFirst({
        where: eq(modifierGroup.id, input.id),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Grupo de modificadores no encontrado",
        });
      }

      await db.delete(modifierGroup).where(eq(modifierGroup.id, input.id));
    }),

  /** Create a modifier (admin only) */
  createModifier: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        groupId: z.uuid(),
        name: z.string().min(1).max(100),
        priceDelta: z.number().int().default(0),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const group = await db.query.modifierGroup.findFirst({
        where: eq(modifierGroup.id, input.groupId),
      });

      if (!group) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "El grupo de modificadores especificado no existe",
        });
      }

      return await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(modifier)
          .values({
            groupId: input.groupId,
            name: input.name,
            priceDelta: input.priceDelta,
            sortOrder: input.sortOrder ?? 0,
          })
          .returning();

        if (!created) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "No se pudo crear el registro",
          });
        }
        await tx.insert(priceHistory).values({
          productId: group.productId,
          modifierId: created.id,
          subjectName: created.name,
          previousAmount: null,
          newAmount: created.priceDelta,
          actorId: ctx.session.user.id,
          reason: "Registro inicial del catálogo",
        });
        return created;
      });
    }),

  /** Update a modifier (admin only) */
  updateModifier: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.object({
        id: z.uuid(),
        name: z.string().min(1).max(100).optional(),
        priceDelta: z.number().int().optional(),
        reason: z.string().trim().min(1).max(500).optional(),
        isAvailable: z.boolean().optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { id, reason, ...fields } = input;
      return await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(modifier)
          .where(eq(modifier.id, id));

        if (!existing) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Modificador no encontrado",
          });
        }

        const [updated] = await tx
          .update(modifier)
          .set(fields)
          .where(eq(modifier.id, id))
          .returning();

        if (
          fields.priceDelta !== undefined &&
          fields.priceDelta !== existing.priceDelta
        ) {
          const group = await tx.query.modifierGroup.findFirst({
            where: eq(modifierGroup.id, existing.groupId),
          });
          if (!group) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Grupo no encontrado",
            });
          }
          await tx.insert(priceHistory).values({
            productId: group.productId,
            modifierId: id,
            subjectName: existing.name,
            previousAmount: existing.priceDelta,
            newAmount: fields.priceDelta,
            actorId: ctx.session.user.id,
            reason,
          });
        }
        return updated;
      });
    }),

  /** Reorder modifier groups (admin only) */
  reorderModifierGroups: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.array(
        z.object({
          id: z.uuid(),
          sortOrder: z.number().int().min(0),
        })
      )
    )
    .mutation(async ({ input }) => {
      await db.transaction(async (tx) => {
        for (const item of input) {
          await tx
            .update(modifierGroup)
            .set({ sortOrder: item.sortOrder })
            .where(eq(modifierGroup.id, item.id));
        }
      });
    }),

  /** Reorder modifiers (admin only) */
  reorderModifiers: adminProcedure
    .meta({ changes: ["product"] })
    .input(
      z.array(
        z.object({
          id: z.uuid(),
          sortOrder: z.number().int().min(0),
        })
      )
    )
    .mutation(async ({ input }) => {
      await db.transaction(async (tx) => {
        for (const item of input) {
          await tx
            .update(modifier)
            .set({ sortOrder: item.sortOrder })
            .where(eq(modifier.id, item.id));
        }
      });
    }),

  /** Delete a modifier (admin only) */
  deleteModifier: adminProcedure
    .meta({ changes: ["product"] })
    .input(z.object({ id: z.uuid() }))
    .mutation(async ({ input }) => {
      const existing = await db.query.modifier.findFirst({
        where: eq(modifier.id, input.id),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Modificador no encontrado",
        });
      }

      await db.delete(modifier).where(eq(modifier.id, input.id));
    }),
});
