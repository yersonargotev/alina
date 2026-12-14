import { expect, test } from "bun:test";

import type { AppRole } from "@alina/auth/permissions";
import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { auth, createAuthOptions } = await import("@alina/auth");
const { env } = await import("@alina/env/server");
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

const DEPLOYED_HOST = "alina.example.workers.dev";
const DEPLOYED_ORIGIN = `https://${DEPLOYED_HOST}`;
const DEPLOYED_EMAIL = "deployed-caja@example.test";

// The app's auth as configured for its HTTPS deployment on Workers.
const deployedAuth = betterAuth(
  createAuthOptions({
    ...env,
    BETTER_AUTH_URL: DEPLOYED_ORIGIN,
    CORS_ORIGIN: DEPLOYED_ORIGIN,
    BETTER_AUTH_ALLOWED_HOSTS: DEPLOYED_HOST,
  })
);

const signInDeployed = (
  email: string,
  password: string,
  clientAddress: string
) =>
  deployedAuth.handler(
    new Request(`${DEPLOYED_ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        origin: DEPLOYED_ORIGIN,
        "content-type": "application/json",
        "cf-connecting-ip": clientAddress,
      },
      body: JSON.stringify({ email, password }),
    })
  );

test("a deployment rate-limits failed sign-ins per Cloudflare client address with counters in the database", async () => {
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await signInDeployed(
      "nobody@example.test",
      "wrong-password",
      "203.0.113.7"
    );
    statuses.push(response.status);
  }

  expect(statuses).toEqual([401, 401, 401, 429]);
  const otherClient = await signInDeployed(
    "nobody@example.test",
    "wrong-password",
    "203.0.113.8"
  );
  expect(otherClient.status).toBe(401);
  const [stored] = await db.select({ value: count() }).from(rateLimit);
  expect(stored?.value).toBeGreaterThan(0);
});

test("a deployment issues secure session cookies; local development does not", async () => {
  await insertLegacyUser(DEPLOYED_EMAIL, "caja");

  const deployed = await signInDeployed(
    DEPLOYED_EMAIL,
    PASSWORD,
    "203.0.113.9"
  );
  expect(deployed.status).toBe(200);
  const deployedSession = deployed.headers
    .getSetCookie()
    .find((entry) => entry.includes("session_token="));
  expect(deployedSession).toStartWith("__Secure-better-auth.session_token=");
  expect(deployedSession).toContain("; Secure");

  const local = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ email: DEPLOYED_EMAIL, password: PASSWORD }),
    })
  );
  const localSession = local.headers
    .getSetCookie()
    .find((entry) => entry.includes("session_token="));
  expect(localSession).toStartWith("better-auth.session_token=");
  expect(localSession).not.toContain("Secure");
});
