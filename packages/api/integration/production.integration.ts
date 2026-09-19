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

const adminId = "a1000000-0000-4000-8000-000000000010";
function callerFor(role: "admin" | "mesera" | "cocina" | "caja") {
  return appRouter.createCaller({
    session: {
      user: {
        id: adminId,
        name: "Production",
        email: `${role}-production@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `production-${role}`,
        userId: adminId,
        token: `production-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
  });
}

const admin = callerFor("admin");
const cocina = callerFor("cocina");
const mesera = callerFor("mesera");

beforeAll(async () => {
  await db.insert(user).values({
    id: adminId,
    name: "Production admin",
    email: "production-admin@example.test",
    role: "admin",
  });
});

async function catalog(name: string) {
  const category = required(
    await admin.categories.create({ name: `Production ${name}` })
  );
  const product = required(
    await admin.products.create({
      name,
      price: 2000,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
    })
  );
  return { category, product };
}

async function item(
  name: string,
  options: {
    expiryTracked?: boolean;
    increment?: string;
    lotTracked?: boolean;
    unit?: "g" | "ml" | "unit";
  } = {}
) {
  const unit = options.unit ?? "unit";
  return await admin.inventory.create({
    name,
    canonicalUnit: unit,
    increment: options.increment ?? "1",
    lowStockThreshold: "0",
    lotTracked: options.lotTracked ?? false,
    expiryTracked: options.expiryTracked ?? false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: unit, factor: "1" }],
  });
}

async function publish(
  productId: string,
  outputItemId: string,
  components: { itemId: string; quantity: string }[],
  optionEffects: Parameters<
    typeof admin.inventory.publishRecipe
  >[0]["optionEffects"] = []
) {
  return await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId,
    yieldQuantity: "1",
    outputItemId,
    components: components.map((row) => ({
      ...row,
      role: "ingredient" as const,
    })),
    optionEffects,
  });
}

test("completed production posts inputs and actual output atomically", async () => {
  const { product } = await catalog("Completed cake");
  const flour = await item("Completed flour");
  const output = await item("Completed output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "unit",
    quantity: "10",
    totalCost: "100",
    source: "Mill",
    lots: [],
  });
  const recipe = await publish(product.id, output.id, [
    { itemId: flour.id, quantity: "4" },
  ]);
  const operationId = crypto.randomUUID();
  const recorded = await cocina.inventory.recordCompletedProduction({
    operationId,
    productId: product.id,
    recipeRevisionId: recipe.revisionId ?? undefined,
    quantity: 2,
    modifierIds: [],
    outputQuantity: "2",
    lots: [],
  });
  expect(recorded.status).toBe("completed");
  expect(recorded.recipeRevisionId).toBe(required(recipe.revisionId));
  expect(recorded.compatibilityIdentity).toBe(`${product.id}:`);
  expect(recorded.inputs[0]).toMatchObject({
    itemId: flour.id,
    quantity: "8.000000",
  });
  expect(recorded.consumedValue).toBeUndefined();
  expect(recorded.valuationStatus).toBeUndefined();
  expect(recorded.outputs[0]?.quantity).toBe("2.000000");
  const adminView = await admin.inventory.production({ id: recorded.id });
  expect(adminView.consumedValue).toBe("80.0000000000");
  expect(adminView.outputValue).toBe("80.0000000000");
  expect(adminView.lossValue).toBe("0.0000000000");
  expect(adminView.valuationStatus).toBe("complete");
  const flourDetail = await admin.inventory.detail({ id: flour.id });
  expect(flourDetail.physicalQuantity).toBe("2.000000");
  expect(flourDetail.valuation?.stockValue).toBe("20.0000000000");
  const outputDetail = await admin.inventory.detail({ id: output.id });
  expect(outputDetail.physicalQuantity).toBe("2.000000");
  expect(outputDetail.valuation?.stockValue).toBe("80.0000000000");
  expect(
    outputDetail.movements.some((row) => row.reason === "production_output")
  ).toBe(true);
  expect(
    await cocina.inventory.recordCompletedProduction({
      operationId,
      productId: product.id,
      recipeRevisionId: recipe.revisionId ?? undefined,
      quantity: 2,
      modifierIds: [],
      outputQuantity: "2",
      lots: [],
    })
  ).toMatchObject({ id: recorded.id, status: "completed" });
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("2.000000");
});

test("staged production consumes inputs once and completion receives only actual output", async () => {
  const { product } = await catalog("Staged tart");
  const flour = await item("Staged flour");
  const output = await item("Staged output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "unit",
    quantity: "6",
    totalCost: "60",
    source: "Mill",
    lots: [],
  });
  await publish(product.id, output.id, [{ itemId: flour.id, quantity: "3" }]);
  const startId = crypto.randomUUID();
  const started = await cocina.inventory.startProduction({
    operationId: startId,
    productId: product.id,
    quantity: 1,
    modifierIds: [],
  });
  expect(started.status).toBe("in_progress");
  expect(started.outputQuantity).toBeNull();
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("3.000000");
  expect(
    (await admin.inventory.detail({ id: output.id })).physicalQuantity
  ).toBe("0.000000");
  expect(
    await cocina.inventory.startProduction({
      operationId: startId,
      productId: product.id,
      quantity: 1,
      modifierIds: [],
    })
  ).toMatchObject({ id: started.id, status: "in_progress" });
  const completeId = crypto.randomUUID();
  const completed = await cocina.inventory.completeProduction({
    operationId: completeId,
    productionId: started.id,
    outputQuantity: "1",
    lots: [],
  });
  expect(completed.status).toBe("completed");
  expect(completed.completeOperationId).toBe(completeId);
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("3.000000");
  expect(
    (await admin.inventory.detail({ id: output.id })).physicalQuantity
  ).toBe("1.000000");
  expect(
    await cocina.inventory.completeProduction({
      operationId: completeId,
      productionId: started.id,
      outputQuantity: "1",
      lots: [],
    })
  ).toMatchObject({ id: started.id, status: "completed" });
  await expect(
    cocina.inventory.completeProduction({
      operationId: crypto.randomUUID(),
      productionId: started.id,
      outputQuantity: "1",
      lots: [],
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("partial and zero yields keep consumed-material loss without a second debit", async () => {
  const { product } = await catalog("Yield batch");
  const flour = await item("Yield flour");
  const output = await item("Yield output", { lotTracked: true });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "unit",
    quantity: "10",
    totalCost: "50",
    source: "Mill",
    lots: [],
  });
  await publish(product.id, output.id, [{ itemId: flour.id, quantity: "5" }]);
  const partial = await cocina.inventory.recordCompletedProduction({
    operationId: crypto.randomUUID(),
    productId: product.id,
    quantity: 1,
    modifierIds: [],
    outputQuantity: "1",
    lots: [
      {
        label: "Parcial",
        quantity: "1",
        receivedDate: "2026-09-18",
        expiryDate: "2026-09-25",
      },
    ],
  });
  const adminPartial = await admin.inventory.production({ id: partial.id });
  expect(adminPartial.consumedValue).toBe("25.0000000000");
  expect(adminPartial.outputValue).toBe("25.0000000000");
  expect(adminPartial.outputs[0]).toMatchObject({
    quantity: "1.000000",
    receivedDate: "2026-09-18",
    expiryDate: "2026-09-25",
    sourceLotIds: [],
  });
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("5.000000");
  const failed = await cocina.inventory.recordCompletedProduction({
    operationId: crypto.randomUUID(),
    productId: product.id,
    quantity: 1,
    modifierIds: [],
    outputQuantity: "0",
    lots: [],
  });
  const adminFailed = await admin.inventory.production({ id: failed.id });
  expect(adminFailed.consumedValue).toBe("25.0000000000");
  expect(adminFailed.outputValue).toBe("0.0000000000");
  expect(adminFailed.lossValue).toBe("25.0000000000");
  expect(adminFailed.outputs).toEqual([]);
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("0.000000");
  expect(
    (await admin.inventory.detail({ id: output.id })).physicalQuantity
  ).toBe("1.000000");
});

test("source lots, option configuration and later cost edits stay on the original production", async () => {
  const { product } = await catalog("Configured loaf");
  const flour = await item("Configured flour", {
    lotTracked: true,
    expiryTracked: true,
    unit: "g",
  });
  const sugar = await item("Configured sugar", { unit: "g" });
  const output = await item("Configured output", {
    lotTracked: true,
    expiryTracked: true,
  });
  const group = required(
    await admin.products.createModifierGroup({
      productId: product.id,
      name: "Opciones",
    })
  );
  const extra = required(
    await admin.products.createModifier({
      groupId: required(group.id),
      name: "Extra azúcar",
    })
  );
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "g",
    quantity: "20",
    totalCost: "40",
    source: "Mill",
    lots: [
      {
        label: "Later flour",
        quantity: "12",
        receivedDate: "2026-01-01",
        expiryDate: "2031-01-01",
      },
      {
        label: "First flour",
        quantity: "8",
        receivedDate: "2026-01-01",
        expiryDate: "2030-01-01",
      },
    ],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: sugar.id,
    purchaseUnit: "g",
    quantity: "10",
    totalCost: null,
    source: "Unknown sugar",
    lots: [],
  });
  const firstRecipe = await publish(
    product.id,
    output.id,
    [
      { itemId: flour.id, quantity: "5" },
      { itemId: sugar.id, quantity: "2" },
    ],
    [
      {
        modifierId: extra.id,
        kind: "extra",
        targetItemId: null,
        itemId: sugar.id,
        quantity: "1",
        role: "ingredient",
      },
    ]
  );
  const recorded = await cocina.inventory.recordCompletedProduction({
    operationId: crypto.randomUUID(),
    productId: product.id,
    quantity: 1,
    modifierIds: [extra.id],
    outputQuantity: "1",
    lots: [
      {
        label: "Hornada",
        quantity: "1",
        receivedDate: "2026-09-18",
        expiryDate: "2026-09-20",
      },
    ],
  });
  expect(recorded.compatibilityIdentity).toBe(`${product.id}:${extra.id}`);
  expect(recorded.modifierIds).toEqual([extra.id]);
  expect(recorded.recipeRevisionId).toBe(required(firstRecipe.revisionId));
  const flourInput = recorded.inputs.find((row) => row.itemId === flour.id);
  expect(flourInput?.lotLabel).toBe("First flour");
  expect(flourInput?.quantity).toBe("5.000000");
  expect(recorded.outputs[0]?.sourceLotIds).toEqual([
    required(flourInput?.lotId),
  ]);
  const incomplete = await admin.inventory.production({ id: recorded.id });
  expect(incomplete.valuationStatus).toBe("incomplete");
  expect(incomplete.consumedValue).toBeNull();
  expect(incomplete.outputValue).toBeNull();
  await publish(product.id, output.id, [
    { itemId: flour.id, quantity: "9" },
    { itemId: sugar.id, quantity: "4" },
  ]);
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: sugar.id,
    purchaseUnit: "g",
    quantity: "4",
    totalCost: "80",
    source: "Later sugar",
    lots: [],
  });
  const frozen = await admin.inventory.production({ id: recorded.id });
  expect(frozen.recipeRevisionId).toBe(required(firstRecipe.revisionId));
  expect(frozen.inputs.find((row) => row.itemId === sugar.id)?.quantity).toBe(
    "3.000000"
  );
  expect(frozen.consumedValue).toBeNull();
  expect(
    (await admin.inventory.detail({ id: output.id })).valuation?.status
  ).toBe("incomplete");
});

test("input use respects reservations and shortages leave no partial production", async () => {
  const { product } = await catalog("Reserved dough");
  const flour = await item("Reserved flour");
  const output = await item("Reserved output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "unit",
    quantity: "5",
    totalCost: "25",
    source: "Mill",
    lots: [],
  });
  await publish(product.id, output.id, [{ itemId: flour.id, quantity: "4" }]);
  const mapped = await catalog("Mapped flour sale");
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: mapped.product.id,
    itemId: flour.id,
    quantityPerUnit: "1",
  });
  const table = required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 2000,
    })
  );
  await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: mapped.product.id, quantity: 2 }],
  });
  const before = await admin.inventory.detail({ id: flour.id });
  expect(before.availableQuantity).toBe("3.000000");
  expect(before.reservedQuantity).toBe("2.000000");
  await expect(
    cocina.inventory.recordCompletedProduction({
      operationId: crypto.randomUUID(),
      productId: product.id,
      quantity: 1,
      modifierIds: [],
      outputQuantity: "1",
      lots: [],
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("5.000000");
  expect(
    (await admin.inventory.productions()).some(
      (row) => row.productId === product.id
    )
  ).toBe(false);
  const enough = await catalog("Covered dough");
  const coveredOutput = await item("Covered output");
  await publish(enough.product.id, coveredOutput.id, [
    { itemId: flour.id, quantity: "3" },
  ]);
  const produced = await cocina.inventory.recordCompletedProduction({
    operationId: crypto.randomUUID(),
    productId: enough.product.id,
    quantity: 1,
    modifierIds: [],
    outputQuantity: "1",
    lots: [],
  });
  expect(produced.status).toBe("completed");
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("2.000000");
  expect(
    (await admin.inventory.detail({ id: flour.id })).reservedQuantity
  ).toBe("2.000000");
});

test("operational production views omit costs and mesera cannot record", async () => {
  const { product } = await catalog("Visible muffin");
  const flour = await item("Visible flour");
  const output = await item("Visible output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "unit",
    quantity: "4",
    totalCost: "16",
    source: "Mill",
    lots: [],
  });
  await publish(product.id, output.id, [{ itemId: flour.id, quantity: "2" }]);
  const recorded = await cocina.inventory.recordCompletedProduction({
    operationId: crypto.randomUUID(),
    productId: product.id,
    quantity: 1,
    modifierIds: [],
    outputQuantity: "1",
    lots: [],
  });
  expect(recorded.consumedValue).toBeUndefined();
  expect(recorded.outputValue).toBeUndefined();
  expect(JSON.stringify(recorded)).not.toContain("8.0000000000");
  const adminView = await admin.inventory.production({ id: recorded.id });
  expect(adminView.consumedValue).toBe("8.0000000000");
  await expect(mesera.inventory.productions()).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(
    mesera.inventory.recordCompletedProduction({
      operationId: crypto.randomUUID(),
      productId: product.id,
      quantity: 1,
      modifierIds: [],
      outputQuantity: "1",
      lots: [],
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("conflicting production retries are rejected", async () => {
  const { product } = await catalog("Retry bread");
  const flour = await item("Retry flour");
  const output = await item("Retry output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "unit",
    quantity: "4",
    totalCost: "8",
    source: "Mill",
    lots: [],
  });
  await publish(product.id, output.id, [{ itemId: flour.id, quantity: "1" }]);
  const operationId = crypto.randomUUID();
  const input = {
    operationId,
    productId: product.id,
    quantity: 1 as const,
    modifierIds: [] as string[],
    outputQuantity: "1",
    lots: [] as [],
  };
  await cocina.inventory.recordCompletedProduction(input);
  await expect(
    cocina.inventory.recordCompletedProduction({
      ...input,
      outputQuantity: "0",
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});
