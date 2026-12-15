import { expect, test } from "bun:test";

import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { appRouter } = await import("../src/routers");
const { createMcpEndpoint } = await import("../src/mcp/endpoint");
const {
  MCP_URL,
  authRequest,
  authorizeClient,
  createStaffUser,
  issueAccessToken,
  postMcp,
  refreshAccessToken,
  registerClient,
  signIn,
} = await import("./mcp-harness");
const { testSession } = await import("./sessions");

const endpoint = createMcpEndpoint();

const callerFor = (user: { id: string }) =>
  appRouter.createCaller({
    session: testSession({
      id: user.id,
      name: `Persona ${user.id}`,
      role: "mesera",
    }),
  });

test("after connecting an MCP client, the person's connected apps list it with its consent date", async () => {
  const person = await createStaffUser("mesera");
  const before = Date.now();
  const { clientId } = await issueAccessToken(person.email);

  const apps = await callerFor(person).connectedApps.list();

  expect(apps).toHaveLength(1);
  expect(apps[0]).toMatchObject({ clientId, name: "Agente de prueba" });
  expect(apps[0]?.connectedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
  expect(apps[0]?.lastUsedAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
});

test("revoking an app rejects its next MCP call with 401 and its refresh token stops working", async () => {
  const person = await createStaffUser("caja");
  const { accessToken, clientId, refreshToken } = await issueAccessToken(
    person.email
  );
  expect((await postMcp(endpoint, accessToken)).status).toBe(200);

  await callerFor(person).connectedApps.revoke({ clientId });

  const rejected = await postMcp(endpoint, accessToken);
  expect(rejected.status).toBe(401);
  expect(rejected.headers.get("www-authenticate")).toContain(
    'error="invalid_token"'
  );
  expect(rejected.headers.get("www-authenticate")).toContain(
    `resource_metadata="${new URL("/.well-known/oauth-protected-resource/mcp", MCP_URL).href}"`
  );
  const refreshed = await refreshAccessToken(clientId, refreshToken ?? "");
  expect(refreshed.status).toBe(400);
  expect(await callerFor(person).connectedApps.list()).toEqual([]);
});

test("reconnecting after a revocation asks for consent again", async () => {
  const person = await createStaffUser("cocina");
  const { clientId } = await issueAccessToken(person.email);
  const cookie = await signIn(person.email);
  const beforeRevoking = await authorizeClient(clientId, cookie);
  expect(beforeRevoking.redirect.pathname).not.toBe("/consent");

  await callerFor(person).connectedApps.revoke({ clientId });

  const afterRevoking = await authorizeClient(clientId, cookie);
  expect(afterRevoking.redirect.pathname).toBe("/consent");
  const reconnected = await issueAccessToken(person.email, clientId);
  expect((await postMcp(endpoint, reconnected.accessToken)).status).toBe(200);
});

test("a person sees and revokes only their own connected apps", async () => {
  const owner = await createStaffUser("admin");
  const other = await createStaffUser("mesera");
  const clientId = await registerClient("Cliente compartido");
  const { accessToken } = await issueAccessToken(owner.email, clientId);

  expect(await callerFor(other).connectedApps.list()).toEqual([]);
  await callerFor(other).connectedApps.revoke({ clientId });

  expect((await postMcp(endpoint, accessToken)).status).toBe(200);
  expect(await callerFor(owner).connectedApps.list()).toMatchObject([
    { clientId, name: "Cliente compartido" },
  ]);
});

test("a banned person's app is refused even with a freshly refreshed token, and revoking it still works", async () => {
  const person = await createStaffUser("caja");
  const { clientId, refreshToken } = await issueAccessToken(person.email);
  const admin = await createStaffUser("admin");
  const banned = await authRequest("/api/auth/admin/ban-user", {
    cookie: await signIn(admin.email),
    body: { userId: person.id, banReason: "Prueba" },
  });
  expect(banned.status).toBe(200);

  const refreshed = await refreshAccessToken(clientId, refreshToken ?? "");
  expect(refreshed.status).toBe(200);
  const { access_token: fresh } = z
    .object({ access_token: z.string() })
    .parse(await refreshed.json());
  expect((await postMcp(endpoint, fresh)).status).toBe(403);
  expect(await callerFor(person).connectedApps.list()).toMatchObject([
    { clientId },
  ]);

  await callerFor(person).connectedApps.revoke({ clientId });
  expect(await callerFor(person).connectedApps.list()).toEqual([]);
});
