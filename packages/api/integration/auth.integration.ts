import { expect, test } from "bun:test";

import type { AppRole } from "@alina/auth/permissions";
import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { auth, authOptions } = await import("@alina/auth");
const { betterAuth } = await import("better-auth");
const { db } = await import("@alina/db");
const { account, rateLimit, user } = await import("@alina/db/schema");
const { count } = await import("drizzle-orm");

const ORIGIN = "http://localhost:3001";
const PASSWORD = "Alina.312";
const LEGACY_MESERA_EMAIL = "legacy-mesera@example.test";
const LEGACY_ADMIN_EMAIL = "legacy-admin@example.test";
const MANAGED_USER_EMAIL = "managed-user@example.test";

const sessionSchema = z
  .object({ user: z.object({ email: z.string(), role: z.string() }) })
  .nullable();
const createdUserSchema = z.object({ user: z.object({ id: z.string() }) });

// Produced by better-auth 1.5.2 `hashPassword("Alina.312")`: accounts created
// before the 1.6 scrypt change must keep signing in.
const LEGACY_HASH =
  "0b74ab75f12603cbed6c4d8a96a70a6d:09adf79529f2b64d0d4cc04c56690ae9baa72274c0f1b0180352bd7c5008c24a2ef26f18b9c7be4648ebd2a039f91b5865fba0fad600f67a604ee88ae275ca9c";

const send = async (
  pathname: string,
  init: { body?: unknown; cookie?: string } = {}
) => {
  const headers = new Headers({ origin: ORIGIN });
  if (init.cookie) {
    headers.set("cookie", init.cookie);
  }
  if (init.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth${pathname}`, {
      method: init.body === undefined ? "GET" : "POST",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  );
  const cookie = response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");
  return { response, cookie, json: await response.json() };
};

const signIn = (email: string, password = PASSWORD) =>
  send("/sign-in/email", { body: { email, password } });

const sessionUser = async (cookie: string) => {
  const { json } = await send("/get-session", { cookie });
  return sessionSchema.parse(json)?.user;
};

const insertLegacyUser = async (email: string, role: AppRole) => {
  const id = `legacy-${role}`;
  await db.insert(user).values({ id, name: `Legacy ${role}`, email, role });
  await db.insert(account).values({
    id: `${id}-credential`,
    accountId: id,
    providerId: "credential",
    userId: id,
    password: LEGACY_HASH,
    updatedAt: new Date(),
  });
};

test("the auth schema passes Better Auth's schema validation", async () => {
  const context = await auth.$context;
  expect(context.checkSchema).toBeFunction();
  expect(await context.checkSchema?.()).toBeUndefined();
});

test("an account hashed before the upgrade signs in, keeps its session and signs out", async () => {
  await insertLegacyUser(LEGACY_MESERA_EMAIL, "mesera");

  const signedIn = await signIn(LEGACY_MESERA_EMAIL);
  expect(signedIn.response.status).toBe(200);
  expect(await sessionUser(signedIn.cookie)).toMatchObject({
    email: LEGACY_MESERA_EMAIL,
    role: "mesera",
  });

  const signedOut = await send("/sign-out", {
    body: {},
    cookie: signedIn.cookie,
  });
  expect(signedOut.response.status).toBe(200);
  expect(await sessionUser(signedIn.cookie)).toBeUndefined();
});

test("an admin creates a user, changes its role, bans and unbans it", async () => {
  await insertLegacyUser(LEGACY_ADMIN_EMAIL, "admin");
  const { cookie } = await signIn(LEGACY_ADMIN_EMAIL);

  const created = await send("/admin/create-user", {
    cookie,
    body: {
      email: MANAGED_USER_EMAIL,
      password: PASSWORD,
      name: "Usuario Gestionado",
      role: "cocina",
    },
  });
  expect(created.response.status).toBe(200);
  const userId = createdUserSchema.parse(created.json).user.id;

  const roleChanged = await send("/admin/set-role", {
    cookie,
    body: { userId, role: "caja" },
  });
  expect(roleChanged.response.status).toBe(200);
  const firstSignIn = await signIn(MANAGED_USER_EMAIL);
  expect(await sessionUser(firstSignIn.cookie)).toMatchObject({
    role: "caja",
  });

  const banned = await send("/admin/ban-user", {
    cookie,
    body: { userId, banReason: "Prueba" },
  });
  expect(banned.response.status).toBe(200);
  expect(await sessionUser(firstSignIn.cookie)).toBeUndefined();
  expect((await signIn(MANAGED_USER_EMAIL)).response.status).toBe(403);

  const unbanned = await send("/admin/unban-user", {
    cookie,
    body: { userId },
  });
  expect(unbanned.response.status).toBe(200);
  expect((await signIn(MANAGED_USER_EMAIL)).response.status).toBe(200);
});

test("repeated failed sign-ins from one address are rate-limited with counters in the database", async () => {
  // Better Auth enables rate limiting only in production; turn it on here
  // with otherwise the app's configuration.
  const limitedAuth = betterAuth({
    ...authOptions,
    rateLimit: { ...authOptions.rateLimit, enabled: true },
  });
  const failedSignIn = () =>
    limitedAuth.handler(
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.7",
        },
        body: JSON.stringify({
          email: "nobody@example.test",
          password: "wrong-password",
        }),
      })
    );

  const statuses: number[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    statuses.push((await failedSignIn()).status);
  }

  expect(statuses).toEqual([401, 401, 401, 429]);
  const [stored] = await db.select({ value: count() }).from(rateLimit);
  expect(stored?.value).toBeGreaterThan(0);
});
