import { db } from "@alina/db";
import { NOTIFICATION_CONFIG_DEFAULTS } from "@alina/db/notification-config-defaults";
import { notificationConfig } from "@alina/db/schema";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { adminProcedure, anyRoleProcedure } from "../middleware/rbac";

const configBooleans = z.object({
  role: z.enum(["admin", "mesera", "cocina", "caja"]),
  event: z.enum([
    "order_created",
    "items_added",
    "order_cancelled",
    "order_in_progress",
    "order_ready",
    "order_delivered",
    "order_paid",
  ]),
  ephemeral: z.boolean(),
  persisted: z.boolean(),
  sound: z.boolean(),
});

export const notificationConfigRouter = router({
  /** All 28 config rows — admin only */
  listAll: adminProcedure.query(
    async () =>
      await db
        .select()
        .from(notificationConfig)
        .orderBy(notificationConfig.role, notificationConfig.event)
  ),

  /** Config for a specific role — any authenticated user (non-admin restricted to own role) */
  listByRole: anyRoleProcedure
    .input(z.object({ role: z.enum(["admin", "mesera", "cocina", "caja"]) }))
    .query(async ({ ctx, input }) => {
      // Non-admin users can only query their own role
      if (ctx.userRole !== "admin" && ctx.userRole !== input.role) {
        return [];
      }

      return await db
        .select()
        .from(notificationConfig)
        .where(eq(notificationConfig.role, input.role))
        .orderBy(notificationConfig.event);
    }),

  /** Batch update config rows — admin only */
  upsertMany: adminProcedure
    .meta({ changes: ["notification_config"] })
    .input(z.object({ configs: z.array(configBooleans).min(1) }))
    .mutation(async ({ input }) => {
      const results: (typeof notificationConfig.$inferSelect)[] = [];

      for (const cfg of input.configs) {
        const [updated] = await db
          .update(notificationConfig)
          .set({
            ephemeral: cfg.ephemeral,
            persisted: cfg.persisted,
            sound: cfg.sound,
          })
          .where(
            and(
              eq(notificationConfig.role, cfg.role),
              eq(notificationConfig.event, cfg.event)
            )
          )
          .returning();

        if (updated) {
          results.push(updated);
        }
      }

      return results;
    }),

  /** Reset all config to defaults — admin only */
  resetDefaults: adminProcedure
    .meta({ changes: ["notification_config"] })
    .mutation(async () => {
      // A batch runs atomically: the table is never left empty.
      await db.batch([
        db.delete(notificationConfig),
        db.insert(notificationConfig).values(NOTIFICATION_CONFIG_DEFAULTS),
      ]);

      return { success: true, rowCount: NOTIFICATION_CONFIG_DEFAULTS.length };
    }),
});
