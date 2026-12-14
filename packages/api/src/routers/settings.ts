import { db } from "@alina/db";
import { storeSettings } from "@alina/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { cajaProcedure } from "../middleware/rbac";

export const settingsRouter = router({
  /** Get a setting by key (admin + caja) */
  get: cajaProcedure
    .input(z.object({ key: z.string() }))
    .query(async ({ input }) => {
      const row = await db.query.storeSettings.findFirst({
        where: eq(storeSettings.key, input.key),
      });

      if (!row) {
        return null;
      }

      return { key: row.key, value: row.value };
    }),

  /** Upsert a setting by key (admin + caja) */
  update: cajaProcedure
    .meta({ changes: ["store_settings"] })
    .input(z.object({ key: z.string(), value: z.unknown() }))
    .mutation(async ({ ctx, input }) => {
      const [row] = await db
        .insert(storeSettings)
        .values({
          key: input.key,
          updatedById: ctx.session.user.id,
          value: input.value,
        })
        .onConflictDoUpdate({
          target: storeSettings.key,
          set: {
            value: input.value,
            updatedAt: new Date(),
            updatedById: ctx.session.user.id,
          },
        })
        .returning();

      return row;
    }),
});
