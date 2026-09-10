/**
 * Shared test data for E2E suite.
 *
 * Credentials must match `packages/db/scripts/seed-test-users.ts`.
 * Run `bun -F @alina/db seed:users` before the first test run.
 */

export type Role = "admin" | "mesera" | "cocina" | "caja";

export const TEST_PASSWORD = "Alina.312";

export const CREDENTIALS: Record<Role, { email: string; password: string }> = {
  admin: { email: "admin@alina.com", password: TEST_PASSWORD },
  mesera: { email: "mesera@alina.com", password: TEST_PASSWORD },
  cocina: { email: "cocina@alina.com", password: TEST_PASSWORD },
  caja: { email: "caja@alina.com", password: TEST_PASSWORD },
};

export const ROLE_LANDING: Record<Role, string> = {
  admin: "/admin",
  mesera: "/mesera",
  cocina: "/cocina",
  caja: "/caja",
};

export const ROLES: Role[] = ["admin", "mesera", "cocina", "caja"];

export const authStatePath = (role: Role): string =>
  `${process.env.ALINA_E2E_AUTH_DIR ?? "e2e/.auth"}/${role}.json`;
