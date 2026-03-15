import { db } from "@pan-de-yuca/db";
import { user } from "@pan-de-yuca/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { router } from "../index";
import { adminProcedure } from "../middleware/rbac";

const VALID_ROLES = ["admin", "mesera", "cocina", "caja"] as const;

export const usersRouter = router({
  /** List all users */
  list: adminProcedure.query(async () => {
    return await db.query.user.findMany({
      columns: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
      orderBy: (u, { asc }) => [asc(u.name)],
    });
  }),

  /** Update a user's role (admin only) */
  updateRole: adminProcedure
    .input(
      z.object({
        userId: z.string(),
        role: z.enum(VALID_ROLES),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const currentUserId = ctx.session.user.id;

      if (input.userId === currentUserId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "No puedes cambiar tu propio rol",
        });
      }

      const existing = await db.query.user.findFirst({
        where: eq(user.id, input.userId),
      });

      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Usuario no encontrado",
        });
      }

      const [updated] = await db
        .update(user)
        .set({ role: input.role })
        .where(eq(user.id, input.userId))
        .returning();

      return updated;
    }),
});
