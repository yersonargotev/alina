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

const adminId = "b1000000-0000-4000-8000-000000000011";
function callerFor(role: "admin" | "mesera" | "cocina" | "caja") {
  return appRouter.createCaller({
    session: {
      user: {
        id: adminId,
        name: "Recipe service",
        email: `${role}-recipe-service@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `recipe-service-${role}`,
        userId: adminId,
        token: `recipe-service-${role}`,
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
const caja = callerFor("caja");

beforeAll(async () => {
  await db.insert(user).values({
    id: adminId,
    name: "Recipe service admin",
    email: "recipe-service-admin@example.test",
    role: "admin",
  });
});

async function table() {
  return required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 3000,
    })
  );
}

async function item(
  name: string,
  options: {
    expiryTracked?: boolean;
    lotTracked?: boolean;
    unit?: "g" | "ml" | "unit";
  } = {}
) {
  const unit = options.unit ?? "unit";
  return await admin.inventory.create({
    name,
    canonicalUnit: unit,
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: options.lotTracked ?? false,
    expiryTracked: options.expiryTracked ?? false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: unit, factor: "1" }],
  });
}

async function recipeProduct(
  name: string,
  fulfillmentMode: "kitchen_required" | "ready_to_serve" = "kitchen_required"
) {
  const category = required(
    await admin.categories.create({ name: `Recipe ${name}` })
  );
  return required(
    await admin.products.create({
      name,
      price: 2500,
      categoryId: category.id,
      fulfillmentMode,
    })
  );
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

async function receive(
  itemId: string,
  quantity: string,
  totalCost: string,
  lots: Parameters<typeof admin.inventory.receive>[0]["lots"] = []
) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId,
    purchaseUnit: "unit",
    quantity,
    totalCost,
    source: "Mill",
    lots,
  });
}

test("confirmation and additions reserve aggregated recipe inputs without consuming them", async () => {
  const offering = await recipeProduct("Reserved latte", "ready_to_serve");
  const milk = await item("Reserved milk");
  const output = await item("Reserved latte cup");
  await receive(milk.id, "10", "100");
  await publish(offering.id, output.id, [{ itemId: milk.id, quantity: "2" }]);
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: (await table()).id,
    items: [{ productId: offering.id, quantity: 2 }],
  });
  const afterCreate = await admin.inventory.detail({ id: milk.id });
  expect(afterCreate).toMatchObject({
    physicalQuantity: "10.000000",
    reservedQuantity: "4.000000",
    availableQuantity: "6.000000",
  });
  await mesera.orders.addItems({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const afterAdd = await admin.inventory.detail({ id: milk.id });
  expect(afterAdd).toMatchObject({
    physicalQuantity: "10.000000",
    reservedQuantity: "6.000000",
    availableQuantity: "4.000000",
  });
  const lineIds = [
    ...created.items.map((row) => row.id),
    ...(await admin.inventory.orderCommitments({ orderId: created.id })).map(
      (row) => row.orderItemId
    ),
  ];
  await mesera.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: [...new Set(lineIds)],
  });
  expect(await admin.inventory.detail({ id: milk.id })).toMatchObject({
    physicalQuantity: "4.000000",
    reservedQuantity: "0.000000",
  });
  expect(
    (await admin.inventory.detail({ id: output.id })).physicalQuantity
  ).toBe("0.000000");
});

test("concurrent shared recipes compete for the last quantity without partial allocation", async () => {
  const first = await recipeProduct("Shared first");
  const second = await recipeProduct("Shared second");
  const flour = await item("Shared flour");
  const firstOut = await item("Shared first output");
  const secondOut = await item("Shared second output");
  await receive(flour.id, "3", "30");
  await publish(first.id, firstOut.id, [{ itemId: flour.id, quantity: "2" }]);
  await publish(second.id, secondOut.id, [{ itemId: flour.id, quantity: "2" }]);
  const seat = await table();
  const attempts = await Promise.allSettled([
    mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: seat.id,
      items: [{ productId: first.id, quantity: 1 }],
    }),
    mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: seat.id,
      items: [{ productId: second.id, quantity: 1 }],
    }),
  ]);
  expect(attempts.filter((row) => row.status === "fulfilled")).toHaveLength(1);
  expect(attempts.filter((row) => row.status === "rejected")).toHaveLength(1);
  expect(await admin.inventory.detail({ id: flour.id })).toMatchObject({
    physicalQuantity: "3.000000",
    reservedQuantity: "2.000000",
    availableQuantity: "1.000000",
  });
});

test("starting preparation consumes the order reservation once and does not steal another", async () => {
  const offering = await recipeProduct("Prep cake");
  const other = await recipeProduct("Other cake");
  const flour = await item("Prep flour");
  const output = await item("Prep output");
  const otherOut = await item("Other output");
  await receive(flour.id, "5", "50");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "2" }]);
  await publish(other.id, otherOut.id, [{ itemId: flour.id, quantity: "3" }]);
  const seat = await table();
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: seat.id,
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const otherOrder = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: seat.id,
    items: [{ productId: other.id, quantity: 1 }],
  });
  const line = required(created.items[0]);
  const startId = crypto.randomUUID();
  await cocina.orders.updateItemStatus({
    operationId: startId,
    itemId: line.id,
    status: "preparing",
  });
  await cocina.orders.updateItemStatus({
    operationId: startId,
    itemId: line.id,
    status: "preparing",
  });
  const flourDetail = await admin.inventory.detail({ id: flour.id });
  expect(flourDetail.physicalQuantity).toBe("3.000000");
  expect(flourDetail.reservedQuantity).toBe("3.000000");
  expect(
    (await admin.inventory.orderCommitments({ orderId: created.id })).filter(
      (row) => row.itemId === flour.id
    )
  ).toMatchObject([
    { status: "consumed", resolutionReason: "Inicio de preparación" },
  ]);
  expect(
    (await admin.inventory.orderCommitments({ orderId: otherOrder.id })).filter(
      (row) => row.status === "active"
    )
  ).toHaveLength(1);
  expect(
    (await admin.inventory.detail({ id: output.id })).physicalQuantity
  ).toBe("0.000000");
  const productions = await admin.inventory.productions();
  expect(
    productions.filter((row) => row.assignedOrderItemId === line.id)
  ).toHaveLength(1);
});

test("ready output stays assigned until handover and later status changes never rerun the recipe", async () => {
  const offering = await recipeProduct("Handover tart");
  const flour = await item("Handover flour");
  const output = await item("Handover output");
  await receive(flour.id, "6", "60");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "2" }]);
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: (await table()).id,
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const line = required(created.items[0]);
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: line.id,
    status: "preparing",
  });
  const readyId = crypto.randomUUID();
  await cocina.orders.updateItemStatus({
    operationId: readyId,
    itemId: line.id,
    status: "ready",
    outputQuantity: "1",
    lots: [],
  });
  await cocina.orders.updateItemStatus({
    operationId: readyId,
    itemId: line.id,
    status: "ready",
    outputQuantity: "1",
    lots: [],
  });
  const readyFlour = await admin.inventory.detail({ id: flour.id });
  expect(readyFlour.physicalQuantity).toBe("4.000000");
  const readyOutput = await admin.inventory.detail({ id: output.id });
  expect(readyOutput).toMatchObject({
    physicalQuantity: "1.000000",
    reservedQuantity: "1.000000",
    availableQuantity: "0.000000",
  });
  const assigned = required(
    (await admin.inventory.productions()).find(
      (row) => row.assignedOrderItemId === line.id
    )
  );
  expect(assigned.compatibilityIdentity).toBe(`${offering.id}:`);
  const itemIds = [line.id];
  await mesera.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds,
  });
  await mesera.orders.unmarkItemsDelivered({
    orderId: created.id,
    itemIds,
  });
  await mesera.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds,
  });
  await caja.orders.processPayment({
    orderId: created.id,
    paymentMethod: "efectivo",
  });
  const after = await admin.inventory.detail({ id: output.id });
  expect(after.physicalQuantity).toBe("0.000000");
  expect(after.movements.filter((row) => row.reason === "sale")).toHaveLength(
    1
  );
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("4.000000");
  expect(
    after.movements.filter((row) => row.reason === "production_input")
  ).toHaveLength(0);
});

test("cancel before prep releases inputs and cancel in progress does not invent finished stock", async () => {
  const pendingProduct = await recipeProduct("Cancel pending");
  const progressProduct = await recipeProduct("Cancel progress");
  const flour = await item("Cancel flour");
  const pendingOut = await item("Cancel pending output");
  const progressOut = await item("Cancel progress output");
  await receive(flour.id, "8", "80");
  await publish(pendingProduct.id, pendingOut.id, [
    { itemId: flour.id, quantity: "2" },
  ]);
  await publish(progressProduct.id, progressOut.id, [
    { itemId: flour.id, quantity: "3" },
  ]);
  const seat = await table();
  const pending = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: seat.id,
    items: [{ productId: pendingProduct.id, quantity: 1 }],
  });
  await mesera.orders.cancel({ orderId: pending.id });
  expect(await admin.inventory.detail({ id: flour.id })).toMatchObject({
    physicalQuantity: "8.000000",
    reservedQuantity: "0.000000",
  });
  const progress = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: seat.id,
    items: [{ productId: progressProduct.id, quantity: 1 }],
  });
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: required(progress.items[0]).id,
    status: "preparing",
  });
  await admin.orders.cancel({ orderId: progress.id });
  expect(await admin.inventory.detail({ id: flour.id })).toMatchObject({
    physicalQuantity: "5.000000",
    reservedQuantity: "0.000000",
  });
  expect(
    (await admin.inventory.detail({ id: progressOut.id })).physicalQuantity
  ).toBe("0.000000");
  const lost = required(
    (await admin.inventory.productions()).find(
      (row) => row.assignedOrderItemId === required(progress.items[0]).id
    )
  );
  expect(lost).toMatchObject({
    status: "completed",
    outputQuantity: "0.000000",
  });
  expect((await admin.inventory.production({ id: lost.id })).lossValue).toBe(
    "30.0000000000"
  );
});

test("partial and zero output plus waste disposition use prepared stock rather than the recipe", async () => {
  const offering = await recipeProduct("Partial bun");
  const flour = await item("Partial flour");
  const output = await item("Partial output", { lotTracked: true });
  await receive(flour.id, "6", "60");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "3" }]);
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: (await table()).id,
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const line = required(created.items[0]);
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: line.id,
    status: "preparing",
  });
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: line.id,
    status: "ready",
    outputQuantity: "1",
    lots: [
      {
        label: "Bandeja",
        quantity: "1",
        receivedDate: "2026-09-18",
        expiryDate: "2026-09-25",
      },
    ],
  });
  const lot = required(
    (await admin.inventory.detail({ id: output.id })).lots.find(
      (row) => row.label === "Bandeja"
    )
  );
  await admin.orders.cancel({
    orderId: created.id,
    preparedDisposition: [
      {
        orderItemId: line.id,
        allocations: [
          {
            destination: "waste",
            quantity: "1",
            lotId: lot.id,
          },
        ],
      },
    ],
  });
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("3.000000");
  const leftover = await admin.inventory.detail({ id: output.id });
  expect(leftover.physicalQuantity).toBe("0.000000");
  expect(
    leftover.movements.filter((row) => row.reason === "waste")
  ).toHaveLength(1);
  expect(
    leftover.movements.filter((row) => row.reason === "production_input")
  ).toHaveLength(0);
});

test("expired input reservations are reassigned or fail without stealing another order", async () => {
  const offering = await recipeProduct("Expiry dough");
  const flour = await item("Expiry flour", {
    lotTracked: true,
    expiryTracked: true,
  });
  const output = await item("Expiry output");
  await receive(flour.id, "3", "30", [
    {
      label: "Soon",
      quantity: "1",
      receivedDate: "2026-01-01",
      expiryDate: "2030-01-01",
    },
    {
      label: "Later",
      quantity: "2",
      receivedDate: "2026-01-01",
      expiryDate: "2031-01-01",
    },
  ]);
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "1" }]);
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: (await table()).id,
    items: [{ productId: offering.id, quantity: 1 }],
  });
  try {
    setSystemTime(new Date("2030-01-02T17:00:00Z"));
    await cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: required(created.items[0]).id,
      status: "preparing",
    });
    const used = (
      await admin.inventory.detail({ id: flour.id })
    ).movements.find((row) => row.reason === "production_input");
    const later = required(
      (await admin.inventory.detail({ id: flour.id })).lots.find(
        (row) => row.label === "Later"
      )
    );
    expect(used?.lotId).toBe(later.id);
  } finally {
    setSystemTime();
  }
});

test("mixed option configurations keep separate identities and retries recover", async () => {
  const offering = await recipeProduct("Configured service");
  const flour = await item("Configured service flour");
  const sugar = await item("Configured service sugar");
  const output = await item("Configured service output");
  const group = required(
    await admin.products.createModifierGroup({
      productId: offering.id,
      name: "Opciones",
    })
  );
  const extra = required(
    await admin.products.createModifier({
      groupId: required(group.id),
      name: "Extra azúcar",
    })
  );
  await receive(flour.id, "10", "40");
  await receive(sugar.id, "10", "20");
  await publish(
    offering.id,
    output.id,
    [
      { itemId: flour.id, quantity: "2" },
      { itemId: sugar.id, quantity: "1" },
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
  const createInput = {
    operationId: crypto.randomUUID(),
    tableId: (await table()).id,
    items: [
      { productId: offering.id, quantity: 1 },
      {
        productId: offering.id,
        quantity: 1,
        modifiers: [{ modifierId: extra.id }],
      },
    ],
  };
  const [created, retry] = await Promise.all([
    mesera.orders.create(createInput),
    mesera.orders.create(createInput),
  ]);
  expect(retry).toEqual(created);
  expect(await admin.inventory.detail({ id: sugar.id })).toMatchObject({
    reservedQuantity: "3.000000",
    physicalQuantity: "10.000000",
  });
  const defaultLine = required(created.items[0]);
  const customLine = required(created.items[1]);
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: defaultLine.id,
    status: "preparing",
  });
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: defaultLine.id,
    status: "ready",
    outputQuantity: "1",
    lots: [],
  });
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: customLine.id,
    status: "preparing",
  });
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: customLine.id,
    status: "ready",
    outputQuantity: "1",
    lots: [],
  });
  const productions = (await admin.inventory.productions()).filter(
    (row) =>
      row.assignedOrderItemId === defaultLine.id ||
      row.assignedOrderItemId === customLine.id
  );
  expect(
    productions.map((row) => row.compatibilityIdentity).toSorted()
  ).toEqual([`${offering.id}:`, `${offering.id}:${extra.id}`].toSorted());
  const cocinaView = required(
    (await cocina.inventory.productions()).find(
      (row) => row.assignedOrderItemId === customLine.id
    )
  );
  expect(cocinaView.consumedValue).toBeUndefined();
  expect(JSON.stringify(cocinaView)).not.toContain("8.0000000000");
  await expect(
    mesera.inventory.startProduction({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      quantity: 1,
      modifierIds: [],
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(
    caja.orders.updateItemStatus({
      itemId: defaultLine.id,
      status: "preparing",
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("ready requires obtained quantity and kitchen board exposes recipe output", async () => {
  const offering = await recipeProduct("Obtained tart");
  const flour = await item("Obtained flour");
  const output = await item("Obtained output");
  await receive(flour.id, "4", "40");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "2" }]);
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: (await table()).id,
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const line = required(created.items[0]);
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: line.id,
    status: "preparing",
  });
  await expect(
    cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: line.id,
      status: "ready",
    })
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Indica la cantidad obtenida",
  });
  const board = await cocina.orders.getActive();
  const card = required(board.find((row) => row.id === created.id));
  expect(card.items[0]).toMatchObject({
    recipeOutput: { lotTracked: false, expiryTracked: false },
    shortages: [],
  });
});

test("cancelling prepared output without a destination is rejected", async () => {
  const offering = await recipeProduct("Disposition tart");
  const flour = await item("Disposition flour");
  const output = await item("Disposition output");
  await receive(flour.id, "4", "40");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "2" }]);
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId: (await table()).id,
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const line = required(created.items[0]);
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: line.id,
    status: "preparing",
  });
  await cocina.orders.updateItemStatus({
    operationId: crypto.randomUUID(),
    itemId: line.id,
    status: "ready",
    outputQuantity: "1",
    lots: [],
  });
  await expect(
    admin.orders.cancel({ orderId: created.id })
  ).rejects.toMatchObject({
    code: "CONFLICT",
    message: "Indica el destino del producto preparado",
  });
});
