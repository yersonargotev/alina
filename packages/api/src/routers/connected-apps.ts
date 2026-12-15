import { z } from "zod";

import { protectedProcedure, router } from "../index";
import { listConnectedApps, revokeConnectedApp } from "../lib/connected-apps";

/** The OAuth clients acting on behalf of the signed-in person */
export const connectedAppsRouter = router({
  list: protectedProcedure.query(
    async ({ ctx }) => await listConnectedApps(ctx.session.user.id)
  ),

  /** Revokes one of the person's own apps; revoking twice is harmless */
  revoke: protectedProcedure
    .input(z.object({ clientId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      await revokeConnectedApp(ctx.session.user.id, input.clientId);
      return { clientId: input.clientId };
    }),
});
