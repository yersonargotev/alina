import { afterEach, expect, mock, spyOn, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { auth } = await import("@alina/auth");
const { createMcpEndpoint } = await import("../src/mcp/endpoint");
const {
  MCP_URL,
  ORIGIN,
  REDIRECT_URI,
  authRequest,
  authorizeClient,
  connectAgent,
  connectClient,
  createStaffUser,
  issueAccessToken,
  postMcp,
  refreshAccessToken,
  signIn,
} = await import("./mcp-harness");

const endpoint = createMcpEndpoint();
const RESOURCE_METADATA = `${ORIGIN}/.well-known/oauth-protected-resource/mcp`;

const wellKnown = async (path: string) => {
  const response = await auth.handler(new Request(`${ORIGIN}${path}`));
  return { status: response.status, json: await response.json() };
};

test("the protected-resource metadata names the endpoint and its authorization server", async () => {
  const metadata = await wellKnown("/.well-known/oauth-protected-resource/mcp");
  expect(metadata.status).toBe(200);
  expect(metadata.json).toMatchObject({
    resource: MCP_URL,
    authorization_servers: [`${ORIGIN}/api/auth`],
    bearer_methods_supported: ["header"],
  });
});

test("the authorization-server metadata offers public registration, PKCE S256 and refresh tokens", async () => {
  const metadata = await wellKnown(
    "/.well-known/oauth-authorization-server/api/auth"
  );
  expect(metadata.status).toBe(200);
  expect(metadata.json).toMatchObject({
    issuer: `${ORIGIN}/api/auth`,
    authorization_endpoint: `${ORIGIN}/api/auth/oauth2/authorize`,
    token_endpoint: `${ORIGIN}/api/auth/oauth2/token`,
    registration_endpoint: `${ORIGIN}/api/auth/oauth2/register`,
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: expect.arrayContaining(["none"]),
    grant_types_supported: expect.arrayContaining([
      "authorization_code",
      "refresh_token",
    ]),
    client_id_metadata_document_supported: true,
  });
});

afterEach(() => {
  mock.restore();
});

/** Serves client metadata documents in place of the network */
const serveMetadataDocuments = (documents: Record<string, unknown>) =>
  spyOn(globalThis, "fetch").mockImplementation(
    mock(async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input);
      const document = documents[url];
      return await Promise.resolve(
        document === undefined
          ? new Response("Not found", { status: 404 })
          : Response.json(document)
      );
    }) as unknown as typeof fetch
  );

test("a client identified by its metadata document URL is authorized without registering", async () => {
  const clientId = "https://agent.example.com/oauth/client.json";
  serveMetadataDocuments({
    [clientId]: {
      client_id: clientId,
      client_name: "Agente con documento",
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  const agent = await createStaffUser("mesera");
  const { accessToken } = await issueAccessToken(agent.email, clientId);

  const client = await connectClient(endpoint, accessToken);
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toContain("list_categories");
  await client.close();
});

test("a metadata document URL on a local-only host is never fetched", async () => {
  const fetchSpy = serveMetadataDocuments({});
  const agent = await createStaffUser("mesera");
  const { redirect } = await authorizeClient(
    "https://router.internal/client.json",
    await signIn(agent.email)
  );
  expect(redirect.pathname).not.toBe("/consent");
  expect(redirect.searchParams.get("code")).toBeNull();
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("access tokens last an hour and a used refresh token cannot be used again", async () => {
  const agent = await createStaffUser("caja");
  const { clientId, refreshToken } = await issueAccessToken(agent.email);
  const rotated = await refreshAccessToken(clientId, refreshToken ?? "");
  expect(rotated.status).toBe(200);
  expect(await rotated.json()).toMatchObject({
    expires_in: 3600,
    refresh_token: expect.any(String),
  });

  const replayed = await refreshAccessToken(clientId, refreshToken ?? "");
  expect(replayed.status).toBe(400);
  expect(await replayed.json()).toMatchObject({ error: "invalid_grant" });
});

test("a request without a token is answered 401 with a challenge pointing to the protected-resource metadata", async () => {
  const response = await postMcp(endpoint);
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toContain(
    `resource_metadata="${RESOURCE_METADATA}"`
  );
});

test("a token issued through the OAuth flow lists the tools", async () => {
  const { client } = await connectAgent("mesera", endpoint);
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toContain("list_categories");
  await client.close();
});

test("a token for a user banned after it was issued is rejected on the next call", async () => {
  const agent = await createStaffUser("cocina");
  const { accessToken } = await issueAccessToken(agent.email);
  expect((await postMcp(endpoint, accessToken)).status).toBe(200);

  const admin = await createStaffUser("admin");
  const banned = await authRequest("/api/auth/admin/ban-user", {
    cookie: await signIn(admin.email),
    body: { userId: agent.id, banReason: "Prueba" },
  });
  expect(banned.status).toBe(200);

  const rejected = await postMcp(endpoint, accessToken);
  expect(rejected.status).toBe(403);
  expect(await rejected.json()).toMatchObject({
    error: { message: "Tu usuario está bloqueado" },
  });
});

test("a token signed by Alina for another audience is rejected", async () => {
  const agent = await createStaffUser("admin");
  const { clientId } = await issueAccessToken(agent.email);
  const signFor = async (audience: string) =>
    (
      await auth.api.signJWT({
        body: {
          payload: {
            sub: agent.id,
            azp: clientId,
            iss: `${ORIGIN}/api/auth`,
            aud: audience,
          },
        },
      })
    ).token;

  expect((await postMcp(endpoint, await signFor(MCP_URL))).status).toBe(200);
  const response = await postMcp(
    endpoint,
    await signFor(`${ORIGIN}/api/other`)
  );
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toContain("invalid_token");
});

test("clients on the 2026-07-28 revision and on the 2025 era both list the tools", async () => {
  for (const era of ["modern", "legacy"] as const) {
    const { client } = await connectAgent("caja", endpoint, era);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain("list_categories");
    await client.close();
  }
});
