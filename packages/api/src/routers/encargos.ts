import { z } from "zod";
import { router } from "../index";
import { recordEncargoPayment } from "../lib/inventory/encargo-payments";
import {
  confirmEncargo,
  encargoSnapshot,
  listEncargos,
  projectEncargo,
} from "../lib/inventory/encargos";
import {
  encargoConfirmInput,
  encargoPaymentInput,
} from "../lib/inventory/validation";
import { cajaProcedure, encargoProcedure } from "../middleware/rbac";

export const encargosRouter = router({
  list: encargoProcedure.query(async () => await listEncargos()),
  detail: encargoProcedure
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
});
