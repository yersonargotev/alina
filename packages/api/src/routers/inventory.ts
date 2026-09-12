import { db } from "@alina/db";
import { stockItem, stockReceipt } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { router } from "../index";
import { stockDetail, stockList } from "../lib/inventory/balance";
import { Exact } from "../lib/inventory/decimal";
import {
  correctRemoval,
  receiveStock,
  recordRemoval,
} from "../lib/inventory/operations";
import {
  configuration,
  prepareConfiguration,
  receiptInput,
  removalCorrectionInput,
  removalInput,
} from "../lib/inventory/validation";
import {
  adminProcedure,
  anyRoleProcedure,
  operationsProcedure,
} from "../middleware/rbac";

export const inventoryRouter = router({
  list: anyRoleProcedure
    .input(z.object({ includeArchived: z.boolean().optional() }))
    .query(
      async ({ input, ctx }) =>
        await stockList(input.includeArchived, ctx.userRole === "admin")
    ),
  detail: anyRoleProcedure
    .input(z.object({ id: z.string() }))
    .query(
      async ({ input, ctx }) =>
        await stockDetail(input.id, ctx.userRole === "admin")
    ),
  create: adminProcedure.input(configuration).mutation(async ({ input }) => {
    const [item] = await db
      .insert(stockItem)
      .values(prepareConfiguration(input))
      .returning();
    if (!item) {
      throw new Error("Stock item insert returned no row");
    }
    return item;
  }),
  update: adminProcedure
    .input(configuration.extend({ id: z.string() }))
    .mutation(async ({ input }) => {
      await db.transaction(async (tx) => {
        const [item] = await tx
          .select()
          .from(stockItem)
          .where(eq(stockItem.id, input.id))
          .for("update");
        if (!item) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        const [history] = await tx
          .select({ id: stockReceipt.id })
          .from(stockReceipt)
          .where(eq(stockReceipt.itemId, item.id))
          .limit(1);
        if (
          history &&
          (item.canonicalUnit !== input.canonicalUnit ||
            !new Exact(item.increment).eq(input.increment) ||
            item.lotTracked !== input.lotTracked ||
            item.expiryTracked !== input.expiryTracked)
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "La configuración de cantidades y lotes tiene historial; crea otro artículo",
          });
        }
        await tx
          .update(stockItem)
          .set(prepareConfiguration(input))
          .where(eq(stockItem.id, item.id));
      });
      return await stockDetail(input.id);
    }),
  archive: adminProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input }) => {
      const [item] = await db
        .update(stockItem)
        .set({ archived: true })
        .where(eq(stockItem.id, input.id))
        .returning();
      if (!item) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      return await stockDetail(input.id);
    }),
  receive: adminProcedure
    .input(receiptInput)
    .mutation(
      async ({ input, ctx }) => await receiveStock(input, ctx.session.user.id)
    ),
  remove: operationsProcedure
    .input(removalInput)
    .mutation(
      async ({ input, ctx }) => await recordRemoval(input, ctx.session.user.id)
    ),
  correctRemoval: adminProcedure
    .input(removalCorrectionInput)
    .mutation(
      async ({ input, ctx }) => await correctRemoval(input, ctx.session.user.id)
    ),
});
