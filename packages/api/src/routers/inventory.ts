import { db } from "@alina/db";
import {
  productStockMapping,
  stockCorrection,
  stockItem,
  stockReceipt,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { stockDetail, stockList } from "../lib/inventory/balance";
import {
  correctionPreviewInput,
  correctStock,
  previewCorrection,
  stockCorrectionInput,
} from "../lib/inventory/corrections";
import {
  cutoverOperationInput,
  cutoverReview,
  finalizeCutover,
  rollbackCutover,
  rollbackDirectStock,
  rollbackMappingInput,
} from "../lib/inventory/cutover";
import { Exact } from "../lib/inventory/decimal";
import { encargoDemand, encargoDemandInput } from "../lib/inventory/encargos";
import {
  activateDirectStock,
  activationPreview,
  mappingInput,
} from "../lib/inventory/mapping";
import {
  correctRemoval,
  receiveStock,
  recordRemoval,
} from "../lib/inventory/operations";
import {
  conversionDetail,
  convertToPortions,
  itemUsedByPortionPolicy,
  listConversions,
  listPortionPolicies,
  setPortionPolicy,
} from "../lib/inventory/portions";
import {
  completeProduction,
  listProductions,
  productionDetail,
  recordCompletedProduction,
  startProduction,
} from "../lib/inventory/production";
import {
  itemUsedByCurrentRecipe,
  previewRecipeDemand,
  publishRecipe,
  recipeDetail,
  setInventoryPolicy,
} from "../lib/inventory/recipes";
import { inventoryReportInput } from "../lib/inventory/report-math";
import { inventoryReport } from "../lib/inventory/reports";
import {
  orderCommitments,
  substituteReservation,
} from "../lib/inventory/reservations";
import {
  completedProductionInput,
  configuration,
  inventoryPolicyInput,
  portionConversionInput,
  portionPolicyInput,
  prepareConfiguration,
  productionCompleteInput,
  productionStartInput,
  receiptInput,
  recipeDemandInput,
  recipePublishInput,
  removalCorrectionInput,
  removalInput,
} from "../lib/inventory/validation";
import {
  adminProcedure,
  anyRoleProcedure,
  cocinaProcedure,
  meseraProcedure,
  operationsProcedure,
} from "../middleware/rbac";

export const inventoryRouter = router({
  previewCorrection: adminProcedure
    .input(correctionPreviewInput)
    .query(
      async ({ input, ctx }) =>
        await previewCorrection(input, ctx.session.user.id)
    ),
  correctStock: adminProcedure
    .input(stockCorrectionInput)
    .mutation(
      async ({ input, ctx }) => await correctStock(input, ctx.session.user.id)
    ),
  orderCommitments: anyRoleProcedure
    .input(z.object({ orderId: z.uuid() }))
    .query(async ({ input }) => await orderCommitments(input.orderId)),
  substituteReservation: meseraProcedure
    .input(
      z.object({
        operationId: z.uuid(),
        reservationId: z.uuid(),
        lotId: z.uuid(),
        reason: z.string().trim().min(1).max(500),
      })
    )
    .mutation(
      async ({ input, ctx }) =>
        await substituteReservation(input, ctx.session.user.id)
    ),
  activationPreview: adminProcedure
    .input(mappingInput)
    .query(async ({ input }) => await activationPreview(input)),
  activateDirectStock: adminProcedure
    .meta({ changes: ["product"] })
    .input(mappingInput.extend({ operationId: z.uuid() }))
    .mutation(async ({ input }) => await activateDirectStock(input)),
  cutoverReview: adminProcedure.query(async () => await cutoverReview()),
  finalizeCutover: adminProcedure
    .meta({ changes: ["product"] })
    .input(cutoverOperationInput)
    .mutation(
      async ({ input, ctx }) =>
        await finalizeCutover(input, ctx.session.user.id)
    ),
  rollbackCutover: adminProcedure
    .meta({ changes: ["product"] })
    .input(cutoverOperationInput)
    .mutation(
      async ({ input, ctx }) =>
        await rollbackCutover(input, ctx.session.user.id)
    ),
  rollbackDirectStock: adminProcedure
    .meta({ changes: ["product"] })
    .input(rollbackMappingInput)
    .mutation(async ({ input }) => await rollbackDirectStock(input)),
  setInventoryPolicy: adminProcedure
    .meta({ changes: ["product"] })
    .input(inventoryPolicyInput)
    .mutation(async ({ input }) => await setInventoryPolicy(input)),
  publishRecipe: adminProcedure
    .meta({ changes: ["product"] })
    .input(recipePublishInput)
    .mutation(
      async ({ input, ctx }) => await publishRecipe(input, ctx.session.user.id)
    ),
  recipe: anyRoleProcedure
    .input(z.object({ productId: z.uuid() }))
    .query(
      async ({ input, ctx }) =>
        await recipeDetail(input.productId, ctx.userRole === "admin")
    ),
  previewDemand: anyRoleProcedure
    .input(recipeDemandInput)
    .query(async ({ input }) => await previewRecipeDemand(input)),
  futureDemand: anyRoleProcedure
    .input(encargoDemandInput)
    .query(async ({ input }) => await encargoDemand(input)),
  startProduction: cocinaProcedure
    .input(productionStartInput)
    .mutation(
      async ({ input, ctx }) =>
        await startProduction(
          input,
          ctx.session.user.id,
          ctx.userRole === "admin"
        )
    ),
  completeProduction: cocinaProcedure
    .input(productionCompleteInput)
    .mutation(
      async ({ input, ctx }) =>
        await completeProduction(
          input,
          ctx.session.user.id,
          ctx.userRole === "admin"
        )
    ),
  recordCompletedProduction: cocinaProcedure
    .input(completedProductionInput)
    .mutation(
      async ({ input, ctx }) =>
        await recordCompletedProduction(
          input,
          ctx.session.user.id,
          ctx.userRole === "admin"
        )
    ),
  productions: cocinaProcedure.query(
    async ({ ctx }) => await listProductions(ctx.userRole === "admin")
  ),
  production: cocinaProcedure
    .input(z.object({ id: z.uuid() }))
    .query(
      async ({ input, ctx }) =>
        await productionDetail(input.id, ctx.userRole === "admin")
    ),
  setPortionPolicy: adminProcedure
    .input(portionPolicyInput)
    .mutation(
      async ({ input, ctx }) =>
        await setPortionPolicy(input, ctx.session.user.id)
    ),
  portionPolicies: operationsProcedure.query(
    async () => await listPortionPolicies()
  ),
  convertToPortions: cocinaProcedure
    .input(portionConversionInput)
    .mutation(
      async ({ input, ctx }) =>
        await convertToPortions(
          input,
          ctx.session.user.id,
          ctx.userRole === "admin"
        )
    ),
  conversions: operationsProcedure.query(
    async ({ ctx }) => await listConversions(ctx.userRole === "admin")
  ),
  conversion: operationsProcedure
    .input(z.object({ id: z.uuid() }))
    .query(
      async ({ input, ctx }) =>
        await conversionDetail(input.id, ctx.userRole === "admin")
    ),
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
      .values({
        ...prepareConfiguration(input),
        // An empty pool starts at canonical exact zero; the column defaults are
        // the bare string "0".
        physicalQuantity: "0.000000",
        stockValue: "0.0000000000",
        averageCost: "0.0000000000",
      })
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
          .where(eq(stockItem.id, input.id));
        if (!item) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        const [history] = await tx
          .select({ id: stockReceipt.id })
          .from(stockReceipt)
          .where(eq(stockReceipt.itemId, item.id))
          .limit(1);
        const [correction] = await tx
          .select({ id: stockCorrection.id })
          .from(stockCorrection)
          .where(eq(stockCorrection.itemId, item.id))
          .limit(1);
        const [mapping] = await tx
          .select({ productId: productStockMapping.productId })
          .from(productStockMapping)
          .where(eq(productStockMapping.itemId, item.id))
          .limit(1);
        const recipeUse = await itemUsedByCurrentRecipe(tx, item.id);
        const portionUse = await itemUsedByPortionPolicy(tx, item.id);
        if (
          (history || correction || mapping || recipeUse || portionUse) &&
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
      const item = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(stockItem)
          .where(eq(stockItem.id, input.id));
        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        if (await itemUsedByCurrentRecipe(tx, existing.id)) {
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "El artículo está en una receta publicada; publica otra receta antes de archivarlo",
          });
        }
        if (await itemUsedByPortionPolicy(tx, existing.id)) {
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "El artículo tiene un rendimiento de porciones configurado",
          });
        }
        const [archived] = await tx
          .update(stockItem)
          .set({ archived: true })
          .where(eq(stockItem.id, existing.id))
          .returning();
        return archived;
      });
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
  reports: adminProcedure
    .input(inventoryReportInput)
    .query(async ({ input }) => await inventoryReport(input)),
});
