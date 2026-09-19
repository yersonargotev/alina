import { TRPCError } from "@trpc/server";

import { protectedProcedure } from "../index";

const VALID_ROLES = ["admin", "mesera", "cocina", "caja"] as const;
type Role = (typeof VALID_ROLES)[number];

export const createRoleProcedure = (allowedRoles: Role[]) =>
  protectedProcedure.use(({ ctx, next }) => {
    const userRole = (ctx.session.user as { role?: string }).role as Role;

    if (!(userRole && allowedRoles.includes(userRole))) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: `Rol '${userRole ?? "unknown"}' no tiene acceso. Requiere: ${allowedRoles.join(", ")}`,
      });
    }

    return next({
      ctx: { ...ctx, userRole },
    });
  });

/** Solo admin */
export const adminProcedure = createRoleProcedure(["admin"]);

/** Admin + mesera */
export const meseraProcedure = createRoleProcedure(["admin", "mesera"]);

/** Admin + cocina */
export const cocinaProcedure = createRoleProcedure(["admin", "cocina"]);

/** Admin + caja */
export const cajaProcedure = createRoleProcedure(["admin", "caja"]);

/** Admin + cocina + caja: non-sale stock operations (waste, own consumption) */
export const operationsProcedure = createRoleProcedure([
  "admin",
  "cocina",
  "caja",
]);

/** Admin + mesera + caja */
export const deliveryProcedure = createRoleProcedure([
  "admin",
  "mesera",
  "caja",
]);

/** Admin + mesera + caja: take and manage encargos */
export const encargoProcedure = createRoleProcedure([
  "admin",
  "mesera",
  "caja",
]);

/** Cualquier rol autenticado */
export const anyRoleProcedure = createRoleProcedure([
  "admin",
  "mesera",
  "cocina",
  "caja",
]);
