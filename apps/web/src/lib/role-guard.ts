import { redirect } from "@tanstack/react-router";

import { getUser } from "@/functions/get-user";

type UserRole = "admin" | "caja" | "cocina" | "mesera";

/**
 * Creates a beforeLoad guard that checks authentication and role.
 * Redirects to /login if not authenticated, /dashboard if role not allowed.
 * Returns the session for use in the route context.
 */
export const createRoleGuard = (allowedRoles: UserRole[]) => async () => {
  const session = await getUser();

  if (!session) {
    throw redirect({ to: "/login" });
  }

  const userRole = (session.user as { role?: string }).role as
    | UserRole
    | undefined;

  if (!(userRole && allowedRoles.includes(userRole))) {
    throw redirect({ to: "/dashboard" });
  }

  return { session, userRole };
};
