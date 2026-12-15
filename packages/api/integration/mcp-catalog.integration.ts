import { expect, test } from "bun:test";

import type { UserRole } from "@alina/db/schema/enums";
import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { appRouter } = await import("../src/routers");
const { ROLES, connectAgent, errorSchema, succeeded } =
  await import("./mcp-harness");
const { required, testSession } = await import("./sessions");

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

/** The id of the one record a write tool returns, e.g. `{ product: {...} }` */
const idOf = (content: unknown) => {
  const [record] = Object.values(
    z.record(z.string(), z.object({ id: z.string() })).parse(content)
  );
  return record?.id ?? "";
};

/** An agent whose client has read the tool list, so it validates results */
const agent = async (role: UserRole) => {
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

  const category = await succeeded(client, "create_category", {
    name: "Tortas por encargo",
    color: "#E07A5F",
  });
  expect(category).toMatchObject({
    category: { name: "Tortas por encargo", is_active: true },
  });
  const categoryId = idOf(category);
  const product = await succeeded(client, "create_product", {
    name: "Torta tres leches",
    description: "Bizcocho húmedo con merengue",
    selling_price: "45.5",
    category_id: categoryId,
  });
  expect(product).toMatchObject({
    product: {
      name: "Torta tres leches",
      selling_price: "45.50",
      category_id: categoryId,
      is_available: true,
      fulfillment_mode: "kitchen_required",
    },
  });
  const productId = idOf(product);
  const optionGroup = await succeeded(client, "create_option_group", {
    product_id: productId,
    name: "Tamaño",
    min_select: 1,
  });
  expect(optionGroup).toMatchObject({
    option_group: {
      product_id: productId,
      min_select: 1,
      max_select: 1,
      is_active: true,
    },
  });
  const optionGroupId = idOf(optionGroup);
  const option = await succeeded(client, "create_option", {
    option_group_id: optionGroupId,
    name: "Grande",
    price_effect: "12.00",
  });
  expect(option).toMatchObject({
    option: {
      option_group_id: optionGroupId,
      price_effect: "12.00",
      is_available: true,
    },
  });
  const optionId = idOf(option);

  expect(
    await succeeded(client, "update_product", {
      id: productId,
      selling_price: "48.00",
      reason: "Subió el costo de la leche",
    })
  ).toMatchObject({ product: { selling_price: "48.00" } });
  expect(
    await succeeded(client, "update_option", {
      id: optionId,
      price_effect: "15.25",
      reason: "Más relleno",
    })
  ).toMatchObject({ option: { price_effect: "15.25" } });
  expect(
    await succeeded(client, "update_option_group", {
      id: optionGroupId,
      name: "Tamaño de la torta",
      max_select: 2,
    })
  ).toMatchObject({
    option_group: { name: "Tamaño de la torta", max_select: 2 },
  });
  expect(
    await succeeded(client, "update_category", {
      id: categoryId,
      name: "Tortas",
    })
  ).toMatchObject({ category: { name: "Tortas" } });

  expect(
    await succeeded(client, "set_product_availability", {
      id: productId,
      is_available: true,
    })
  ).toMatchObject({ product: { is_available: true } });
  for (const _attempt of [1, 2]) {
    expect(
      await succeeded(client, "set_product_availability", {
        id: productId,
        is_available: false,
      })
    ).toMatchObject({ product: { is_available: false } });
  }

  expect(
    await succeeded(client, "search_products", { category_id: categoryId })
  ).toEqual({
    products: [],
  });
  expect(
    await succeeded(client, "search_products", {
      category_id: categoryId,
      only_available: false,
    })
  ).toMatchObject({
    products: [
      {
        id: productId,
        selling_price: "48.00",
        is_available: false,
        category: { id: categoryId, name: "Tortas" },
        option_groups: [
          {
            id: optionGroupId,
            name: "Tamaño de la torta",
            options: [{ id: optionId, price_effect: "15.25" }],
          },
        ],
      },
    ],
  });

  const history = await succeeded(client, "get_price_history", {
    product_id: productId,
  });
  const { entries } = z
    .object({
      entries: z.array(
        z.object({
          subject_name: z.string(),
          previous_amount: z.string().nullable(),
          new_amount: z.string(),
        })
      ),
    })
    .parse(history);
  expect(
    entries.map((entry) => [
      entry.subject_name,
      entry.previous_amount,
      entry.new_amount,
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
        option_id: optionId,
        new_amount: "15.25",
        reason: "Más relleno",
        actor_id: user.id,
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

  for (const role of ROLES) {
    const { client } = await agent(role);
    const listed = await succeeded(client, "list_categories", {});
    const found = await succeeded(client, "search_products", {
      name: "PANADA",
    });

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
          selling_price: "3.50",
        }),
      ],
    });
    await client.close();
  }
});

test("cocina, mesera and caja agents are refused every catalog write with the API's Spanish message", async () => {
  const { client: adminClient } = await agent("admin");
  const categoryId = idOf(
    await succeeded(adminClient, "create_category", {
      name: "Solo administración",
    })
  );
  const productId = idOf(
    await succeeded(adminClient, "create_product", {
      name: "Galleta de avena",
      selling_price: "2.00",
      category_id: categoryId,
    })
  );
  const optionGroupId = idOf(
    await succeeded(adminClient, "create_option_group", {
      product_id: productId,
      name: "Cobertura",
    })
  );
  const optionId = idOf(
    await succeeded(adminClient, "create_option", {
      option_group_id: optionGroupId,
      name: "Chocolate",
    })
  );
  await adminClient.close();

  const writes: [string, Record<string, unknown>][] = [
    ["create_category", { name: "Intrusa" }],
    ["update_category", { id: categoryId, name: "Intrusa" }],
    [
      "create_product",
      { name: "Intruso", selling_price: "1.00", category_id: categoryId },
    ],
    ["update_product", { id: productId, selling_price: "0.50" }],
    ["set_product_availability", { id: productId, is_available: false }],
    // Already available: setting it again changes nothing, but is a write.
    ["set_product_availability", { id: productId, is_available: true }],
    ["create_option_group", { product_id: productId, name: "Intruso" }],
    ["update_option_group", { id: optionGroupId, name: "Intruso" }],
    ["create_option", { option_group_id: optionGroupId, name: "Intruso" }],
    ["update_option", { id: optionId, price_effect: "9.00" }],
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
