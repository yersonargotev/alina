import { z } from "zod";
import { router } from "../index";
import { recordEncargoPayment } from "../lib/inventory/encargo-payments";
import {
  completeEncargoPreparation,
  recordEncargoProduction,
  revalidateEncargo,
  scheduleEncargo,
  startEncargoPreparation,
} from "../lib/inventory/encargo-schedule";
import {
  confirmEncargo,
  encargoSnapshot,
  listEncargos,
  projectEncargo,
} from "../lib/inventory/encargos";
import {
  encargoCompletePreparationInput,
  encargoConfirmInput,
  encargoPaymentInput,
  encargoRecordProductionInput,
  encargoRevalidateInput,
  encargoScheduleInput,
  encargoStartPreparationInput,
} from "../lib/inventory/validation";
import {
  anyRoleProcedure,
  cajaProcedure,
  cocinaProcedure,
  encargoProcedure,
} from "../middleware/rbac";

export const encargosRouter = router({
  list: anyRoleProcedure.query(async () => await listEncargos()),
  detail: anyRoleProcedure
    .input(z.object({ id: z.uuid() }))
    .query(async ({ input }) => await projectEncargo(input.id)),
  confirm: encargoProcedure
    .input(encargoConfirmInput)
    .mutation(
      async ({ input, ctx }) => await confirmEncargo(input, ctx.session.user.id)
    ),
  recordPayment: cajaProcedure
    .input(encargoPaymentInput)
    .mutation(async ({ input, ctx }) =>
      encargoSnapshot.parse(
        await recordEncargoPayment(input, ctx.session.user.id, ctx.userRole)
      )
    ),
  schedule: cocinaProcedure
    .input(encargoScheduleInput)
    .mutation(
      async ({ input, ctx }) =>
        await scheduleEncargo(input, ctx.session.user.id)
    ),
  revalidate: cocinaProcedure
    .input(encargoRevalidateInput)
    .mutation(
      async ({ input, ctx }) =>
        await revalidateEncargo(input, ctx.session.user.id)
    ),
  startPreparation: cocinaProcedure
    .input(encargoStartPreparationInput)
    .mutation(
      async ({ input, ctx }) =>
        await startEncargoPreparation(input, ctx.session.user.id)
    ),
  completePreparation: cocinaProcedure
    .input(encargoCompletePreparationInput)
    .mutation(
      async ({ input, ctx }) =>
        await completeEncargoPreparation(input, ctx.session.user.id)
    ),
  recordProduction: cocinaProcedure
    .input(encargoRecordProductionInput)
    .mutation(
      async ({ input, ctx }) =>
        await recordEncargoProduction(input, ctx.session.user.id)
    ),
});
