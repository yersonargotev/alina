import { expect, test } from "bun:test";

import type { UserRole } from "@alina/db/schema/enums";
import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { auth } = await import("@alina/auth");
const { runCli } = await import("@alina/cli/cli");
const { createMcpEndpoint } = await import("../src/mcp/endpoint");
const { appRouter } = await import("../src/routers");
const { agentTools, defineTool, readOnly } = await import("../src/mcp/tools");
const { required, testSession } = await import("./sessions");
const { ORIGIN, authRequest, createStaffUser, signIn } =
  await import("./mcp-harness");

// A tool that exists only on this server: the CLI learns it from tools/list.
const pingTest = defineTool({
  name: "ping_test",
  title: "Ping",
  description: "Test tool that only this server has.",
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
  annotations: readOnly,
  run: async () => await Promise.resolve({ ok: true }),
  summarize: () => "pong",
});
const endpoint = createMcpEndpoint({
  tools: [...agentTools, pingTest],
  log: () => null,
});

/** A local Alina server: the MCP endpoint and Better Auth, in-process */
const server = (request: Request) =>
  new URL(request.url).pathname === "/mcp"
    ? endpoint(request)
    : auth.handler(request);

/** A keychain that lives in memory */
const memoryKeychain = () => {
  const entries = new Map<string, string>();
  return {
    entries,
    get: async (name: string) =>
      await Promise.resolve(entries.get(name) ?? null),
    set: async (name: string, value: string) => {
      entries.set(name, value);
      await Promise.resolve();
    },
    delete: async (name: string) => await Promise.resolve(entries.delete(name)),
  };
};
type Keychain = ReturnType<typeof memoryKeychain>;

/** Approves the device code the CLI printed, as the person in a browser */
const approveDevice = async (output: string, email: string) => {
  const userCode = /user_code=(?<code>[A-Z0-9]+)/.exec(output)?.groups?.code;
  if (!userCode) {
    throw new Error(`No device code in: ${output}`);
  }
  const cookie = await signIn(email);
  const claimed = await authRequest(`/api/auth/device?user_code=${userCode}`, {
    cookie,
  });
  expect(claimed.status).toBe(200);
  const approved = await authRequest("/api/auth/device/approve", {
    cookie,
    body: { userCode },
  });
  expect(approved.status).toBe(200);
};

/** Runs `alina ...args` against the local server */
const alina = async (
  args: string[],
  {
    keychain,
    approveAs,
    stdin = "",
    clockOffsetMs = 0,
  }: {
    keychain: Keychain;
    approveAs?: string;
    stdin?: string;
    clockOffsetMs?: number;
  }
) => {
  let stdout = "";
  let stderr = "";
  let approved = false;
  const code = await runCli(args, {
    env: { ALINA_URL: ORIGIN },
    fetch: async (input, init) =>
      await server(new Request(input.toString(), init)),
    keychain,
    readStdin: async () => await Promise.resolve(stdin),
    write: (text) => {
      stdout += text;
    },
    writeError: (text) => {
      stderr += text;
    },
    // Polling waits are where the person approves the code in a browser.
    sleep: async () => {
      if (approveAs && !approved) {
        approved = true;
        await approveDevice(stdout + stderr, approveAs);
      }
    },
    now: () => Date.now() + clockOffsetMs,
  });
  return { code, stdout, stderr };
};

const signedIn = async (role: UserRole) => {
  const person = await createStaffUser(role);
  const keychain = memoryKeychain();
  const login = await alina(["login"], { keychain, approveAs: person.email });
  expect(login.code).toBe(0);
  return { person, keychain };
};

test("alina login completes the device flow and whoami shows the user and role", async () => {
  const person = await createStaffUser("caja");
  const keychain = memoryKeychain();

  const login = await alina(["login"], { keychain, approveAs: person.email });

  expect(login.code).toBe(0);
  expect(login.stdout).toContain(`${ORIGIN}/device`);
  const whoami = await alina(["whoami"], { keychain });
  expect(whoami.code).toBe(0);
  expect(whoami.stdout).toContain(person.email);
  expect(whoami.stdout).toContain("Rol: caja");
});

const storedSchema = z.object({
  clientId: z.string(),
  tokens: z.object({ refreshToken: z.string() }),
});

test("alina logout removes the tokens from the keychain and revokes the refresh token", async () => {
  const { keychain } = await signedIn("mesera");
  const stored = storedSchema.parse(
    JSON.parse(keychain.entries.get(ORIGIN) ?? "null")
  );

  const logout = await alina(["logout"], { keychain });

  expect(logout.code).toBe(0);
  expect(keychain.entries.get(ORIGIN)).not.toContain(
    stored.tokens.refreshToken
  );
  const whoami = await alina(["whoami"], { keychain });
  expect(whoami.code).toBe(1);
  expect(whoami.stderr).toContain("alina login");
  const refreshed = await authRequest("/api/auth/oauth2/token", {
    form: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: stored.tokens.refreshToken,
      client_id: stored.clientId,
    }),
  });
  expect(refreshed.status).toBe(400);
});

const accessTokenIn = (keychain: Keychain) =>
  z
    .object({ tokens: z.object({ accessToken: z.string() }) })
    .parse(JSON.parse(keychain.entries.get(ORIGIN) ?? "null")).tokens
    .accessToken;

test("an expired access token is refreshed transparently", async () => {
  const { person, keychain } = await signedIn("cocina");
  const expired = accessTokenIn(keychain);

  const whoami = await alina(["whoami"], {
    keychain,
    clockOffsetMs: 2 * 60 * 60 * 1000,
  });

  expect(whoami.code).toBe(0);
  expect(whoami.stdout).toContain(person.email);
  expect(accessTokenIn(keychain)).not.toBe(expired);
});

test("alina tools lists the server's tools, including one added only on the server", async () => {
  const { keychain } = await signedIn("mesera");

  const listed = await alina(["tools"], { keychain });

  expect(listed.code).toBe(0);
  expect(listed.stdout).toContain("list_categories");
  expect(listed.stdout).toMatch(
    /ping_test +Test tool that only this server has\./
  );
});

test("alina list_categories --json prints the structured content", async () => {
  const { person, keychain } = await signedIn("mesera");
  const admin = appRouter.createCaller({
    session: testSession({ id: person.id, name: "Admin CLI", role: "admin" }),
  });
  const created = required(
    await admin.categories.create({ name: "Bebidas CLI" })
  );

  const listed = await alina(["list_categories", "--json"], { keychain });

  expect(listed.code).toBe(0);
  const { categories } = z
    .object({
      categories: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .parse(JSON.parse(listed.stdout));
  expect(categories).toContainEqual(
    expect.objectContaining({ id: created.id, name: "Bebidas CLI" })
  );
});

test("a write tool without operation_id gets one generated, and --input - reads stdin", async () => {
  const { person, keychain } = await signedIn("mesera");
  const admin = appRouter.createCaller({
    session: testSession({ id: person.id, name: "Admin CLI", role: "admin" }),
  });
  const category = required(
    await admin.categories.create({ name: "Tortas CLI" })
  );
  const cake = required(
    await admin.products.create({
      name: "Torta de chocolate CLI",
      price: 4500,
      categoryId: category.id,
    })
  );
  const request = JSON.stringify({
    customer_name: "Ana",
    customer_phone: "3001234567",
    fulfillment_date: "2030-01-15",
    fulfillment_channel: "pickup",
    lines: [{ product_id: cake.id, quantity: 2 }],
  });

  const confirmed = await alina(["confirm_encargo", "--input", "-", "--json"], {
    keychain,
    stdin: request,
  });

  expect(confirmed.code).toBe(0);
  const operationId = /operation_id: (?<id>\S+)/.exec(confirmed.stderr)?.groups
    ?.id;
  expect(operationId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  );
  const encargoSchema = z.object({ id: z.string(), customer_name: z.string() });
  const encargo = encargoSchema.parse(JSON.parse(confirmed.stdout));
  expect(encargo.customer_name).toBe("Ana");

  // Retrying with the printed operation_id returns the same encargo.
  const retried = await alina(
    [
      "confirm_encargo",
      "--input",
      "-",
      "--operation-id",
      operationId ?? "",
      "--json",
    ],
    { keychain, stdin: request }
  );
  expect(retried.code).toBe(0);
  expect(encargoSchema.parse(JSON.parse(retried.stdout)).id).toBe(encargo.id);
});

test("flags map to a tool's input fields", async () => {
  const { keychain } = await signedIn("admin");

  const created = await alina(
    ["create_category", "--name", "Panes CLI", "--sort-order", "3"],
    { keychain }
  );

  expect(created.code).toBe(0);
  expect(created.stdout).toMatch(/^Created category Panes CLI \(.+\)\.\n$/);
});

test("a refused call exits non-zero and prints the API's Spanish message", async () => {
  const { keychain } = await signedIn("cocina");

  const refused = await alina(["create_category", "--name", "Tortas"], {
    keychain,
  });

  expect(refused.code).not.toBe(0);
  expect(refused.stderr).toContain(
    "Rol 'cocina' no tiene acceso. Requiere: admin"
  );
});

test("an access token the server rejects is refreshed and the call retried", async () => {
  const { keychain } = await signedIn("caja");
  const stored = z
    .object({ tokens: z.object({}).loose() })
    .loose()
    .parse(JSON.parse(keychain.entries.get(ORIGIN) ?? "null"));
  keychain.entries.set(
    ORIGIN,
    JSON.stringify({
      ...stored,
      tokens: { ...stored.tokens, accessToken: "rejected-by-the-server" },
    })
  );

  const listed = await alina(["tools"], { keychain });

  expect(listed.code).toBe(0);
  expect(listed.stdout).toContain("list_categories");
});
