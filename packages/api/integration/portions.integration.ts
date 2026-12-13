import { beforeAll, expect, setSystemTime, test } from "bun:test";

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

const adminId = "c1200000-0000-4000-8000-000000000012";
function callerFor(role: "admin" | "mesera" | "cocina" | "caja") {
  return appRouter.createCaller({
    session: {
      user: {
        id: adminId,
        name: "Portions",
        email: `${role}-portions@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `portions-${role}`,
        userId: adminId,
        token: `portions-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
  });
}

const admin = callerFor("admin");
const cocina = callerFor("cocina");
const caja = callerFor("caja");
const mesera = callerFor("mesera");

beforeAll(async () => {
  await db.insert(user).values({
    id: adminId,
    name: "Portions admin",
    email: "portions-admin@example.test",
    role: "admin",
  });
});

async function catalog(
  name: string,
  fulfillmentMode: "kitchen_required" | "ready_to_serve" = "ready_to_serve"
) {
  const category = required(
    await admin.categories.create({ name: `Portions ${name}` })
  );
  const product = required(
    await admin.products.create({
      name,
      price: 1500,
      categoryId: category.id,
      fulfillmentMode,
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
    lotTracked: options.lotTracked ?? true,
    expiryTracked: options.expiryTracked ?? true,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: unit, factor: "1" }],
  });
}

async function table() {
  return required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 4000,
    })
  );
}

async function receiveWhole(
  whole: { id: string },
  quantity: string,
  totalCost: string | null,
  lots: {
    expiryDate: string | null;
    label: string;
    quantity: string;
    receivedDate: string;
  }[]
) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: whole.id,
    purchaseUnit: "unit",
    quantity,
    totalCost,
    source: "Pastelería",
    lots,
  });
}

test("variable yields convert the selected source quantity without a universal portion count", async () => {
  const whole = await item("Variable whole cake");
  const slices = await item("Variable slices");
  await receiveWhole(whole, "2", "40", [
    {
      label: "Cake A",
      quantity: "1",
      receivedDate: daysFromToday(-14),
      expiryDate: daysFromToday(30),
    },
    {
      label: "Cake B",
      quantity: "1",
      receivedDate: "2026-09-01",
      expiryDate: "2026-09-21",
    },
  ]);
  const policyInput = {
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "8",
  };
  const policy = await admin.inventory.setPortionPolicy(policyInput);
  expect(policy.configuredYield).toBe("8.000000");
  expect(await admin.inventory.setPortionPolicy(policyInput)).toMatchObject({
    sourceItemId: whole.id,
    configuredYield: "8.000000",
  });
  await expect(
    admin.inventory.setPortionPolicy({
      ...policyInput,
      operationId: crypto.randomUUID(),
      configuredYield: "10",
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const firstLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots.find(
      (lot) => lot.label === "Cake A"
    )
  );
  const secondLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots.find(
      (lot) => lot.label === "Cake B"
    )
  );
  const six = await cocina.inventory.convertToPortions({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: firstLot.id,
    sourceQuantity: "1",
    actualYield: "6",
  });
  expect(six.configuredYield).toBe("8.000000");
  expect(six.actualYield).toBe("6.000000");
  expect(six.sourceQuantity).toBe("1.000000");
  const nine = await cocina.inventory.convertToPortions({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: secondLot.id,
    sourceQuantity: "1",
    actualYield: "9",
  });
  expect(nine.actualYield).toBe("9.000000");
  expect(
    (await admin.inventory.detail({ id: whole.id })).physicalQuantity
  ).toBe("0.000000");
  expect(
    (await admin.inventory.detail({ id: slices.id })).physicalQuantity
  ).toBe("15.000000");
});

function daysFromToday(days: number) {
  const date = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

test("converted source is no longer sellable whole and only actual portions remain", async () => {
  const { product: wholeProduct } = await catalog("Whole availability cake");
  const { product: sliceProduct } = await catalog("Slice availability cake");
  const whole = await item("Availability whole");
  const slices = await item("Availability slices");
  await receiveWhole(whole, "1", "20", [
    {
      label: "Only cake",
      quantity: "1",
      receivedDate: daysFromToday(-18),
      expiryDate: daysFromToday(14),
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "8",
    sourceProductId: wholeProduct.id,
    outputProductId: sliceProduct.id,
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: wholeProduct.id,
    itemId: whole.id,
    quantityPerUnit: "1",
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: sliceProduct.id,
    itemId: slices.id,
    quantityPerUnit: "1",
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const converted = await cocina.inventory.convertToPortions({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: sourceLot.id,
    sourceQuantity: "1",
    actualYield: "8",
    sourceProductId: wholeProduct.id,
    outputProductId: sliceProduct.id,
  });
  expect(converted.outputs).toHaveLength(1);
  expect(converted.remainingOutputQuantity).toBe("8.000000");
  const seating = await table();
  await expect(
    admin.orders.create({
      operationId: crypto.randomUUID(),
      tableId: seating.id,
      items: [{ productId: wholeProduct.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const sold = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: seating.id,
    items: [{ productId: sliceProduct.id, quantity: 3 }],
  });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: sold.id,
    itemIds: sold.items.map((row) => row.id),
  });
  expect(
    (await admin.inventory.detail({ id: whole.id })).physicalQuantity
  ).toBe("0.000000");
  expect(
    (await admin.inventory.detail({ id: slices.id })).physicalQuantity
  ).toBe("5.000000");
  expect(
    (await admin.inventory.conversion({ id: converted.id }))
      .remainingOutputQuantity
  ).toBe("5.000000");
});

test("fractional costs conserve source value with explicit loss and last-lot residual", async () => {
  const whole = await item("Precision whole");
  const slices = await item("Precision slices");
  await receiveWhole(whole, "1", "10", [
    {
      label: "Valued cake",
      quantity: "1",
      receivedDate: "2026-09-01",
      expiryDate: "2026-09-18",
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "4",
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const converted = await admin.inventory.convertToPortions({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: sourceLot.id,
    sourceQuantity: "1",
    actualYield: "3",
    lossQuantity: "1",
  });
  expect(converted.consumedValue).toBe("10.0000000000");
  expect(converted.outputValue).toBe("7.5000000000");
  expect(converted.lossValue).toBe("2.5000000000");
  expect(converted.outputs[0]?.value).toBe("7.5000000000");
  expect(
    (await admin.inventory.detail({ id: slices.id })).valuation?.stockValue
  ).toBe("7.5000000000");
  expect(
    (await admin.inventory.detail({ id: whole.id })).physicalQuantity
  ).toBe("0.000000");
});

test("conversion preserves identity, dates, and does not re-consume recipe ingredients", async () => {
  const { product } = await catalog("Lineage cake", "kitchen_required");
  const flour = await item("Lineage flour", {
    lotTracked: false,
    expiryTracked: false,
  });
  const whole = await item("Lineage whole");
  const slices = await item("Lineage slices");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: flour.id,
    purchaseUnit: "unit",
    quantity: "8",
    totalCost: "80",
    source: "Molino",
    lots: [],
  });
  const recipe = await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: product.id,
    yieldQuantity: "1",
    outputItemId: whole.id,
    components: [{ itemId: flour.id, quantity: "4", role: "ingredient" }],
    optionEffects: [],
  });
  const produced = await cocina.inventory.recordCompletedProduction({
    operationId: crypto.randomUUID(),
    productId: product.id,
    recipeRevisionId: recipe.revisionId ?? undefined,
    quantity: 1,
    modifierIds: [],
    outputQuantity: "1",
    lots: [
      {
        label: "Produced cake",
        quantity: "1",
        receivedDate: "2026-09-10",
        expiryDate: "2026-09-17",
      },
    ],
  });
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "8",
    sourceProductId: product.id,
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const converted = await admin.inventory.convertToPortions({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: sourceLot.id,
    sourceQuantity: "1",
    actualYield: "8",
    sourceProductId: product.id,
  });
  expect(converted.compatibilityIdentity).toBe(produced.compatibilityIdentity);
  expect(converted.outputs[0]).toMatchObject({
    receivedDate: "2026-09-10",
    expiryDate: "2026-09-17",
    sourceLotIds: [sourceLot.id],
  });
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("4.000000");
  expect(
    (await admin.inventory.detail({ id: slices.id })).movements.some(
      (row) => row.reason === "portion_conversion_output"
    )
  ).toBe(true);
});

test("a simple cut cannot restart expiry and expired portions stay unsellable", async () => {
  const { product: sliceProduct } = await catalog("Expired slice");
  const whole = await item("Expired whole");
  const slices = await item("Expired slices");
  await receiveWhole(whole, "1", "12", [
    {
      label: "Stale cake",
      quantity: "1",
      receivedDate: "2026-08-01",
      expiryDate: "2026-09-01",
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "8",
    outputProductId: sliceProduct.id,
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: sliceProduct.id,
    itemId: slices.id,
    quantityPerUnit: "1",
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  setSystemTime(new Date("2026-09-18T17:00:00Z"));
  try {
    const converted = await cocina.inventory.convertToPortions({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      sourceLotId: sourceLot.id,
      sourceQuantity: "1",
      actualYield: "8",
    });
    expect(converted.outputs[0]?.expiryDate).toBe("2026-09-01");
    expect(converted.outputs[0]?.receivedDate).toBe("2026-08-01");
    const seating = await table();
    await expect(
      admin.orders.create({
        operationId: crypto.randomUUID(),
        tableId: seating.id,
        items: [{ productId: sliceProduct.id, quantity: 1 }],
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await admin.inventory.detail({ id: slices.id })).physicalQuantity
    ).toBe("8.000000");
  } finally {
    setSystemTime();
  }
});

test("retry returns the original conversion and cancellation releases whole-product commitments", async () => {
  const { product: wholeProduct } = await catalog("Retry whole");
  const whole = await item("Retry whole cake");
  const slices = await item("Retry slices");
  await receiveWhole(whole, "1", "16", [
    {
      label: "Retry cake",
      quantity: "1",
      receivedDate: daysFromToday(-14),
      expiryDate: daysFromToday(30),
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "8",
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: wholeProduct.id,
    itemId: whole.id,
    quantityPerUnit: "1",
  });
  const seating = await table();
  const reserved = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: seating.id,
    items: [{ productId: wholeProduct.id, quantity: 1 }],
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const input = {
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: sourceLot.id,
    sourceQuantity: "1",
    actualYield: "8",
  };
  await expect(cocina.inventory.convertToPortions(input)).rejects.toMatchObject(
    {
      code: "CONFLICT",
    }
  );
  await admin.orders.cancel({ orderId: reserved.id });
  const converted = await cocina.inventory.convertToPortions(input);
  expect(await cocina.inventory.convertToPortions(input)).toMatchObject({
    id: converted.id,
    actualYield: "8.000000",
  });
  await expect(
    cocina.inventory.convertToPortions({ ...input, actualYield: "7" })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(
    (await admin.inventory.detail({ id: whole.id })).physicalQuantity
  ).toBe("0.000000");
});

test("conversion racing a reservation of the last whole leaves one physical outcome", async () => {
  const { product: wholeProduct } = await catalog("Race whole");
  const whole = await item("Race whole cake");
  const slices = await item("Race slices");
  await receiveWhole(whole, "1", "18", [
    {
      label: "Race cake",
      quantity: "1",
      receivedDate: daysFromToday(-14),
      expiryDate: daysFromToday(30),
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "8",
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: wholeProduct.id,
    itemId: whole.id,
    quantityPerUnit: "1",
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const seating = await table();
  const outcomes = await Promise.allSettled([
    cocina.inventory.convertToPortions({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      sourceLotId: sourceLot.id,
      sourceQuantity: "1",
      actualYield: "8",
    }),
    admin.orders.create({
      operationId: crypto.randomUUID(),
      tableId: seating.id,
      items: [{ productId: wholeProduct.id, quantity: 1 }],
    }),
  ]);
  const converted = outcomes.filter((row) => row.status === "fulfilled");
  expect(converted).toHaveLength(1);
  const wholeDetail = await admin.inventory.detail({ id: whole.id });
  const sliceDetail = await admin.inventory.detail({ id: slices.id });
  if (outcomes[0]?.status === "fulfilled") {
    expect(wholeDetail.physicalQuantity).toBe("0.000000");
    expect(sliceDetail.physicalQuantity).toBe("8.000000");
    expect(wholeDetail.reservedQuantity).toBe("0.000000");
    return;
  }
  expect(wholeDetail.physicalQuantity).toBe("1.000000");
  expect(wholeDetail.reservedQuantity).toBe("1.000000");
  expect(sliceDetail.physicalQuantity).toBe("0.000000");
});

test("conversion racing handover of the reserved whole cannot take the committed quantity", async () => {
  const { product: wholeProduct } = await catalog("Handover whole");
  const whole = await item("Handover whole cake");
  const slices = await item("Handover slices");
  await receiveWhole(whole, "1", "22", [
    {
      label: "Handover cake",
      quantity: "1",
      receivedDate: daysFromToday(-14),
      expiryDate: daysFromToday(30),
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "8",
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: wholeProduct.id,
    itemId: whole.id,
    quantityPerUnit: "1",
  });
  const seating = await table();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: seating.id,
    items: [{ productId: wholeProduct.id, quantity: 1 }],
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const outcomes = await Promise.allSettled([
    cocina.inventory.convertToPortions({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      sourceLotId: sourceLot.id,
      sourceQuantity: "1",
      actualYield: "8",
    }),
    admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: created.items.map((row) => row.id),
    }),
  ]);
  expect(outcomes[0]?.status).toBe("rejected");
  expect(outcomes[1]?.status).toBe("fulfilled");
  expect(
    (await admin.inventory.detail({ id: whole.id })).physicalQuantity
  ).toBe("0.000000");
  expect(
    (await admin.inventory.detail({ id: slices.id })).physicalQuantity
  ).toBe("0.000000");
});

test("operators see conversion quantities while costs stay admin-only", async () => {
  const whole = await item("Visible whole");
  const slices = await item("Visible slices");
  await receiveWhole(whole, "1", "30", [
    {
      label: "Visible cake",
      quantity: "1",
      receivedDate: daysFromToday(-14),
      expiryDate: daysFromToday(30),
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "5",
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const converted = await cocina.inventory.convertToPortions({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: sourceLot.id,
    sourceQuantity: "1",
    actualYield: "5",
  });
  expect(converted.consumedValue).toBeUndefined();
  expect(converted.outputValue).toBeUndefined();
  expect(converted.valuationStatus).toBeUndefined();
  expect(JSON.stringify(converted)).not.toContain("30.0000000000");
  const cajaView = await caja.inventory.conversion({ id: converted.id });
  expect(cajaView.actualYield).toBe("5.000000");
  expect(cajaView.remainingOutputQuantity).toBe("5.000000");
  expect(cajaView.consumedValue).toBeUndefined();
  expect(cajaView.valuationStatus).toBeUndefined();
  const adminView = await admin.inventory.conversion({ id: converted.id });
  expect(adminView.consumedValue).toBe("30.0000000000");
  await expect(mesera.inventory.conversions()).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(
    mesera.inventory.convertToPortions({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      sourceLotId: sourceLot.id,
      sourceQuantity: "1",
      actualYield: "5",
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("incomplete source valuation propagates to portions", async () => {
  const whole = await item("Incomplete whole");
  const slices = await item("Incomplete slices");
  await receiveWhole(whole, "1", null, [
    {
      label: "Unknown cake",
      quantity: "1",
      receivedDate: daysFromToday(-14),
      expiryDate: daysFromToday(30),
    },
  ]);
  await admin.inventory.setPortionPolicy({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    outputItemId: slices.id,
    configuredYield: "4",
  });
  const sourceLot = required(
    (await admin.inventory.detail({ id: whole.id })).lots[0]
  );
  const converted = await admin.inventory.convertToPortions({
    operationId: crypto.randomUUID(),
    sourceItemId: whole.id,
    sourceLotId: sourceLot.id,
    sourceQuantity: "1",
    actualYield: "4",
  });
  expect(converted.valuationStatus).toBe("incomplete");
  expect(converted.consumedValue).toBeNull();
  expect(converted.outputValue).toBeNull();
  expect(
    (await admin.inventory.detail({ id: slices.id })).valuation?.status
  ).toBe("incomplete");
});
