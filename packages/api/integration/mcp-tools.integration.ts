import { expect, test } from "bun:test";

import { z } from "zod";

import type { ToolCallLog } from "../src/mcp/endpoint";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { appRouter } = await import("../src/routers");
const { createMcpEndpoint } = await import("../src/mcp/endpoint");
const { authRequest, connectAgent, createStaffUser, signIn } =
  await import("./mcp-harness");
const { testSession, required } = await import("./sessions");

const categoriesSchema = z.object({
  categories: z.array(
    z.object({ id: z.string(), name: z.string(), isActive: z.boolean() })
  ),
});
const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
const textOf = (result: { content?: unknown }) =>
  z
    .array(z.object({ type: z.literal("text"), text: z.string() }))
    .parse(result.content)
    .map((block) => block.text)
    .join("\n");

// get_price_history is admin-only and update_category validates its input.
const priceHistoryArgs = { productId: crypto.randomUUID() };
const logged: ToolCallLog[] = [];
const endpoint = createMcpEndpoint({
  log: (entry) => logged.push(entry),
});

test("every role sees list_categories as a read-only tool with an output schema", async () => {
  for (const role of ["admin", "mesera", "cocina", "caja"] as const) {
    const { client } = await connectAgent(role, endpoint);
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === "list_categories")).toMatchObject(
      {
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
        },
        outputSchema: { type: "object" },
      }
    );
    await client.close();
  }
});

test("list_categories returns its categories as structured content plus a text summary", async () => {
  const { client, user } = await connectAgent("cocina", endpoint);
  const admin = appRouter.createCaller({
    session: testSession({ id: user.id, name: "Cocina", role: "admin" }),
  });
  const cakes = required(await admin.categories.create({ name: "Tortas" }));
  const retired = required(
    await admin.categories.create({ name: "Temporada" })
  );
  await admin.categories.update({ id: retired.id, isActive: false });

  const result = await client.callTool({
    name: "list_categories",
    arguments: {},
  });

  expect(result.isError).toBeFalsy();
  const { categories } = categoriesSchema.parse(result.structuredContent);
  expect(categories).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: cakes.id, name: "Tortas", isActive: true }),
      expect.objectContaining({
        id: retired.id,
        name: "Temporada",
        isActive: false,
      }),
    ])
  );
  expect(textOf(result)).toContain("Tortas");
  expect(textOf(result)).toContain("Temporada (inactive)");
  await client.close();
});

test("a forbidden API call is a tool error that keeps the API's Spanish message", async () => {
  const { client } = await connectAgent("mesera", endpoint);

  const result = await client.callTool({
    name: "get_price_history",
    arguments: priceHistoryArgs,
  });

  expect(result.isError).toBe(true);
  expect(textOf(result)).toBe("Rol 'mesera' no tiene acceso. Requiere: admin");
  expect(errorSchema.parse(result.structuredContent).error.code).toBe(
    "FORBIDDEN"
  );
  await client.close();
});

test("validation and not-found errors stay distinguishable from forbidden ones", async () => {
  const { client } = await connectAgent("admin", endpoint);

  const invalid = await client.callTool({
    name: "update_category",
    arguments: { id: "no-es-un-uuid", name: "Tortas" },
  });
  const missing = await client.callTool({
    name: "update_category",
    arguments: { id: crypto.randomUUID(), name: "Tortas" },
  });

  expect(invalid.isError).toBe(true);
  expect(errorSchema.parse(invalid.structuredContent).error.code).toBe(
    "BAD_REQUEST"
  );
  expect(missing.isError).toBe(true);
  expect(errorSchema.parse(missing.structuredContent).error).toEqual({
    code: "NOT_FOUND",
    message: "Categoría no encontrada",
  });
  await client.close();
});

test("a role change takes effect on the next call with the same token", async () => {
  const { client, user } = await connectAgent("mesera", endpoint);
  expect(
    (
      await client.callTool({
        name: "get_price_history",
        arguments: priceHistoryArgs,
      })
    ).isError
  ).toBe(true);

  const admin = await createStaffUser("admin");
  const promoted = await authRequest("/api/auth/admin/set-role", {
    cookie: await signIn(admin.email),
    body: { userId: user.id, role: "admin" },
  });
  expect(promoted.status).toBe(200);

  const result = await client.callTool({
    name: "get_price_history",
    arguments: priceHistoryArgs,
  });
  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toEqual({ entries: [] });
  await client.close();
});

test("each tool call emits one structured log line with user, client, tool, outcome and duration", async () => {
  const { client, user, clientId } = await connectAgent("mesera", endpoint);
  const before = logged.length;

  await client.callTool({ name: "list_categories", arguments: {} });
  await client.callTool({
    name: "get_price_history",
    arguments: priceHistoryArgs,
  });

  expect(logged.slice(before)).toEqual([
    {
      event: "mcp_tool_call",
      userId: user.id,
      clientId,
      tool: "list_categories",
      outcome: "ok",
      durationMs: expect.any(Number),
    },
    {
      event: "mcp_tool_call",
      userId: user.id,
      clientId,
      tool: "get_price_history",
      outcome: "FORBIDDEN",
      durationMs: expect.any(Number),
    },
  ]);
  await client.close();
});
