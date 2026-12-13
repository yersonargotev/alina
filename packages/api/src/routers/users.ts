import { db } from "@alina/db";

import { router } from "../index";
import { adminProcedure } from "../middleware/rbac";

export const usersRouter = router({
  /** List all users (admin only) */
  list: adminProcedure.query(
    async () =>
      await db.query.user.findMany({
        columns: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          banned: true,
          banReason: true,
          banExpires: true,
        },
        orderBy: (u, { asc }) => [asc(u.name)],
      })
  ),
});
