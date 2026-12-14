/**
 * Bootstrap seed script for the first admin user.
 *
 * Usage:
 *   bun run packages/db/scripts/seed-admin.ts
 *
 * Environment:
 *   Reads TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) from apps/web/.env via
 *   dotenv; variables already set in the environment win.
 *
 * This script uses Better Auth's `auth.api.createUser` to ensure
 * passwords are properly hashed. It is idempotent — running twice
 * will not create duplicate users.
 *
 * IMPORTANT: Change the email, name, and password below before
 * running in production.
 */

import dotenv from "dotenv";

// Load env from apps/web/.env (same as drizzle.config.ts)
dotenv.config({
  path: new URL("../../../apps/web/.env", import.meta.url).pathname,
});

const ADMIN_EMAIL = process.env.ADMIN_SEED_EMAIL ?? "admin@alina.com";
const ADMIN_NAME = process.env.ADMIN_SEED_NAME ?? "Admin";
const ADMIN_PASSWORD = process.env.ADMIN_SEED_PASSWORD ?? "changeme123";

async function main() {
  // Dynamic import to ensure env is loaded first
  const { auth } = await import("../../auth/src/index");
  const { db } = await import("../src/index");
  const { user } = await import("../src/schema/auth");
  const { eq } = await import("drizzle-orm");

  // Check if admin already exists
  const existing = await db.query.user.findFirst({
    where: eq(user.email, ADMIN_EMAIL),
  });

  if (existing) {
    console.log(
      `✓ Admin user already exists: ${ADMIN_EMAIL} (id: ${existing.id})`
    );
    console.log("  Seed is idempotent — no changes made.");
    process.exit(0);
  }

  // Create admin user via Better Auth API (handles password hashing)
  await auth.api.createUser({
    body: {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      name: ADMIN_NAME,
      role: "admin",
    },
  });

  const createdUser = await db.query.user.findFirst({
    where: eq(user.email, ADMIN_EMAIL),
  });

  console.log(
    `✓ Admin user created: ${ADMIN_EMAIL} (id: ${createdUser?.id ?? "unknown"})`
  );
  console.log("  ⚠ Change the password after first login!");
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error("✗ Failed to create admin user:", error);
  process.exit(1);
});
