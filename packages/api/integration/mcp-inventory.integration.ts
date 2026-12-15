import { expect, test } from "bun:test";

import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { appRouter } = await import("../src/routers");
const { createMcpEndpoint } = await import("../src/mcp/endpoint");
const { connectAgent } = await import("./mcp-harness");
const { required, testSession } = await import("./sessions");

const ROLES = ["admin", "mesera", "cocina", "caja"] as const;
const INVENTORY_TOOLS = [
  "list_stock_items",
  "get_stock_item",
  "preview_future_demand",
  "get_recipe",
];
const endpoint = createMcpEndpoint();

const textOf = (result: { content?: unknown }) =>
  z
    .array(z.object({ type: z.literal("text"), text: z.string() }))
    .parse(result.content)
    .map((block) => block.text)
    .join("\n");

const adminFor = (userId: string) =>
  appRouter.createCaller({
    session: testSession({ id: userId, name: "Inventario", role: "admin" }),
  });

const isoDate = (offsetDays: number) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

/** A lot-tracked item with two good lots and one expired lot */
const seedFlour = async (admin: ReturnType<typeof adminFor>) => {
  const item = await admin.inventory.create({
    name: `Harina MCP ${crypto.randomUUID().slice(0, 8)}`,
    canonicalUnit: "g",
    increment: "0.5",
    lowStockThreshold: "100",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 3,
    purchaseUnits: [{ name: "g", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "g",
    quantity: "1750.5",
    totalCost: "12",
    source: "Proveedor MCP",
    lots: [
      {
        label: "Lote A",
        quantity: "1000",
        receivedDate: isoDate(-10),
        expiryDate: isoDate(30),
      },
      {
        label: "Lote B",
        quantity: "500.5",
        receivedDate: isoDate(-10),
        expiryDate: isoDate(2),
      },
      {
        label: "Lote vencido",
        quantity: "250",
        receivedDate: isoDate(-20),
        expiryDate: isoDate(-5),
      },
    ],
  });
  return item;
};

const plainItem = async (
  admin: ReturnType<typeof adminFor>,
  name: string,
  unit: "g" | "unit"
) =>
  await admin.inventory.create({
    name: `${name} ${crypto.randomUUID().slice(0, 8)}`,
    canonicalUnit: unit,
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [{ name: unit, factor: "1" }],
  });

/** A cake made from 200 g of flour and a box, with an extra-chocolate option */
const seedCake = async (admin: ReturnType<typeof adminFor>) => {
  const flour = await seedFlour(admin);
  const box = await plainItem(admin, "Caja MCP", "unit");
  const chocolate = await plainItem(admin, "Chocolate MCP", "g");
  const output = await plainItem(admin, "Torta lista MCP", "unit");
  const category = required(
    await admin.categories.create({ name: `Tortas ${crypto.randomUUID()}` })
  );
  const cake = required(
    await admin.products.create({
      name: "Torta de vainilla",
      price: 4500,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
    })
  );
  const group = required(
    await admin.products.createModifierGroup({
      productId: cake.id,
      name: "Extras",
    })
  );
  const extraChocolate = required(
    await admin.products.createModifier({
      groupId: required(group.id),
      name: "Extra chocolate",
      priceDelta: 500,
    })
  );
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: cake.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [
      { itemId: flour.id, quantity: "200", role: "ingredient" },
      { itemId: box.id, quantity: "1", role: "packaging" },
    ],
    optionEffects: [
      {
        modifierId: extraChocolate.id,
        kind: "extra",
        targetItemId: null,
        itemId: chocolate.id,
        quantity: "50",
        role: "ingredient",
      },
    ],
  });
  return { cake, flour, box, chocolate, output, extraChocolate };
};

test("every role sees the four inventory tools as read-only", async () => {
  for (const role of ROLES) {
    const { client } = await connectAgent(role, endpoint);
    const { tools } = await client.listTools();
    for (const name of INVENTORY_TOOLS) {
      expect(tools.find((tool) => tool.name === name)).toMatchObject({
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
        },
        outputSchema: { type: "object" },
      });
    }
    await client.close();
  }
});

test("list_stock_items reports the available stock the inventory screen shows", async () => {
  const { client, user } = await connectAgent("mesera", endpoint);
  const admin = adminFor(user.id);
  const flour = await seedFlour(admin);

  const result = await client.callTool({
    name: "list_stock_items",
    arguments: {},
  });

  expect(result.isError).toBeFalsy();
  const { items } = z
    .object({
      items: z.array(
        z.object({ id: z.string(), availableQuantity: z.string() }).loose()
      ),
    })
    .parse(result.structuredContent);
  const listed = items.find((item) => item.id === flour.id);
  const shown = (await admin.inventory.list({})).find(
    (item) => item.id === flour.id
  );
  expect(listed).toMatchObject({
    id: flour.id,
    name: flour.name,
    unit: "g",
    availableQuantity: "1500.500000",
    expiredQuantity: "250.000000",
    lowStock: false,
  });
  expect(listed?.availableQuantity).toBe(shown?.availableQuantity);
  expect(listed).not.toHaveProperty("valuation");
  expect(textOf(result)).toContain(`${flour.name}: 1500.5 g available`);
  await client.close();
});

test("get_stock_item lists the lots with their remaining quantities and expiry dates", async () => {
  const { client, user } = await connectAgent("cocina", endpoint);
  const flour = await seedFlour(adminFor(user.id));

  const result = await client.callTool({
    name: "get_stock_item",
    arguments: { id: flour.id },
  });

  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toMatchObject({
    item: {
      id: flour.id,
      unit: "g",
      availableQuantity: "1500.500000",
      expiredQuantity: "250.000000",
    },
  });
  const { lots } = z
    .object({ lots: z.array(z.object({}).loose()) })
    .parse(result.structuredContent);
  expect(lots).toEqual([
    {
      id: expect.any(String),
      label: "Lote vencido",
      receivedQuantity: "250.000000",
      remainingQuantity: "250.000000",
      receivedDate: isoDate(-20),
      expiryDate: isoDate(-5),
      status: "expired",
      expiresSoon: false,
    },
    {
      id: expect.any(String),
      label: "Lote B",
      receivedQuantity: "500.500000",
      remainingQuantity: "500.500000",
      receivedDate: isoDate(-10),
      expiryDate: isoDate(2),
      status: "usable",
      expiresSoon: true,
    },
    {
      id: expect.any(String),
      label: "Lote A",
      receivedQuantity: "1000.000000",
      remainingQuantity: "1000.000000",
      receivedDate: isoDate(-10),
      expiryDate: isoDate(30),
      status: "usable",
      expiresSoon: false,
    },
  ]);
  expect(textOf(result)).toContain(`Lote B: 500.5 g, expires ${isoDate(2)}`);
  await client.close();
});

test("get_stock_item on an unknown item is a tool error with the API's Spanish message", async () => {
  const { client } = await connectAgent("caja", endpoint);

  const result = await client.callTool({
    name: "get_stock_item",
    arguments: { id: crypto.randomUUID() },
  });

  expect(result.isError).toBe(true);
  expect(result.structuredContent).toEqual({
    error: { code: "NOT_FOUND", message: "Artículo no encontrado" },
  });
  await client.close();
});

test("get_recipe returns the published recipe of a recipe product", async () => {
  const { client, user } = await connectAgent("mesera", endpoint);
  const { cake, flour, box, chocolate, output, extraChocolate } =
    await seedCake(adminFor(user.id));

  const result = await client.callTool({
    name: "get_recipe",
    arguments: { productId: cake.id },
  });

  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toEqual({
    productId: cake.id,
    inventoryPolicy: "recipe",
    recipeStatus: "valid",
    revisionId: expect.any(String),
    yieldQuantity: "1.000000",
    outputItemId: output.id,
    components: [
      {
        itemId: flour.id,
        itemName: flour.name,
        unit: "g",
        quantity: "200.000000",
        role: "ingredient",
      },
      {
        itemId: box.id,
        itemName: box.name,
        unit: "unit",
        quantity: "1.000000",
        role: "packaging",
      },
    ],
    optionEffects: [
      {
        modifierId: extraChocolate.id,
        modifierName: "Extra chocolate",
        kind: "extra",
        itemId: chocolate.id,
        targetItemId: null,
        unit: "g",
        quantity: "50.000000",
        role: "ingredient",
      },
    ],
    issues: [],
  });
  expect(textOf(result)).toContain(`200 g ${flour.name}`);
  await client.close();
});

test("preview_future_demand reflects the requirements of confirmed encargos and ignores cancelled ones", async () => {
  const { client, user } = await connectAgent("caja", endpoint);
  const admin = adminFor(user.id);
  const { cake, flour, box, chocolate, extraChocolate } = await seedCake(admin);
  // Far enough ahead that no other suite's encargo falls in the range
  const day = isoDate(900);
  const confirm = async (quantity: number, withChocolate: boolean) =>
    await admin.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Lucía Gómez",
      customerPhone: "3005551234",
      fulfillmentDate: day,
      fulfillmentChannel: "pickup",
      items: [
        {
          productId: cake.id,
          quantity,
          modifiers: withChocolate ? [{ modifierId: extraChocolate.id }] : [],
        },
      ],
    });
  const plain = await confirm(1, false);
  const chocolatey = await confirm(2, true);
  const cancelled = await confirm(5, false);
  await admin.encargos.cancelUnprepared({
    operationId: crypto.randomUUID(),
    encargoId: cancelled.id,
    refundAmount: 0,
    reason: "El cliente ya no lo necesita",
  });

  const result = await client.callTool({
    name: "preview_future_demand",
    arguments: { from: day, to: day },
  });

  expect(result.isError).toBeFalsy();
  const demand = z
    .object({
      encargos: z.array(z.object({ id: z.string() }).loose()),
      products: z.array(z.object({}).loose()),
      items: z.array(z.object({ itemId: z.string() }).loose()),
    })
    .parse(result.structuredContent);
  expect(demand.encargos.map((row) => row.id).toSorted()).toEqual(
    [plain.id, chocolatey.id].toSorted()
  );
  expect(demand.products).toEqual([
    { productId: cake.id, productName: "Torta de vainilla", quantity: "3" },
  ]);
  const byItem = new Map(demand.items.map((row) => [row.itemId, row]));
  expect(byItem.get(flour.id)).toEqual({
    itemId: flour.id,
    itemName: flour.name,
    unit: "g",
    requiredQuantity: "600.000000",
    consumedQuantity: "0.000000",
    reservedQuantity: "0.000000",
    pendingQuantity: "600.000000",
    availableQuantity: "1500.500000",
    shortageQuantity: "0.000000",
  });
  expect(byItem.get(box.id)).toMatchObject({
    unit: "unit",
    requiredQuantity: "3.000000",
    availableQuantity: "0.000000",
    shortageQuantity: "3.000000",
  });
  expect(byItem.get(chocolate.id)).toMatchObject({
    requiredQuantity: "100.000000",
    shortageQuantity: "100.000000",
  });
  expect(demand.items).toHaveLength(3);
  expect(textOf(result)).toContain("2 open encargos.");
  expect(textOf(result)).toContain(
    `${chocolate.name}: 100 g required, short 100 g`
  );
  await client.close();
});

test("every role can call each inventory tool", async () => {
  for (const role of ROLES) {
    const { client, user } = await connectAgent(role, endpoint);
    const { cake, flour } = await seedCake(adminFor(user.id));
    const calls = [
      { name: "list_stock_items", arguments: {} },
      { name: "get_stock_item", arguments: { id: flour.id } },
      { name: "preview_future_demand", arguments: { from: isoDate(0) } },
      { name: "get_recipe", arguments: { productId: cake.id } },
    ];
    for (const call of calls) {
      const result = await client.callTool(call);
      expect({
        role,
        tool: call.name,
        isError: Boolean(result.isError),
      }).toEqual({ role, tool: call.name, isError: false });
    }
    await client.close();
  }
});
