import { createHash, randomBytes, randomUUID } from "node:crypto";

import { auth } from "@alina/auth";
import { userRoles } from "@alina/db/schema/enums";
import type { UserRole } from "@alina/db/schema/enums";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { z } from "zod";

import { createMcpEndpoint } from "../src/mcp/endpoint";

export const ORIGIN = "http://localhost:3001";
export const MCP_URL = `${ORIGIN}/mcp`;
const PASSWORD = "Alina.312";
// A native client's loopback callback, as Claude Code and Cursor register.
export const REDIRECT_URI = "http://127.0.0.1:33418/callback";

type McpEndpoint = ReturnType<typeof createMcpEndpoint>;

export const ROLES: readonly UserRole[] = userRoles;

const clientSchema = z.object({ client_id: z.string() });
const redirectSchema = z.object({ url: z.string() });
const tokenSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
});
const createdUserSchema = z.object({
  user: z.object({ id: z.string(), email: z.string() }),
});

/** A request to the auth handler as a browser on the app's origin sends it */
export const authRequest = (
  path: string,
  init: { body?: unknown; form?: URLSearchParams; cookie?: string } = {}
) => {
  const headers = new Headers({ origin: ORIGIN });
  if (init.cookie) {
    headers.set("cookie", init.cookie);
  }
  let body: string | undefined;
  if (init.form) {
    headers.set("content-type", "application/x-www-form-urlencoded");
    body = init.form.toString();
  } else if (init.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.body);
  }
  return auth.handler(
    new Request(`${ORIGIN}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body,
      redirect: "manual",
    })
  );
};

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");

/** A staff member who can sign in with a password */
export const createStaffUser = async (role: UserRole) => {
  const email = `${role}-${randomUUID()}@example.test`;
  const created = await auth.api.createUser({
    body: { email, password: PASSWORD, name: `Agente ${role}`, role },
  });
  return createdUserSchema.parse(created).user;
};

/** The session cookie of a signed-in staff member */
export const signIn = async (email: string) => {
  const response = await authRequest("/api/auth/sign-in/email", {
    body: { email, password: PASSWORD },
  });
  if (!response.ok) {
    throw new Error(`Sign-in failed with ${response.status}`);
  }
  return cookieOf(response);
};

const base64url = (bytes: Buffer) => bytes.toString("base64url");

/** Registers a public MCP client the way Claude Code and Cursor do */
export const registerClient = async (name = "Agente de prueba") => {
  const registered = await authRequest("/api/auth/oauth2/register", {
    body: {
      client_name: name,
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  return clientSchema.parse(await registered.json()).client_id;
};

/**
 * Starts an authorization request for a signed-in person. Better Auth
 * answers with a redirect: to the consent page, or straight back to the
 * client with a code when the person already consented.
 */
export const authorizeClient = async (clientId: string, cookie: string) => {
  const verifier = base64url(randomBytes(32));
  const authorize = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "openid offline_access",
    state: randomUUID(),
    code_challenge: base64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    resource: MCP_URL,
  });
  const authorized = await authRequest(
    `/api/auth/oauth2/authorize?${authorize.toString()}`,
    { cookie }
  );
  const redirect = new URL(authorized.headers.get("location") ?? "", ORIGIN);
  return { redirect, verifier };
};

const tokenRequest = (form: Record<string, string>) =>
  authRequest("/api/auth/oauth2/token", {
    form: new URLSearchParams({ ...form, resource: MCP_URL }),
  });

/** Exchanges a refresh token, as a client does when its access token expires */
export const refreshAccessToken = (clientId: string, refreshToken: string) =>
  tokenRequest({
    grant_type: "refresh_token",
    client_id: clientId,
    refresh_token: refreshToken,
  });

/**
 * Runs the OAuth flow an MCP client runs: it registers itself (unless an
 * existing client is given), the person signs in and consents, and the client
 * exchanges the code (with PKCE) for tokens bound to the MCP endpoint.
 */
export const issueAccessToken = async (
  email: string,
  existingClientId?: string
) => {
  const clientId = existingClientId ?? (await registerClient());
  const cookie = await signIn(email);
  const { redirect: consentPage, verifier } = await authorizeClient(
    clientId,
    cookie
  );
  if (consentPage.pathname !== "/consent") {
    throw new Error(`Expected the consent page, got ${consentPage.href}`);
  }
  const consented = await authRequest("/api/auth/oauth2/consent", {
    cookie,
    body: { accept: true, oauth_query: consentPage.search.slice(1) },
  });
  const callback = new URL(redirectSchema.parse(await consented.json()).url);
  const token = await tokenRequest({
    grant_type: "authorization_code",
    code: callback.searchParams.get("code") ?? "",
    redirect_uri: REDIRECT_URI,
    client_id: clientId,
    code_verifier: verifier,
  });
  if (!token.ok) {
    throw new Error(`Token exchange failed: ${await token.text()}`);
  }
  const tokens = tokenSchema.parse(await token.json());
  return {
    clientId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
  };
};

const INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "raw", version: "1.0.0" },
  },
};

/** A raw 2025-era initialize POST to the endpoint */
export const postMcp = (endpoint: McpEndpoint, accessToken?: string) => {
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  });
  if (accessToken) {
    headers.set("authorization", `Bearer ${accessToken}`);
  }
  return endpoint(
    new Request(MCP_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(INITIALIZE),
    })
  );
};

/** The protocol revision a client speaks: 2026-07-28, or the 2025 era */
export type ProtocolEra = "modern" | "legacy";

/** An MCP client connected in-process to the endpoint with a bearer token */
export const connectClient = async (
  endpoint: McpEndpoint,
  accessToken: string,
  era: ProtocolEra = "modern"
) => {
  const client = new Client(
    { name: "alina-test", version: "1.0.0" },
    {
      versionNegotiation: {
        mode: era === "modern" ? { pin: "2026-07-28" } : "legacy",
      },
    }
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(MCP_URL), {
      fetch: (url, init) => endpoint(new Request(url.toString(), init)),
      requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    })
  );
  return client;
};

/**
 * A staff member of the given role with an MCP client connected through the
 * full OAuth flow: the harness every tool suite builds on.
 */
export const connectAgent = async (
  role: UserRole,
  endpoint: McpEndpoint = createMcpEndpoint(),
  era: ProtocolEra = "modern"
) => {
  const user = await createStaffUser(role);
  const { accessToken, clientId } = await issueAccessToken(user.email);
  const client = await connectClient(endpoint, accessToken, era);
  return { client, user, accessToken, clientId };
};

/** An MCP client connected through `connectAgent` */
export type AgentClient = Awaited<ReturnType<typeof connectClient>>;

type ToolResult = Awaited<ReturnType<AgentClient["callTool"]>>;

/** The structured content of a failed tool call */
export const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/** The text blocks of a tool result, joined */
export const textOf = (result: { content?: unknown }) =>
  z
    .array(z.object({ type: z.literal("text"), text: z.string() }))
    .parse(result.content)
    .map((block) => block.text)
    .join("\n");

/** Calls a tool, whatever its outcome */
export const callTool = async (
  client: AgentClient,
  name: string,
  args: object
): Promise<ToolResult> =>
  await client.callTool({ name, arguments: { ...args } });

/**
 * Calls a tool that must succeed and returns its structured content. A client
 * that has read tools/list checks it against the tool's output schema.
 */
export const succeeded = async (
  client: AgentClient,
  name: string,
  args: object
) => {
  const result = await callTool(client, name, args);
  if (result.isError) {
    throw new TypeError(`${name} failed: ${JSON.stringify(result.content)}`);
  }
  return result.structuredContent;
};

/** Calls a tool that must fail and returns its error code and message */
export const refused = async (
  client: AgentClient,
  name: string,
  args: object
) => {
  const result = await callTool(client, name, args);
  if (!result.isError) {
    throw new TypeError(`${name} succeeded: ${JSON.stringify(result.content)}`);
  }
  return errorSchema.parse(result.structuredContent).error;
};
