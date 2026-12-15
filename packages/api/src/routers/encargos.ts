import { z } from "zod";

import { router } from "../index";
import {
  completeEncargoHandover,
  dispatchEncargo,
} from "../lib/inventory/encargo-handover";
import { recordEncargoPayment } from "../lib/inventory/encargo-payments";
import {
  authorizeEncargoRefund,
  cancelPreparedEncargo,
  cancelUnpreparedEncargo,
  executeEncargoRefund,
} from "../lib/inventory/encargo-refunds";
import {
  quoteEncargoRevision,
  reviseEncargo,
} from "../lib/inventory/encargo-revisions";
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
  encargoAuthorizeRefundInput,
  encargoCancelPreparedInput,
  encargoCancelUnpreparedInput,
  encargoCompleteHandoverInput,
  encargoCompletePreparationInput,
  encargoConfirmInput,
  encargoDispatchInput,
  encargoExecuteRefundInput,
  encargoListInput,
  encargoPaymentInput,
  encargoQuoteInput,
  encargoRecordProductionInput,
  encargoRevalidateInput,
  encargoReviseInput,
  encargoScheduleInput,
  encargoStartPreparationInput,
} from "../lib/inventory/validation";
import {
  adminProcedure,
  anyRoleProcedure,
  cajaProcedure,
  cocinaProcedure,
  encargoProcedure,
  meseraProcedure,
} from "../middleware/rbac";

export const encargosRouter = router({
  list: anyRoleProcedure
    .input(encargoListInput)
    .query(async ({ input }) => await listEncargos(input)),
  detail: anyRoleProcedure
    .input(z.object({ id: z.uuid() }))
    .query(async ({ input }) => await projectEncargo(input.id)),
  confirm: encargoProcedure
    .meta({ changes: ["order", "order_item"] })
    .input(encargoConfirmInput)
    .mutation(
      async ({ input, ctx }) =>
        await confirmEncargo(input, ctx.session.user.id, ctx.events)
    ),
  quoteRevision: cajaProcedure
    .input(encargoQuoteInput)
    .query(async ({ input }) => await quoteEncargoRevision(input)),
  revise: cajaProcedure
    .meta({ changes: ["order", "order_item"] })
    .input(encargoReviseInput)
    .mutation(
      async ({ input, ctx }) => await reviseEncargo(input, ctx.session.user.id)
    ),
  recordPayment: cajaProcedure
    .input(encargoPaymentInput)
    .mutation(async ({ input, ctx }) =>
      encargoSnapshot.parse(
        await recordEncargoPayment(input, ctx.session.user.id, ctx.userRole)
      )
    ),
  cancelUnprepared: adminProcedure
    .meta({ changes: ["order", "order_item"] })
    .input(encargoCancelUnpreparedInput)
    .mutation(
      async ({ input, ctx }) =>
        await cancelUnpreparedEncargo(input, ctx.session.user.id, ctx.events)
    ),
  cancelPrepared: adminProcedure
    .meta({ changes: ["order", "order_item"] })
    .input(encargoCancelPreparedInput)
    .mutation(
      async ({ input, ctx }) =>
        await cancelPreparedEncargo(input, ctx.session.user.id, ctx.events)
    ),
  authorizeRefund: adminProcedure
    .input(encargoAuthorizeRefundInput)
    .mutation(
      async ({ input, ctx }) =>
        await authorizeEncargoRefund(input, ctx.session.user.id)
    ),
  executeRefund: cajaProcedure
    .input(encargoExecuteRefundInput)
    .mutation(async ({ input, ctx }) =>
      encargoSnapshot.parse(
        await executeEncargoRefund(input, ctx.session.user.id, ctx.userRole)
      )
    ),
  schedule: cocinaProcedure
    .meta({ changes: ["order_item"] })
    .input(encargoScheduleInput)
    .mutation(
      async ({ input, ctx }) =>
        await scheduleEncargo(input, ctx.session.user.id)
    ),
  revalidate: cocinaProcedure
    .meta({ changes: ["order_item"] })
    .input(encargoRevalidateInput)
    .mutation(
      async ({ input, ctx }) =>
        await revalidateEncargo(input, ctx.session.user.id)
    ),
  startPreparation: cocinaProcedure
    .meta({ changes: ["order_item"] })
    .input(encargoStartPreparationInput)
    .mutation(
      async ({ input, ctx }) =>
        await startEncargoPreparation(input, ctx.session.user.id)
    ),
  completePreparation: cocinaProcedure
    .meta({ changes: ["order_item"] })
    .input(encargoCompletePreparationInput)
    .mutation(
      async ({ input, ctx }) =>
        await completeEncargoPreparation(input, ctx.session.user.id)
    ),
  recordProduction: cocinaProcedure
    .meta({ changes: ["order_item"] })
    .input(encargoRecordProductionInput)
    .mutation(
      async ({ input, ctx }) =>
        await recordEncargoProduction(input, ctx.session.user.id)
    ),
  dispatch: meseraProcedure
    .input(encargoDispatchInput)
    .mutation(
      async ({ input, ctx }) =>
        await dispatchEncargo(input, ctx.session.user.id)
    ),
  completeHandover: meseraProcedure
    .meta({ changes: ["order", "order_item"] })
    .input(encargoCompleteHandoverInput)
    .mutation(
      async ({ input, ctx }) =>
        await completeEncargoHandover(input, ctx.session.user.id, ctx.events)
    ),
});
