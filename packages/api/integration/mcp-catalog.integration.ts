import { expect, test } from "bun:test";

import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { appRouter } = await import("../src/routers");
const { connectAgent } = await import("./mcp-harness");
const { required, testSession } = await import("./sessions");

type AgentClient = Awaited<ReturnType<typeof connectAgent>>["client"];

const reads = ["list_categories", "search_products", "get_price_history"];
const creates = [
  "create_category",
  "create_product",
  "create_option_group",
  "create_option",
];
const updates = [
  "update_category",
  "update_product",
  "set_product_availability",
  "update_option_group",
  "update_option",
];

const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/**
 * Calls a tool that must succeed. The client checks the structured content
 * against the output schema from tools/list, so every result asserted here
 * matches its schema.
 */
const call = async (
  client: AgentClient,
  name: string,
  args: Record<string, unknown>
) => {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    throw new TypeError(`${name} failed: ${JSON.stringify(result.content)}`);
  }
  return result.structuredContent;
};

/** The id of the one record a write tool returns, e.g. `{ product: {...} }` */
const idOf = (content: unknown) => {
  const [record] = Object.values(
    z.record(z.string(), z.object({ id: z.string() })).parse(content)
  );
  return record?.id ?? "";
};

/** An agent whose client has read the tool list, so it validates results */
const agent = async (role: "admin" | "mesera" | "cocina" | "caja") => {
  const connected = await connectAgent(role);
  await connected.client.listTools();
  return connected;
};

test("tools/list offers every catalog tool with a description, an output schema and its hints", async () => {
  const { client } = await agent("mesera");
  const { tools } = await client.listTools();
  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  const expectTool = (
    name: string,
    hints: { readOnlyHint: boolean; idempotentHint: boolean }
  ) => {
    const tool = byName.get(name);
    expect(tool?.description?.length ?? 0).toBeGreaterThan(20);
    expect(tool).toMatchObject({
      outputSchema: { type: "object" },
      annotations: { ...hints, destructiveHint: false, openWorldHint: false },
    });
  };
  for (const name of reads) {
    expectTool(name, { readOnlyHint: true, idempotentHint: true });
  }
  for (const name of creates) {
    expectTool(name, { readOnlyHint: false, idempotentHint: false });
  }
  for (const name of updates) {
    expectTool(name, { readOnlyHint: false, idempotentHint: true });
  }
  await client.close();
});

test("an admin's agent builds a product with options, reprices it, withdraws it and reads its price history", async () => {
  const { client, user } = await agent("admin");

  const category = await call(client, "create_category", {
    name: "Tortas por encargo",
    color: "#E07A5F",
  });
  expect(category).toMatchObject({
    category: { name: "Tortas por encargo", isActive: true },
  });
  const categoryId = idOf(category);
  const product = await call(client, "create_product", {
    name: "Torta tres leches",
    description: "Bizcocho húmedo con merengue",
    sellingPrice: "45.5",
    categoryId,
  });
  expect(product).toMatchObject({
    product: {
      name: "Torta tres leches",
      sellingPrice: "45.50",
      categoryId,
      isAvailable: true,
      fulfillmentMode: "kitchen_required",
    },
  });
  const productId = idOf(product);
  const optionGroup = await call(client, "create_option_group", {
    productId,
    name: "Tamaño",
    minSelect: 1,
  });
  expect(optionGroup).toMatchObject({
    optionGroup: { productId, minSelect: 1, maxSelect: 1, isActive: true },
  });
  const optionGroupId = idOf(optionGroup);
  const option = await call(client, "create_option", {
    optionGroupId,
    name: "Grande",
    priceEffect: "12.00",
  });
  expect(option).toMatchObject({
    option: { optionGroupId, priceEffect: "12.00", isAvailable: true },
  });
  const optionId = idOf(option);

  expect(
    await call(client, "update_product", {
      id: productId,
      sellingPrice: "48.00",
      reason: "Subió el costo de la leche",
    })
  ).toMatchObject({ product: { sellingPrice: "48.00" } });
  expect(
    await call(client, "update_option", {
      id: optionId,
      priceEffect: "15.25",
      reason: "Más relleno",
    })
  ).toMatchObject({ option: { priceEffect: "15.25" } });
  expect(
    await call(client, "update_option_group", {
      id: optionGroupId,
      name: "Tamaño de la torta",
      maxSelect: 2,
    })
  ).toMatchObject({
    optionGroup: { name: "Tamaño de la torta", maxSelect: 2 },
  });
  expect(
    await call(client, "update_category", { id: categoryId, name: "Tortas" })
  ).toMatchObject({ category: { name: "Tortas" } });

  for (const _attempt of [1, 2]) {
    expect(
      await call(client, "set_product_availability", {
        id: productId,
        isAvailable: false,
      })
    ).toMatchObject({ product: { isAvailable: false } });
  }

  expect(await call(client, "search_products", { categoryId })).toEqual({
    products: [],
  });
  expect(
    await call(client, "search_products", { categoryId, onlyAvailable: false })
  ).toMatchObject({
    products: [
      {
        id: productId,
        sellingPrice: "48.00",
        isAvailable: false,
        category: { id: categoryId, name: "Tortas" },
        optionGroups: [
          {
            id: optionGroupId,
            name: "Tamaño de la torta",
            options: [{ id: optionId, priceEffect: "15.25" }],
          },
        ],
      },
    ],
  });

  const history = await call(client, "get_price_history", { productId });
  const { entries } = z
    .object({
      entries: z.array(
        z.object({
          subjectName: z.string(),
          previousAmount: z.string().nullable(),
          newAmount: z.string(),
        })
      ),
    })
    .parse(history);
  expect(
    entries.map((entry) => [
      entry.subjectName,
      entry.previousAmount,
      entry.newAmount,
    ])
  ).toEqual(
    expect.arrayContaining([
      ["Torta tres leches", null, "45.50"],
      ["Torta tres leches", "45.50", "48.00"],
      ["Grande", null, "12.00"],
      ["Grande", "12.00", "15.25"],
    ])
  );
  expect(entries).toHaveLength(4);
  expect(history).toMatchObject({
    entries: expect.arrayContaining([
      expect.objectContaining({
        optionId,
        newAmount: "15.25",
        reason: "Más relleno",
        actorId: user.id,
        currency: "USD",
      }),
    ]),
  });
  await client.close();
});

test("every role can list categories and search products by part of their name", async () => {
  const admin = appRouter.createCaller({
    session: testSession({
      id: (await connectAgent("admin")).user.id,
      name: "Catalog admin",
      role: "admin",
    }),
  });
  const category = required(
    await admin.categories.create({ name: "Panadería salada" })
  );
  const empanada = await admin.products.create({
    name: "Empanada de pollo",
    price: 350,
    categoryId: category.id,
  });
  await admin.products.create({
    name: "Pan de bono",
    price: 150,
    categoryId: category.id,
  });

  for (const role of ["admin", "mesera", "cocina", "caja"] as const) {
    const { client } = await agent(role);
    const listed = await call(client, "list_categories", {});
    const found = await call(client, "search_products", { name: "PANADA" });

    expect(listed).toMatchObject({
      categories: expect.arrayContaining([
        expect.objectContaining({ id: category.id }),
      ]),
    });
    expect(found).toEqual({
      products: [
        expect.objectContaining({
          id: empanada.id,
          name: "Empanada de pollo",
          sellingPrice: "3.50",
        }),
      ],
    });
    await client.close();
  }
});

test("cocina, mesera and caja agents are refused every catalog write with the API's Spanish message", async () => {
  const { client: adminClient } = await agent("admin");
  const categoryId = idOf(
    await call(adminClient, "create_category", { name: "Solo administración" })
  );
  const productId = idOf(
    await call(adminClient, "create_product", {
      name: "Galleta de avena",
      sellingPrice: "2.00",
      categoryId,
    })
  );
  const optionGroupId = idOf(
    await call(adminClient, "create_option_group", {
      productId,
      name: "Cobertura",
    })
  );
  const optionId = idOf(
    await call(adminClient, "create_option", {
      optionGroupId,
      name: "Chocolate",
    })
  );
  await adminClient.close();

  const writes: [string, Record<string, unknown>][] = [
    ["create_category", { name: "Intrusa" }],
    ["update_category", { id: categoryId, name: "Intrusa" }],
    ["create_product", { name: "Intruso", sellingPrice: "1.00", categoryId }],
    ["update_product", { id: productId, sellingPrice: "0.50" }],
    ["set_product_availability", { id: productId, isAvailable: false }],
    ["create_option_group", { productId, name: "Intruso" }],
    ["update_option_group", { id: optionGroupId, name: "Intruso" }],
    ["create_option", { optionGroupId, name: "Intruso" }],
    ["update_option", { id: optionId, priceEffect: "9.00" }],
  ];
  for (const role of ["cocina", "mesera", "caja"] as const) {
    const { client } = await agent(role);
    for (const [name, args] of writes) {
      const result = await client.callTool({ name, arguments: args });
      expect({ name, isError: result.isError }).toEqual({
        name,
        isError: true,
      });
      expect(errorSchema.parse(result.structuredContent).error).toEqual({
        code: "FORBIDDEN",
        message: `Rol '${role}' no tiene acceso. Requiere: admin`,
      });
    }
    await client.close();
  }
});
