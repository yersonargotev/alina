/**
 * Seed script for development/test users.
 *
 * Usage:
 *   bun run packages/db/scripts/seed-test-users.ts
 *
 * Creates one user per role (admin, mesera, cocina, caja) using Better Auth's
 * `auth.api.createUser` so passwords are properly hashed.
 *
 * Forces a clean state: deletes any existing user with these emails (and
 * their orders via FK cleanup) so password and role are guaranteed fresh.
 *
 * Environment:
 *   Reads TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) from apps/web/.env via
 *   dotenv; variables already set in the environment win.
 *
 * WARNING: Destructive. Do NOT run in production — it deletes every order
 * and the rows that depend on it to allow user deletion.
 */

import dotenv from "dotenv";

dotenv.config({
  path: new URL("../../../apps/web/.env", import.meta.url).pathname,
});

const TEST_PASSWORD = "Alina.312";

const TEST_USERS = [
  { email: "admin@alina.com", name: "Admin", role: "admin" },
  { email: "mesera@alina.com", name: "Mesera", role: "mesera" },
  { email: "cocina@alina.com", name: "Cocina", role: "cocina" },
  { email: "caja@alina.com", name: "Caja", role: "caja" },
] as const;

async function main() {
  const { auth } = await import("../../auth/src/index");
  const { db } = await import("../src/index");
  const { user } = await import("../src/schema/auth");
  const { clearOrders } = await import("../src/clear-orders");
  const { inArray } = await import("drizzle-orm");

  const emails = TEST_USERS.map((u) => u.email);

  // Clean up orders first — `order.waitress_id` / `cashier_id` block user deletion.
  await clearOrders();
  console.log("✓ Cleared order tables");

  // Delete existing test users (cascade clears session + account).
  const deleted = await db.delete(user).where(inArray(user.email, emails));
  console.log(`✓ Removed ${deleted.rowsAffected} existing test users`);

  for (const testUser of TEST_USERS) {
    await auth.api.createUser({
      body: {
        email: testUser.email,
        password: TEST_PASSWORD,
        name: testUser.name,
        role: testUser.role,
      },
    });
    console.log(
      `✓ Created ${testUser.email} (role: ${testUser.role}, password: ${TEST_PASSWORD})`
    );
  }

  console.log("\n✓ Seed complete. Test credentials:");
  for (const u of TEST_USERS) {
    console.log(`  ${u.email} / ${TEST_PASSWORD}`);
  }
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error("✗ Failed to seed test users:", error);
  process.exit(1);
});
