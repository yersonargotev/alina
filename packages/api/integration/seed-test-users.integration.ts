import { expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { auth } = await import("@alina/auth");
const { db } = await import("@alina/db");
const { order, storeTable, user } = await import("@alina/db/schema");
const { count } = await import("drizzle-orm");

const ORIGIN = "http://localhost:3001";
const SEED_SCRIPT = path.resolve(
  import.meta.dir,
  "../../db/scripts/seed-test-users.ts"
);
const ROLES = ["admin", "mesera", "cocina", "caja"] as const;

const sessionSchema = z.object({
  user: z.object({ email: z.string(), role: z.string() }),
});

const signIn = async (email: string) => {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ email, password: "Alina.312" }),
    })
  );
  const cookie = response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");
  return { status: response.status, cookie };
};

const sessionRole = async (cookie: string) => {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/get-session`, {
      headers: { origin: ORIGIN, cookie },
    })
  );
  return sessionSchema.parse(await response.json()).user.role;
};

test("the seed replaces the four role users, clearing their orders, and each signs in with its role", async () => {
  // A stale seeded user with an order: its deletion needs the orders cleared.
  const staleId = crypto.randomUUID();
  const tableId = crypto.randomUUID();
  await db.insert(user).values({
    id: staleId,
    name: "Stale mesera",
    email: "mesera@alina.com",
    role: "mesera",
  });
  await db.insert(storeTable).values({ id: tableId, number: 900_001 });
  await db.insert(order).values({ tableId, waitressId: staleId });

  const seed = Bun.spawn(["bun", SEED_SCRIPT], {
    env: process.env,
    stdout: "pipe",
    stderr: "inherit",
  });
  const [exitCode] = await Promise.all([
    seed.exited,
    new Response(seed.stdout).text(),
  ]);
  expect(exitCode).toBe(0);

  const [orders] = await db.select({ value: count() }).from(order);
  expect(orders?.value).toBe(0);
  for (const role of ROLES) {
    const signedIn = await signIn(`${role}@alina.com`);
    expect(signedIn.status).toBe(200);
    expect(await sessionRole(signedIn.cookie)).toBe(role);
  }
});
