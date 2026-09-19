import { z } from "zod";
import { router } from "../index";
import {
  confirmEncargo,
  listEncargos,
  projectEncargo,
} from "../lib/inventory/encargos";
import { encargoConfirmInput } from "../lib/inventory/validation";
import { encargoProcedure } from "../middleware/rbac";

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
});
