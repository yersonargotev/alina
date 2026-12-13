import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
const { appRouter } = await import("../src/routers");

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
}

const adminId = "90000000-0000-4000-8000-000000000009";
function callerFor(role: "admin" | "mesera" | "cocina" | "caja") {
  return appRouter.createCaller({
    session: {
      user: {
        id: adminId,
        name: "Recipes",
        email: `${role}-recipes@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `recipes-${role}`,
        userId: adminId,
        token: `recipes-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
  });
}

const admin = callerFor("admin");
const mesera = callerFor("mesera");
const cocina = callerFor("cocina");

beforeAll(async () => {
  await db.insert(user).values({
    id: adminId,
    name: "Recipes admin",
    email: "recipes-admin@example.test",
    role: "admin",
  });
});

async function catalog(name: string) {
  const category = required(
    await admin.categories.create({ name: `Recipes ${name}` })
  );
  const product = required(
    await admin.products.create({
      name,
      price: 1000,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
    })
  );
  return { category, product };
}

async function item(
  name: string,
  increment = "1",
  unit: "g" | "ml" | "unit" = "unit"
) {
  return await admin.inventory.create({
    name,
    canonicalUnit: unit,
    increment,
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [{ name: unit, factor: "1" }],
  });
}

test("later recipe edits publish a new immutable revision", async () => {
  const { product } = await catalog("Cake");
  const flour = await item("Cake flour");
  const output = await item("Cake output");
  const first = {
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [
      { itemId: flour.id, quantity: "2", role: "ingredient" as const },
    ],
    optionEffects: [],
  };
  const published = await admin.inventory.publishRecipe(first);
  expect(published.revisionId).toBe(first.operationId);
  expect(await admin.inventory.publishRecipe(first)).toEqual(published);
  const second = {
    ...first,
    operationId: crypto.randomUUID(),
    components: [
      { itemId: flour.id, quantity: "3", role: "ingredient" as const },
    ],
  };
  const republished = await admin.inventory.publishRecipe(second);
  expect(republished.revisionId).toBe(second.operationId);
  expect(republished.revisionId).not.toBe(published.revisionId);
  expect(republished.components[0]?.quantity).toBe("3.000000");
  const original = await admin.inventory.recipe({ productId: product.id });
  expect(original.revisionId).toBe(second.operationId);
  expect(published.components[0]?.quantity).toBe("2.000000");
});

test("option extras, removals and substitutions aggregate shared demand", async () => {
  const { product } = await catalog("Drink");
  const milk = await item("Milk", "1", "ml");
  const oat = await item("Oat milk", "1", "ml");
  const cup = await item("Cup");
  const output = await item("Drink output");
  const group = required(
    await admin.products.createModifierGroup({
      productId: product.id,
      name: "Opciones",
    })
  );
  const groupId = required(group.id);
  const extra = required(
    await admin.products.createModifier({
      groupId,
      name: "Extra leche",
    })
  );
  const noCup = required(
    await admin.products.createModifier({
      groupId,
      name: "Sin vaso",
    })
  );
  const oatOption = required(
    await admin.products.createModifier({
      groupId,
      name: "Avena",
    })
  );
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [
      { itemId: milk.id, quantity: "100", role: "ingredient" },
      { itemId: cup.id, quantity: "1", role: "packaging" },
    ],
    optionEffects: [
      {
        modifierId: extra.id,
        kind: "extra",
        targetItemId: null,
        itemId: milk.id,
        quantity: "50",
        role: "ingredient",
      },
      {
        modifierId: noCup.id,
        kind: "remove",
        targetItemId: cup.id,
        itemId: null,
        quantity: null,
        role: null,
      },
      {
        modifierId: oatOption.id,
        kind: "substitute",
        targetItemId: milk.id,
        itemId: oat.id,
        quantity: "100",
        role: "ingredient",
      },
    ],
  });
  const demand = await admin.inventory.previewDemand({
    lines: [
      { productId: product.id, quantity: 2, modifierIds: [extra.id] },
      { productId: product.id, quantity: 1, modifierIds: [oatOption.id] },
      { productId: product.id, quantity: 1, modifierIds: [noCup.id] },
    ],
  });
  const expected = [
    { itemId: cup.id, quantity: "3.000000" },
    { itemId: milk.id, quantity: "400.000000" },
    { itemId: oat.id, quantity: "100.000000" },
  ].toSorted((left, right) => left.itemId.localeCompare(right.itemId));
  expect(demand.demand).toEqual(expected);
});

test("incompatible increments are rejected and yield conversions stay exact", async () => {
  const { product } = await catalog("Portion cake");
  const flour = await item("Portion flour", "0.1", "g");
  const output = await item("Portion output");
  await expect(
    admin.inventory.publishRecipe({
      operationId: crypto.randomUUID(),
      productId: product.id,
      yieldQuantity: "1",
      outputItemId: output.id,
      components: [{ itemId: flour.id, quantity: "0.15", role: "ingredient" }],
      optionEffects: [],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "8",
    outputItemId: output.id,
    components: [{ itemId: flour.id, quantity: "240", role: "ingredient" }],
    optionEffects: [],
  });
  const demand = await admin.inventory.previewDemand({
    lines: [{ productId: product.id, quantity: 1, modifierIds: [] }],
  });
  expect(demand.demand).toEqual([{ itemId: flour.id, quantity: "30.000000" }]);
});

test("cycles and archived required components are rejected", async () => {
  const { product } = await catalog("Cyclic");
  const output = await item("Cyclic output");
  await expect(
    admin.inventory.publishRecipe({
      operationId: crypto.randomUUID(),
      productId: product.id,
      yieldQuantity: "1",
      outputItemId: output.id,
      components: [
        { itemId: output.id, quantity: "1", role: "prepared_component" },
      ],
      optionEffects: [],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const nested = await catalog("Nested");
  const filling = await item("Filling output");
  const shell = await item("Shell output");
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: filling.id,
    components: [
      { itemId: shell.id, quantity: "1", role: "prepared_component" },
    ],
    optionEffects: [],
  });
  await expect(
    admin.inventory.publishRecipe({
      operationId: crypto.randomUUID(),
      productId: nested.product.id,
      yieldQuantity: "1",
      outputItemId: shell.id,
      components: [
        { itemId: filling.id, quantity: "1", role: "prepared_component" },
      ],
      optionEffects: [],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const archived = await item("Archived sugar");
  await admin.inventory.archive({ id: archived.id });
  const other = await catalog("Archived recipe");
  const otherOutput = await item("Archived output");
  await expect(
    admin.inventory.publishRecipe({
      operationId: crypto.randomUUID(),
      productId: other.product.id,
      yieldQuantity: "1",
      outputItemId: otherOutput.id,
      components: [{ itemId: archived.id, quantity: "1", role: "ingredient" }],
      optionEffects: [],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

test("a missing tracked recipe is visibly invalid rather than unlimited", async () => {
  const { product } = await catalog("Unfinished");
  await admin.inventory.setInventoryPolicy({
    productId: product.id,
    policy: "recipe",
  });
  const listed = (await admin.products.list({ onlyAvailable: false })).find(
    (row) => row.id === product.id
  );
  expect(listed?.inventoryPolicy).toBe("recipe");
  expect(listed?.recipeStatus).toBe("missing");
  expect(listed?.availableUnits).toBe("0");
  expect(listed?.stockCount).toBeNull();
});

test("compatibility identity distinguishes default and custom prepared configs", async () => {
  const { product } = await catalog("Custom cake");
  const flour = await item("Custom flour");
  const output = await item("Custom output");
  const group = required(
    await admin.products.createModifierGroup({
      productId: product.id,
      name: "Cobertura",
    })
  );
  const chocolate = required(
    await admin.products.createModifier({
      groupId: required(group.id),
      name: "Chocolate",
    })
  );
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: flour.id, quantity: "1", role: "ingredient" }],
    optionEffects: [],
  });
  const preview = await admin.inventory.previewDemand({
    lines: [
      { productId: product.id, quantity: 1, modifierIds: [] },
      {
        productId: product.id,
        quantity: 1,
        modifierIds: [chocolate.id],
      },
    ],
  });
  expect(preview.identities[0]?.compatibilityIdentity).toBe(`${product.id}:`);
  expect(preview.identities[1]?.compatibilityIdentity).toBe(
    `${product.id}:${chocolate.id}`
  );
  expect(preview.identities[0]?.compatibilityIdentity).not.toBe(
    preview.identities[1]?.compatibilityIdentity
  );
});

test("admin material estimates keep incomplete costs and never publish a menu price", async () => {
  const { product } = await catalog("Estimated");
  const flour = await item("Estimated flour", "1", "g");
  const box = await item("Estimated box");
  const output = await item("Estimated output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "g",
    quantity: "100",
    totalCost: null,
    source: "Opening",
    lots: [],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: box.id,
    purchaseUnit: "unit",
    quantity: "10",
    totalCost: "100",
    source: "Boxes",
    lots: [],
  });
  const published = await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [
      { itemId: flour.id, quantity: "10", role: "ingredient" },
      { itemId: box.id, quantity: "1", role: "packaging" },
    ],
    optionEffects: [],
  });
  expect(published.estimate?.status).toBe("incomplete");
  expect(published.estimate?.materialCost).toBeNull();
  expect(published.estimate?.marginOverMaterials).toBeNull();
  const listed = (await admin.products.list({ onlyAvailable: false })).find(
    (row) => row.id === product.id
  );
  expect(listed?.price).toBe(1000);
  expect(listed?.recipe?.estimate?.status).toBe("incomplete");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "g",
    quantity: "100",
    totalCost: "250",
    source: "Known flour",
    lots: [],
  });
  const complete = await admin.inventory.recipe({ productId: product.id });
  expect(complete.estimate?.status).toBe("incomplete");
  const after = (await admin.products.list({ onlyAvailable: false })).find(
    (row) => row.id === product.id
  );
  expect(after?.price).toBe(1000);
});

test("operational recipe projections omit admin-only costs", async () => {
  const { product } = await catalog("Ops cake");
  const flour = await item("Ops flour", "1", "g");
  const output = await item("Ops output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "g",
    quantity: "50",
    totalCost: "125.5",
    source: "Ops receipt",
    lots: [],
  });
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: flour.id, quantity: "10", role: "ingredient" }],
    optionEffects: [],
  });
  const adminRecipe = await admin.inventory.recipe({ productId: product.id });
  expect(adminRecipe.estimate?.status).toBe("complete");
  expect(adminRecipe.estimate?.materialCost).toBe("25.1000000000");
  expect(adminRecipe.estimate?.marginOverMaterials).toBe("974.9");
  for (const caller of [mesera, cocina]) {
    const recipe = await caller.inventory.recipe({ productId: product.id });
    expect(recipe.estimate).toBeNull();
    expect(recipe.components[0]?.quantity).toBe("10.000000");
    expect(JSON.stringify(recipe)).not.toContain("25.1000000000");
    expect(JSON.stringify(recipe)).not.toContain("974.9");
    const listed = (await caller.products.list({ onlyAvailable: false })).find(
      (row) => row.id === product.id
    );
    expect(listed?.recipe?.estimate).toBeNull();
    expect(JSON.stringify(listed?.recipe)).not.toContain("125.5");
  }
  await expect(
    mesera.inventory.publishRecipe({
      operationId: crypto.randomUUID(),
      productId: product.id,
      yieldQuantity: "1",
      outputItemId: output.id,
      components: [{ itemId: flour.id, quantity: "10", role: "ingredient" }],
      optionEffects: [],
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("conflicting publish retries are rejected and identical retries replay", async () => {
  const { product } = await catalog("Idempotent");
  const flour = await item("Idempotent flour");
  const output = await item("Idempotent output");
  const input = {
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [
      { itemId: flour.id, quantity: "1", role: "ingredient" as const },
    ],
    optionEffects: [] as [],
  };
  const first = await admin.inventory.publishRecipe(input);
  expect(await admin.inventory.publishRecipe(input)).toEqual(first);
  await expect(
    admin.inventory.publishRecipe({
      ...input,
      yieldQuantity: "2",
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("recipe policy stays independent of fulfillment and does not dual-write counters", async () => {
  const { product } = await catalog("Ready recipe");
  await admin.products.update({
    id: product.id,
    name: "Ready recipe",
    price: 1000,
    categoryId: product.categoryId,
    fulfillmentMode: "ready_to_serve",
  });
  const flour = await item("Ready flour");
  const output = await item("Ready output");
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: flour.id, quantity: "1", role: "ingredient" }],
    optionEffects: [],
  });
  const listed = (await admin.products.list({ onlyAvailable: false })).find(
    (row) => row.id === product.id
  );
  expect(listed?.fulfillmentMode).toBe("ready_to_serve");
  expect(listed?.inventoryPolicy).toBe("recipe");
  await expect(
    admin.products.updateStock({ id: product.id, stockCount: 8 })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const stock = await item("Physical stock");
  await expect(
    admin.inventory.activateDirectStock({
      productId: product.id,
      itemId: stock.id,
      quantityPerUnit: "1",
      operationId: crypto.randomUUID(),
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const untracked = await catalog("Explicit untracked");
  await admin.inventory.setInventoryPolicy({
    productId: untracked.product.id,
    policy: "untracked",
  });
  const untrackedRow = (
    await admin.products.list({ onlyAvailable: false })
  ).find((row) => row.id === untracked.product.id);
  expect(untrackedRow?.inventoryPolicy).toBe("untracked");
  expect(untrackedRow?.availableUnits).toBeNull();
  const mapped = await catalog("Still mapped");
  const mappedItem = await item("Mapped bread");
  await admin.inventory.activateDirectStock({
    productId: mapped.product.id,
    itemId: mappedItem.id,
    quantityPerUnit: "1",
    operationId: crypto.randomUUID(),
  });
  const mappedRow = (await admin.products.list({ onlyAvailable: false })).find(
    (row) => row.id === mapped.product.id
  );
  expect(mappedRow?.inventoryPolicy).toBe("direct_stock");
});
