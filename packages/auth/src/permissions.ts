import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

/**
 * Shared access control for admin plugin.
 * Must be importable by both server (packages/auth) and client (apps/web)
 * without pulling DB dependencies.
 */
const statement = {
  ...defaultStatements,
} as const;

export const ac = createAccessControl(statement);

export const adminRole = ac.newRole({
  ...adminAc.statements,
});

/** Non-admin roles have no admin permissions */
export const meseraRole = ac.newRole({
  user: [],
  session: [],
});
export const cocinaRole = ac.newRole({
  user: [],
  session: [],
});
export const cajaRole = ac.newRole({
  user: [],
  session: [],
});

export const roles = {
  admin: adminRole,
  mesera: meseraRole,
  cocina: cocinaRole,
  caja: cajaRole,
} as const;

export type AppRole = keyof typeof roles;
