import { beforeAll, expect, setSystemTime, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { stockReservation, user } = await import("@alina/db/schema");
const { appRouter } = await import("../src/routers");

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
}

const adminId = "30000000-0000-4000-8000-000000000003";
const admin = appRouter.createCaller({
  session: {
    user: {
      id: adminId,
      name: "Admin",
      email: "stock-order@example.test",
      emailVerified: true,
      role: "admin",
      banned: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    session: {
      id: "integration",
      userId: adminId,
      token: "integration",
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  },
});

beforeAll(async () => {
  await db.insert(user).values({
    id: adminId,
    name: "Admin",
    email: "stock-order@example.test",
    role: "admin",
  });
});

async function offering() {
  const category = required(
    await admin.categories.create({ name: "Direct stock" })
  );
  const product = required(
    await admin.products.create({
      name: "Bun",
      price: 500,
      categoryId: category.id,
      fulfillmentMode: "ready_to_serve",
    })
  );
  const item = await admin.inventory.create({
    name: "Buns",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "3",
    totalCost: "30",
    source: "Bakery",
    lots: [
      {
        label: "Later",
        quantity: "2",
        receivedDate: "2026-01-01",
        expiryDate: "2031-01-01",
      },
      {
        label: "First",
        quantity: "1",
        receivedDate: "2026-01-01",
        expiryDate: "2030-01-01",
      },
    ],
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: product.id,
    itemId: item.id,
    quantityPerUnit: "1",
  });
  const table = required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 1000,
    })
  );
  return { product, item, table };
}

// Fractional quantities and a repeating average cost exercise exact decimals
// at full scale: 6 places for quantities and 10 for money.
const preciseOffering = async () => {
  const category = required(
    await admin.categories.create({ name: "Precise stock" })
  );
  const product = required(
    await admin.products.create({
      name: "Syrup shot",
      price: 900,
      categoryId: category.id,
      fulfillmentMode: "ready_to_serve",
    })
  );
  const item = await admin.inventory.create({
    name: "Syrup",
    canonicalUnit: "ml",
    increment: "0.000001",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "ml", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "ml",
    quantity: "3",
    totalCost: "10",
    source: "Supplier",
    lots: [
      {
        label: "Bottle",
        quantity: "3",
        receivedDate: "2026-01-01",
        expiryDate: "2031-01-01",
      },
    ],
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: product.id,
    itemId: item.id,
    quantityPerUnit: "1.234567",
  });
  const table = required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 1000,
    })
  );
  return { product, item, table };
};

test("handover consumes the exact lot quantity at full decimal scale", async () => {
  const { product, item, table } = await preciseOffering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: created.items.map((line) => line.id),
  });
  const after = await admin.inventory.detail({ id: item.id });
  expect(after).toMatchObject({
    physicalQuantity: "1.765433",
    valuation: { stockValue: "5.8847766668" },
  });
  expect(after.lots).toMatchObject([{ remainingQuantity: "1.765433" }]);
  expect(after.movements.filter((row) => row.reason === "sale")).toMatchObject([
    { quantity: "-1.234567", value: "-4.1152233332" },
  ]);
});

test("correction snapshot sums an order line's reservations on one lot exactly", async () => {
  const { product, item, table } = await preciseOffering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  const [reservation] = await admin.inventory.orderCommitments({
    orderId: created.id,
  });
  const { orderItemId, lotId } = required(reservation);
  // A second active share of the same line and lot, as left by earlier repairs.
  await db.insert(stockReservation).values({
    orderItemId,
    itemId: item.id,
    lotId,
    quantity: "0.000002",
    status: "active",
    actorId: adminId,
  });
  const detail = await admin.inventory.detail({ id: item.id });
  const preview = await admin.inventory.previewCorrection({
    itemId: item.id,
    kind: "count",
    lotId: required(lotId),
    version: required(detail.correctionVersion),
    countedQuantity: "2.999999",
    reason: "Recount",
    source: "Count sheet",
  });
  expect(preview.before.commitments).toEqual([
    { orderItemId, lotId, quantity: "1.234569", status: "active" },
  ]);
  expect(preview.after).toMatchObject({
    physicalQuantity: "2.999999",
    stockValue: "9.9999966667",
    commitments: [
      { orderItemId, lotId, quantity: "1.234569", status: "active" },
    ],
  });
});

test("direct order reserves FEFO across lots without consuming physical stock", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 2 }],
  });
  const detail = await admin.inventory.detail({ id: item.id });
  expect(detail).toMatchObject({
    physicalQuantity: "3.000000",
    availableQuantity: "1.000000",
    reservedQuantity: "2.000000",
  });
  const commitments = await admin.inventory.orderCommitments({
    orderId: created.id,
  });
  expect(
    commitments
      .filter((row) => row.status === "active")
      .map((row) => row.quantity)
      .toSorted()
  ).toEqual(["1.000000", "1.000000"]);
});

test("handover respects the recorded substituted lot and status correction never consumes twice", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  const detail = await admin.inventory.detail({ id: item.id });
  const later = required(detail.lots.find((lot) => lot.label === "Later"));
  const reservation = required(
    (await admin.inventory.orderCommitments({ orderId: created.id })).find(
      (row) => row.status === "active"
    )
  );
  await admin.inventory.substituteReservation({
    operationId: crypto.randomUUID(),
    reservationId: reservation.id,
    lotId: later.id,
    reason: "Actual tray",
  });
  const audit = await admin.inventory.orderCommitments({ orderId: created.id });
  expect(audit.find((row) => row.id === reservation.id)).toMatchObject({
    status: "released",
    resolvedBy: adminId,
    resolutionReason: "Actual tray",
    resolvedAt: expect.any(Date),
  });
  expect(audit.find((row) => row.status === "active")).toMatchObject({
    replacesReservationId: reservation.id,
    resolutionReason: "Actual tray",
    lotId: later.id,
  });
  const itemIds = created.items.map((line) => line.id);
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds,
  });
  await admin.orders.unmarkItemsDelivered({ orderId: created.id, itemIds });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds,
  });
  const after = await admin.inventory.detail({ id: item.id });
  expect(after.physicalQuantity).toBe("2.000000");
  expect(after.movements.filter((row) => row.reason === "sale")).toMatchObject([
    { lotId: later.id, quantity: "-1.000000" },
  ]);
});

test("waste repairs affected promises and own consumption cannot spend reserved stock", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 3 }],
  });
  const detail = await admin.inventory.detail({ id: item.id });
  const first = required(detail.lots.find((lot) => lot.label === "First"));
  await expect(
    admin.inventory.remove({
      operationId: crypto.randomUUID(),
      itemId: item.id,
      lotId: first.id,
      quantity: "1",
      reason: "own_consumption",
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const removal = await admin.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: first.id,
    quantity: "1",
    reason: "waste",
  });
  const after = await admin.inventory.detail({ id: item.id });
  expect(after).toMatchObject({
    physicalQuantity: "2.000000",
    reservedQuantity: "2.000000",
    availableQuantity: "0.000000",
  });
  expect(
    (await admin.inventory.orderCommitments({ orderId: created.id })).filter(
      (row) => row.status === "shortage"
    )
  ).toMatchObject([{ quantity: "1.000000" }]);
  await expect(
    admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: created.items.map((row) => row.id),
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  await admin.inventory.correctRemoval({
    operationId: crypto.randomUUID(),
    removalId: removal.removalId,
  });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: created.items.map((row) => row.id),
  });
  expect((await admin.inventory.detail({ id: item.id })).physicalQuantity).toBe(
    "0.000000"
  );
});

test("independent concurrent orders compete for the last quantity without partial allocation", async () => {
  const { product, item, table } = await offering();
  const attempts = await Promise.allSettled(
    [1, 2].map(() =>
      admin.orders.create({
        operationId: crypto.randomUUID(),
        tableId: table.id,
        items: [{ productId: product.id, quantity: 3 }],
      })
    )
  );
  expect(attempts.filter((row) => row.status === "fulfilled")).toHaveLength(1);
  expect(attempts.filter((row) => row.status === "rejected")).toHaveLength(1);
  expect(await admin.inventory.detail({ id: item.id })).toMatchObject({
    physicalQuantity: "3.000000",
    reservedQuantity: "3.000000",
    availableQuantity: "0.000000",
  });
});

test("create and added-quantity retries return the original snapshot after cancellation and manual disabling", async () => {
  const { product, item, table } = await offering();
  const input = {
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  };
  const [created, retry] = await Promise.all([
    admin.orders.create(input),
    admin.orders.create(input),
  ]);
  expect(retry).toEqual(created);
  const addedInput = {
    operationId: crypto.randomUUID(),
    orderId: created.id,
    items: [{ productId: product.id, quantity: 1 }],
  };
  const added = await admin.orders.addItems(addedInput);
  await admin.orders.cancel({ orderId: created.id });
  await admin.products.toggleAvailability({ id: product.id });
  expect(await admin.orders.create(input)).toEqual(created);
  expect(await admin.orders.addItems(addedInput)).toEqual(added);
  await expect(
    admin.orders.create({
      ...input,
      items: [{ productId: product.id, quantity: 2 }],
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await admin.inventory.detail({ id: item.id })).toMatchObject({
    physicalQuantity: "3.000000",
    reservedQuantity: "0.000000",
  });
});

test("cancellation and handover serialize to one physical outcome", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 3 }],
  });
  const outcomes = await Promise.allSettled([
    admin.orders.cancel({ orderId: created.id }),
    admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: created.items.map((row) => row.id),
    }),
  ]);
  expect(outcomes.filter((row) => row.status === "fulfilled")).toHaveLength(1);
  const after = await admin.inventory.detail({ id: item.id });
  expect(after.reservedQuantity).toBe("0.000000");
  expect(["0.000000", "3.000000"]).toContain(after.physicalQuantity);
});

test("expiry is inclusive on its date and handover reassigns expired reservations without consuming the expired lot", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  try {
    setSystemTime(new Date("2030-01-01T17:00:00Z"));
    expect(
      (await admin.inventory.detail({ id: item.id })).availableQuantity
    ).toBe("2.000000");
    setSystemTime(new Date("2030-01-02T17:00:00Z"));
    const expired = await admin.inventory.detail({ id: item.id });
    expect(expired.expiredQuantity).toBe("1.000000");
    expect(expired.movements).toHaveLength(2);
    await admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: created.items.map((row) => row.id),
    });
    const result = await admin.inventory.detail({ id: item.id });
    const later = required(result.lots.find((lot) => lot.label === "Later"));
    expect(
      result.movements.filter((row) => row.reason === "sale")
    ).toMatchObject([{ lotId: later.id }]);
    expect(result).toMatchObject({
      physicalQuantity: "2.000000",
      expiredQuantity: "1.000000",
      availableQuantity: "1.000000",
    });
  } finally {
    setSystemTime();
  }
});

test("waste versus handover on independent transactions never promises nonexistent stock", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 3 }],
  });
  const lot = required(
    (await admin.inventory.detail({ id: item.id })).lots.find(
      (row) => row.label === "First"
    )
  );
  const outcomes = await Promise.allSettled([
    admin.inventory.remove({
      operationId: crypto.randomUUID(),
      itemId: item.id,
      lotId: lot.id,
      quantity: "1",
      reason: "waste",
    }),
    admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: created.items.map((row) => row.id),
    }),
  ]);
  expect(outcomes.filter((row) => row.status === "fulfilled")).toHaveLength(1);
  const after = await admin.inventory.detail({ id: item.id });
  expect(["0.000000", "2.000000"]).toContain(after.physicalQuantity);
  expect(after.availableQuantity).toBe("0.000000");
  expect(after.reservedQuantity).toBe(after.physicalQuantity);
});

test("linked correction racing handover preserves both audited operations and supported commitments", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 3 }],
  });
  const lot = required(
    (await admin.inventory.detail({ id: item.id })).lots.find(
      (row) => row.label === "First"
    )
  );
  const removal = await admin.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "1",
    reason: "waste",
  });
  await Promise.allSettled([
    admin.inventory.correctRemoval({
      operationId: crypto.randomUUID(),
      removalId: removal.removalId,
    }),
    admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: created.items.map((row) => row.id),
    }),
  ]);
  const after = await admin.inventory.detail({ id: item.id });
  expect(
    after.movements.filter((row) => row.reason === "removal_correction")
  ).toHaveLength(1);
  expect(["0.000000", "3.000000"]).toContain(after.physicalQuantity);
  expect(after.reservedQuantity).toBe(after.physicalQuantity);
  expect(
    (await admin.inventory.orderCommitments({ orderId: created.id })).filter(
      (row) => row.status === "shortage"
    )
  ).toHaveLength(0);
});

test("multi-line demand sharing a stock item rolls back every allocation when the full demand cannot fit", async () => {
  const { product, item, table } = await offering();
  await expect(
    admin.orders.create({
      operationId: crypto.randomUUID(),
      tableId: table.id,
      items: [
        { productId: product.id, quantity: 2 },
        { productId: product.id, quantity: 2 },
      ],
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await admin.orders.getByTable({ tableId: table.id })).toHaveLength(0);
  expect(await admin.inventory.detail({ id: item.id })).toMatchObject({
    physicalQuantity: "3.000000",
    availableQuantity: "3.000000",
    reservedQuantity: "0.000000",
  });
});

test("mapped confirmation requires a stable operation identity before allocating demand", async () => {
  const { product, item, table } = await offering();
  await expect(
    admin.orders.create({
      tableId: table.id,
      items: [{ productId: product.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(await admin.inventory.detail({ id: item.id })).toMatchObject({
    availableQuantity: "3.000000",
    reservedQuantity: "0.000000",
  });
});

test("delivery retries recover the original response after correction without repeating stock consumption", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  const input = {
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: created.items.map((row) => row.id),
  };
  const delivered = await admin.orders.markItemsDelivered(input);
  expect(await admin.orders.markItemsDelivered(input)).toEqual(delivered);
  await admin.orders.unmarkItemsDelivered({
    orderId: created.id,
    itemIds: input.itemIds,
  });
  expect(await admin.orders.markItemsDelivered(input)).toEqual(delivered);
  expect(
    (await admin.orders.getById({ id: created.id })).items[0]?.deliveryStatus
  ).toBe("pending");
  await admin.orders.markItemsDelivered({
    ...input,
    operationId: crypto.randomUUID(),
  });
  expect(
    (await admin.inventory.detail({ id: item.id })).movements.filter(
      (row) => row.reason === "sale"
    )
  ).toHaveLength(1);
  await expect(
    admin.orders.markItemsDelivered({
      ...input,
      itemIds: [crypto.randomUUID()],
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("removal and cancellation retries preserve the first resolution after the order changes", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [
      { productId: product.id, quantity: 1 },
      { productId: product.id, quantity: 1 },
    ],
  });
  const removed = required(created.items[0]);
  await admin.orders.removeItem({ orderItemId: removed.id });
  const removedAudit = (
    await admin.inventory.orderCommitments({ orderId: created.id })
  ).filter((row) => row.orderItemId === removed.id);
  await admin.orders.markDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
  });
  await admin.orders.processPayment({
    orderId: created.id,
    paymentMethod: "efectivo",
  });
  await admin.orders.removeItem({ orderItemId: removed.id });
  expect(
    (await admin.inventory.orderCommitments({ orderId: created.id })).filter(
      (row) => row.orderItemId === removed.id
    )
  ).toEqual(removedAudit);
  const other = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  const cancelled = await admin.orders.cancel({ orderId: other.id });
  const cancelledAudit = await admin.inventory.orderCommitments({
    orderId: other.id,
  });
  expect(await admin.orders.cancel({ orderId: other.id })).toEqual(cancelled);
  expect(await admin.inventory.orderCommitments({ orderId: other.id })).toEqual(
    cancelledAudit
  );
  expect((await admin.inventory.detail({ id: item.id })).physicalQuantity).toBe(
    "2.000000"
  );
});

test("mapped added quantities and both handover interfaces require identities while legacy orders remain optional", async () => {
  const { product, item, table } = await offering();
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  await expect(
    admin.orders.addItems({
      orderId: created.id,
      items: [{ productId: product.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    admin.orders.markDelivered({ orderId: created.id })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    admin.orders.markItemsDelivered({
      orderId: created.id,
      itemIds: created.items.map((row) => row.id),
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect((await admin.inventory.detail({ id: item.id })).physicalQuantity).toBe(
    "3.000000"
  );
  const input = { operationId: crypto.randomUUID(), orderId: created.id };
  const delivered = await admin.orders.markDelivered(input);
  expect(await admin.orders.markDelivered(input)).toEqual(delivered);
  const legacy = required(
    await admin.products.create({
      categoryId: product.categoryId,
      name: "Untracked legacy",
      price: 500,
      fulfillmentMode: "ready_to_serve",
    })
  );
  const legacyOrder = await admin.orders.create({
    tableId: table.id,
    items: [{ productId: legacy.id, quantity: 1 }],
  });
  await admin.orders.markDelivered({ orderId: legacyOrder.id });
  expect((await admin.inventory.detail({ id: item.id })).physicalQuantity).toBe(
    "2.000000"
  );
});

test("concurrent identical handover requests all recover one accepted result", async () => {
  for (const bulk of [false, true]) {
    const { product, item, table } = await offering();
    const created = await admin.orders.create({
      operationId: crypto.randomUUID(),
      tableId: table.id,
      items: [{ productId: product.id, quantity: 1 }],
    });
    const operationId = crypto.randomUUID();
    const request = () =>
      bulk
        ? admin.orders.markDelivered({ operationId, orderId: created.id })
        : admin.orders.markItemsDelivered({
            operationId,
            orderId: created.id,
            itemIds: created.items.map((row) => row.id),
          });
    const results = await Promise.all(Array.from({ length: 20 }, request));
    for (const result of results) {
      expect(result).toEqual(required(results[0]));
    }
    expect(
      (await admin.inventory.detail({ id: item.id })).movements.filter(
        (row) => row.reason === "sale"
      )
    ).toHaveLength(1);
  }
});

test("concurrent confirmation and added-quantity retries survive later catalog and order changes", async () => {
  const { product, item, table } = await offering();
  const input = {
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  };
  const creates = await Promise.all(
    Array.from({ length: 20 }, () => admin.orders.create(input))
  );
  const created = required(creates[0]);
  for (const result of creates) {
    expect(result).toEqual(created);
  }
  const addedInput = {
    operationId: crypto.randomUUID(),
    orderId: created.id,
    items: [{ productId: product.id, quantity: 1 }],
  };
  const adds = await Promise.all(
    Array.from({ length: 20 }, () => admin.orders.addItems(addedInput))
  );
  for (const result of adds) {
    expect(result).toEqual(required(adds[0]));
  }
  await admin.orders.cancel({ orderId: created.id });
  await admin.products.toggleAvailability({ id: product.id });
  expect(await admin.orders.create(input)).toEqual(created);
  expect(await admin.orders.addItems(addedInput)).toEqual(required(adds[0]));
  expect(await admin.inventory.detail({ id: item.id })).toMatchObject({
    physicalQuantity: "3.000000",
    reservedQuantity: "0.000000",
  });
});
