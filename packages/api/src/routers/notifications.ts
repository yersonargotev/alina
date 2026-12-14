import { db } from "@alina/db";
import { notification } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { anyRoleProcedure } from "../middleware/rbac";

/** Filter: not expired at the request time (expires_at IS NULL OR expires_at > now) */
const notExpiredCondition = () =>
  or(isNull(notification.expiresAt), gt(notification.expiresAt, new Date()));

export const notificationsRouter = router({
  /** User's notifications — paginated, filtered by expiry */
  listMine: anyRoleProcedure
    .input(
      z
        .object({
          cursor: z.uuid().optional(),
          limit: z.number().int().min(1).max(50).default(20),
        })
        .optional()
    )
    .query(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const limit = input?.limit ?? 20;

      const conditions = [
        eq(notification.userId, userId),
        notExpiredCondition(),
      ];

      if (input?.cursor) {
        const cursorRow = await db.query.notification.findFirst({
          where: eq(notification.id, input.cursor),
          columns: { createdAt: true },
        });

        if (cursorRow) {
          conditions.push(lt(notification.createdAt, cursorRow.createdAt));
        }
      }

      const items = await db
        .select()
        .from(notification)
        .where(and(...conditions))
        .orderBy(desc(notification.createdAt))
        .limit(limit + 1);

      const hasMore = items.length > limit;
      const results = hasMore ? items.slice(0, limit) : items;

      return {
        items: results,
        nextCursor: hasMore ? results.at(-1)?.id : undefined,
      };
    }),

  /** Count of unread non-expired notifications for the current user */
  getUnreadCount: anyRoleProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;

    const [result] = await db
      // The driver can return the count as a string.
      .select({ count: sql<number | string>`count(*)` })
      .from(notification)
      .where(
        and(
          eq(notification.userId, userId),
          eq(notification.isRead, false),
          notExpiredCondition()
        )
      );

    return { count: Number(result?.count ?? 0) };
  }),

  /** Mark a single notification as read (ownership check) */
  markRead: anyRoleProcedure
    .input(z.object({ id: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;

      const [updated] = await db
        .update(notification)
        .set({ isRead: true, readAt: new Date() })
        .where(
          and(eq(notification.id, input.id), eq(notification.userId, userId))
        )
        .returning();

      if (!updated) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Notificación no encontrada",
        });
      }

      return updated;
    }),

  /** Mark all unread notifications as read for the current user */
  markAllRead: anyRoleProcedure.mutation(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const now = new Date();

    const updated = await db
      .update(notification)
      .set({ isRead: true, readAt: now })
      .where(
        and(eq(notification.userId, userId), eq(notification.isRead, false))
      )
      .returning({ id: notification.id });

    return { count: updated.length };
  }),
});
