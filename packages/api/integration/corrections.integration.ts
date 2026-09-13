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

const adminId = "80000000-0000-4000-8000-000000000008";
const admin = appRouter.createCaller({
  session: {
    user: {
      id: adminId,
      name: "Admin",
      email: "correction-admin@example.test",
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
    email: "correction-admin@example.test",
    role: "admin",
  });
});

async function stock(lotTracked = false, totalCost: string | null = "100") {
  const item = await admin.inventory.create({
    name: "Counted stock",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked,
    expiryTracked: lotTracked,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "10",
    totalCost,
    source: "Supplier",
    lots: lotTracked
      ? [
          {
            label: "Counted lot",
            quantity: "10",
            receivedDate: "2026-01-01",
            expiryDate: "2030-01-01",
          },
        ]
      : [],
  });
  return await admin.inventory.detail({ id: item.id });
}

test("count preview leaves stock unchanged and confirmation appends the exact difference and audit", async () => {
  const item = await stock();
  const input = {
    itemId: item.id,
    kind: "count" as const,
    lotId: null,
    version: required(item.correctionVersion),
    countedQuantity: "7",
    reason: "Physical recount",
    source: "Signed count sheet",
  };
  const preview = await admin.inventory.previewCorrection(input);
  expect(preview.before.physicalQuantity).toBe("10.000000");
  expect(preview.after).toMatchObject({
    physicalQuantity: "7.000000",
    stockValue: "70.0000000000",
  });
  expect((await admin.inventory.detail({ id: item.id })).physicalQuantity).toBe(
    "10.000000"
  );
  const confirmed = await admin.inventory.correctStock({
    ...input,
    operationId: crypto.randomUUID(),
    version: preview.version,
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("7.000000");
  expect(result.receipts).toEqual(item.receipts);
  expect(result.movements).toHaveLength(2);
  expect(result.movements[0]).toMatchObject({
    correctionId: confirmed.correctionId,
    quantity: "-3.000000",
    value: "-30.0000000000",
  });
  expect(result.corrections[0]).toMatchObject({
    reason: input.reason,
    source: input.source,
    actorId: adminId,
    before: preview.before,
    after: preview.after,
  });
});

test("lot date correction changes eligibility and preserves original receipt and movement facts", async () => {
  const item = await stock(true);
  const lot = required(item.lots[0]);
  const input = {
    itemId: item.id,
    version: required(item.correctionVersion),
    kind: "lot_dates" as const,
    lotId: lot.id,
    receivedDate: "2020-01-01",
    expiryDate: "2020-01-02",
    reason: "Misread supplier date",
    source: "Original lot label",
  };
  const preview = await admin.inventory.previewCorrection(input);
  expect(preview.after).toMatchObject({
    physicalQuantity: "10.000000",
    availableQuantity: "0.000000",
    expiredQuantity: "10.000000",
    stockValue: "100.0000000000",
  });
  expect(
    (await admin.inventory.detail({ id: item.id })).lots[0]?.expiryDate
  ).toBe("2030-01-01");
  await admin.inventory.correctStock({
    ...input,
    operationId: crypto.randomUUID(),
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.lots[0]).toMatchObject({
    receivedDate: "2020-01-01",
    expiryDate: "2020-01-02",
  });
  expect(result.receipts).toEqual(item.receipts);
  expect(
    result.movements.find((row) => row.id === item.movements[0]?.id)
  ).toEqual(item.movements[0]);
  expect(result.corrections[0]?.before.lots[0]?.expiryDate).toBe("2030-01-01");
  expect(result.movements[0]).toMatchObject({
    quantity: "0.000000",
    value: "0.0000000000",
  });
});

test("explicit valuation resolves an unknown current pool without rewriting purchase or removal costs", async () => {
  const initial = await stock(false, null);
  await admin.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: initial.id,
    lotId: null,
    quantity: "2",
    reason: "waste",
  });
  const item = await admin.inventory.detail({ id: initial.id });
  const input = {
    itemId: item.id,
    version: required(item.correctionVersion),
    kind: "valuation" as const,
    stockValue: "120",
    reason: "Verified current inventory value",
    source: "Approved valuation worksheet",
  };
  const preview = await admin.inventory.previewCorrection(input);
  expect(preview.after).toMatchObject({
    physicalQuantity: "8.000000",
    stockValue: "120.0000000000",
    averageCost: "15.0000000000",
  });
  expect(
    (await admin.inventory.detail({ id: item.id })).valuation?.stockValue
  ).toBeNull();
  await admin.inventory.correctStock({
    ...input,
    operationId: crypto.randomUUID(),
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.valuation).toMatchObject({
    status: "complete",
    stockValue: "120.0000000000",
    averageCost: "15.0000000000",
  });
  expect(result.receipts).toEqual(item.receipts);
  expect(result.removals).toEqual(item.removals);
  expect(
    result.movements.find((row) => row.id === item.movements[0]?.id)
  ).toEqual(item.movements[0]);
  expect(result.corrections[0]).toMatchObject({
    kind: "valuation",
    before: { stockValue: null },
    after: { stockValue: "120.0000000000" },
  });
});

async function reserve(itemId: string, quantity: number) {
  const category = required(
    await admin.categories.create({ name: "Correction tests" })
  );
  const product = required(
    await admin.products.create({
      name: "Counted product",
      price: 500,
      categoryId: category.id,
      fulfillmentMode: "ready_to_serve",
    })
  );
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: product.id,
    itemId,
    quantityPerUnit: "1",
  });
  const table = required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 1000,
    })
  );
  return await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity }],
  });
}

test("count shortage preview preserves reservations and confirmation repairs commitments atomically", async () => {
  const original = await stock(true);
  const order = await reserve(original.id, 8);
  const item = await admin.inventory.detail({ id: original.id });
  const originalCommitments = await admin.inventory.orderCommitments({
    orderId: order.id,
  });
  const input = {
    itemId: item.id,
    kind: "count" as const,
    version: required(item.correctionVersion),
    lotId: required(item.lots[0]).id,
    countedQuantity: "3",
    reason: "Missing stock",
    source: "Recount",
  };
  const preview = await admin.inventory.previewCorrection(input);
  expect(preview.after).toMatchObject({
    physicalQuantity: "3.000000",
    reservedQuantity: "3.000000",
    availableQuantity: "0.000000",
  });
  expect(preview.after.commitments).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ quantity: "3.000000", status: "active" }),
      expect.objectContaining({ quantity: "5.000000", status: "shortage" }),
    ])
  );
  expect(await admin.inventory.orderCommitments({ orderId: order.id })).toEqual(
    originalCommitments
  );
  await admin.inventory.correctStock({
    ...input,
    operationId: crypto.randomUUID(),
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.corrections[0]?.after).toEqual(preview.after);
  const commitments = await admin.inventory.orderCommitments({
    orderId: order.id,
  });
  expect(
    commitments.find((row) => row.id === originalCommitments[0]?.id)?.status
  ).toBe("released");
  expect(commitments.find((row) => row.status === "shortage")?.quantity).toBe(
    "5.000000"
  );
});

test("supported opening count retains unknown value and permanently protects its quantity configuration", async () => {
  const config = {
    name: "Opening balance",
    canonicalUnit: "unit" as const,
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  };
  const created = await admin.inventory.create(config);
  const item = await admin.inventory.detail({ id: created.id });
  await admin.inventory.correctStock({
    itemId: item.id,
    kind: "count",
    lotId: null,
    version: required(item.correctionVersion),
    operationId: crypto.randomUUID(),
    countedQuantity: "5",
    reason: "Opening count",
    source: "Approved opening worksheet",
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({
    physicalQuantity: "5.000000",
    valuation: { status: "incomplete", stockValue: null, averageCost: null },
  });
  expect(result.receipts).toHaveLength(0);
  await expect(
    admin.inventory.update({ ...config, id: item.id, lotTracked: true })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

function countInput(
  item: Awaited<ReturnType<typeof stock>>,
  countedQuantity = "7"
) {
  return {
    itemId: item.id,
    kind: "count" as const,
    lotId: item.lots[0]?.id ?? null,
    version: required(item.correctionVersion),
    countedQuantity,
    reason: "Physical recount",
    source: "Signed count sheet",
  };
}

test("count cutoffs reject removal-restoration ABA both before preview and after confirmation preview", async () => {
  const item = await stock();
  const input = countInput(item);
  const preview = await admin.inventory.previewCorrection(input);
  const removal = await admin.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: null,
    quantity: "2",
    reason: "waste",
  });
  await admin.inventory.correctRemoval({
    operationId: crypto.randomUUID(),
    removalId: removal.removalId,
  });
  expect((await admin.inventory.detail({ id: item.id })).physicalQuantity).toBe(
    "10.000000"
  );
  await expect(admin.inventory.previewCorrection(input)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  await expect(
    admin.inventory.correctStock({
      ...input,
      version: preview.version,
      operationId: crypto.randomUUID(),
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(
    (await admin.inventory.detail({ id: item.id })).corrections
  ).toHaveLength(0);
});

test("reservation creation and cancellation invalidate a count even when availability returns to its original value", async () => {
  const item = await stock();
  const input = countInput(item);
  const order = await reserve(item.id, 2);
  await expect(
    admin.inventory.correctStock({ ...input, operationId: crypto.randomUUID() })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  await admin.orders.cancel({ orderId: order.id });
  const after = await admin.inventory.detail({ id: item.id });
  expect(after.physicalQuantity).toBe(item.physicalQuantity);
  expect(after.availableQuantity).toBe(item.availableQuantity);
  await expect(admin.inventory.previewCorrection(input)).rejects.toMatchObject({
    code: "CONFLICT",
  });
});

test("date and valuation ABA corrections invalidate earlier cutoffs despite identical final balances", async () => {
  const initial = await stock(true);
  const cutoff = countInput(initial);
  for (const expiryDate of ["2031-01-01", "2030-01-01"]) {
    const item = await admin.inventory.detail({ id: initial.id });
    await admin.inventory.correctStock({
      itemId: item.id,
      version: required(item.correctionVersion),
      operationId: crypto.randomUUID(),
      kind: "lot_dates",
      lotId: required(item.lots[0]).id,
      receivedDate: "2026-01-01",
      expiryDate,
      reason: "Date verification",
      source: "Label",
    });
  }
  await expect(
    admin.inventory.correctStock({
      ...cutoff,
      operationId: crypto.randomUUID(),
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const valued = await admin.inventory.detail({ id: initial.id });
  const valuationCutoff = countInput(valued);
  for (const stockValue of ["200", "100"]) {
    const item = await admin.inventory.detail({ id: initial.id });
    await admin.inventory.correctStock({
      itemId: item.id,
      version: required(item.correctionVersion),
      operationId: crypto.randomUUID(),
      kind: "valuation",
      stockValue,
      reason: "Value verification",
      source: "Worksheet",
    });
  }
  const after = await admin.inventory.detail({ id: initial.id });
  expect(after.physicalQuantity).toBe(initial.physicalQuantity);
  expect(after.valuation).toEqual(initial.valuation);
  await expect(
    admin.inventory.previewCorrection(valuationCutoff)
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("concurrent correction retries post once and reject changed payloads across item targets", async () => {
  const item = await stock();
  const input = { ...countInput(item), operationId: crypto.randomUUID() };
  const [first, retry] = await Promise.all([
    admin.inventory.correctStock(input),
    admin.inventory.correctStock(input),
  ]);
  expect(first).toEqual(retry);
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("7.000000");
  expect(result.corrections).toHaveLength(1);
  expect(result.movements).toHaveLength(2);
  await expect(
    admin.inventory.correctStock({ ...input, countedQuantity: "6" })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const other = await stock();
  await expect(
    admin.inventory.correctStock({ ...input, itemId: other.id })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  await admin.inventory.archive({ id: item.id });
  expect(await admin.inventory.correctStock(input)).toEqual(first);
});

test("a count racing customer handover cannot overwrite the consumed quantity", async () => {
  const initial = await stock();
  const order = await reserve(initial.id, 2);
  const item = await admin.inventory.detail({ id: initial.id });
  const [correction, delivery] = await Promise.allSettled([
    admin.inventory.correctStock({
      ...countInput(item, "5"),
      operationId: crypto.randomUUID(),
    }),
    admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: order.id,
      itemIds: order.items.map((line) => line.id),
    }),
  ]);
  expect(delivery.status).toBe("fulfilled");
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe(
    correction.status === "fulfilled" ? "3.000000" : "8.000000"
  );
  if (correction.status === "rejected") {
    expect(correction.reason).toMatchObject({ code: "CONFLICT" });
  }
  expect(result.movements.filter((row) => row.reason === "sale")).toHaveLength(
    1
  );
});

test("restored count previews one combined commitment per order line and lot", async () => {
  const initial = await stock(true);
  await reserve(initial.id, 8);
  const item = await admin.inventory.detail({ id: initial.id });
  await admin.inventory.correctStock({
    ...countInput(item, "3"),
    operationId: crypto.randomUUID(),
  });
  const reduced = await admin.inventory.detail({ id: item.id });
  const preview = await admin.inventory.previewCorrection(
    countInput(reduced, "10")
  );
  expect(preview.after.commitments).toHaveLength(1);
  expect(preview.after.commitments[0]).toMatchObject({
    status: "active",
    quantity: "8.000000",
    lotId: required(item.lots[0]).id,
  });
  await admin.inventory.correctStock({
    ...countInput(reduced, "10"),
    operationId: crypto.randomUUID(),
  });
  expect(
    (await admin.inventory.detail({ id: item.id })).corrections[0]?.after
  ).toEqual(preview.after);
});

test("expiry correction reallocates eligible stock and records the uncovered remainder without deleting promises", async () => {
  const original = await stock(true);
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: original.id,
    purchaseUnit: "unit",
    quantity: "5",
    totalCost: "50",
    source: "Supplier",
    lots: [
      {
        label: "Replacement",
        quantity: "5",
        receivedDate: "2026-01-01",
        expiryDate: "2031-01-01",
      },
    ],
  });
  const order = await reserve(original.id, 8);
  const prior = await admin.inventory.orderCommitments({ orderId: order.id });
  const item = await admin.inventory.detail({ id: original.id });
  const input = {
    itemId: item.id,
    kind: "lot_dates" as const,
    version: required(item.correctionVersion),
    lotId: required(item.lots.find((lot) => lot.label === "Counted lot")).id,
    receivedDate: "2020-01-01",
    expiryDate: "2020-01-02",
    reason: "Expired label discovered",
    source: "Supplier label",
  };
  const preview = await admin.inventory.previewCorrection(input);
  expect(preview.after).toMatchObject({
    physicalQuantity: "15.000000",
    reservedQuantity: "5.000000",
    expiredQuantity: "10.000000",
    stockValue: "150.0000000000",
  });
  expect(preview.after.commitments).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        status: "active",
        quantity: "5.000000",
        lotId: required(item.lots.find((lot) => lot.label === "Replacement"))
          .id,
      }),
      expect.objectContaining({ status: "shortage", quantity: "3.000000" }),
    ])
  );
  await admin.inventory.correctStock({
    ...input,
    operationId: crypto.randomUUID(),
  });
  const commitments = await admin.inventory.orderCommitments({
    orderId: order.id,
  });
  expect(commitments.find((row) => row.id === prior[0]?.id)?.status).toBe(
    "released"
  );
  expect(
    (await admin.inventory.detail({ id: item.id })).corrections[0]?.after
  ).toEqual(preview.after);
  await expect(
    admin.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: order.id,
      itemIds: order.items.map((line) => line.id),
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("unknown counts stay incomplete until fully depleted and later known receipts begin a known pool", async () => {
  const initial = await stock(false, null);
  await admin.inventory.correctStock({
    ...countInput(initial, "12"),
    operationId: crypto.randomUUID(),
  });
  const increased = await admin.inventory.detail({ id: initial.id });
  expect(increased.valuation).toMatchObject({
    status: "incomplete",
    stockValue: null,
  });
  await admin.inventory.correctStock({
    ...countInput(increased, "5"),
    operationId: crypto.randomUUID(),
  });
  const decreased = await admin.inventory.detail({ id: initial.id });
  expect(decreased.valuation).toMatchObject({
    status: "incomplete",
    stockValue: null,
  });
  await admin.inventory.correctStock({
    ...countInput(decreased, "0"),
    operationId: crypto.randomUUID(),
  });
  const empty = await admin.inventory.detail({ id: initial.id });
  expect(empty.valuation).toMatchObject({
    status: "complete",
    stockValue: "0.0000000000",
    averageCost: "0.0000000000",
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: initial.id,
    purchaseUnit: "unit",
    quantity: "2",
    totalCost: "30",
    source: "Supplier",
    lots: [],
  });
  expect(
    (await admin.inventory.detail({ id: initial.id })).valuation
  ).toMatchObject({
    stockValue: "30.0000000000",
    averageCost: "15.0000000000",
  });
});

test("known receipts in an unknown pool keep sale and non-sale history incomplete after depletion and replenishment", async () => {
  const initial = await stock(false, null);
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: initial.id,
    purchaseUnit: "unit",
    quantity: "2",
    totalCost: "40",
    source: "Known receipt in unknown pool",
    lots: [],
  });
  const mixed = await admin.inventory.detail({ id: initial.id });
  expect(mixed.valuation).toMatchObject({
    status: "incomplete",
    stockValue: null,
    averageCost: null,
  });
  const order = await reserve(initial.id, 3);
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: order.id,
    itemIds: order.items.map((line) => line.id),
  });
  await admin.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: initial.id,
    lotId: null,
    quantity: "9",
    reason: "own_consumption",
  });
  const empty = await admin.inventory.detail({ id: initial.id });
  expect(empty.physicalQuantity).toBe("0.000000");
  expect(empty.valuation).toMatchObject({
    stockValue: "0.0000000000",
    averageCost: "0.0000000000",
  });
  for (const reason of ["sale", "own_consumption"]) {
    expect(
      empty.movements.find((movement) => movement.reason === reason)
    ).toMatchObject({
      value: null,
      unitCost: null,
      valuationStatus: "incomplete",
    });
  }
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: initial.id,
    purchaseUnit: "unit",
    quantity: "2",
    totalCost: "60",
    source: "Known replenishment",
    lots: [],
  });
  const replenished = await admin.inventory.detail({ id: initial.id });
  expect(replenished.valuation).toMatchObject({
    status: "complete",
    stockValue: "60.0000000000",
    averageCost: "30.0000000000",
  });
  for (const movement of empty.movements) {
    expect(replenished.movements.find((row) => row.id === movement.id)).toEqual(
      movement
    );
  }
  for (const receipt of mixed.receipts) {
    expect(replenished.receipts.find((row) => row.id === receipt.id)).toEqual(
      receipt
    );
  }
});

test("correcting a removal restores quantity without undoing subsequently corrected lot dates", async () => {
  const initial = await stock(true);
  const lot = required(initial.lots[0]);
  const removed = await admin.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: initial.id,
    lotId: lot.id,
    quantity: "2",
    reason: "waste",
  });
  const item = await admin.inventory.detail({ id: initial.id });
  await admin.inventory.correctStock({
    itemId: item.id,
    version: required(item.correctionVersion),
    operationId: crypto.randomUUID(),
    kind: "lot_dates",
    lotId: lot.id,
    receivedDate: "2020-01-01",
    expiryDate: "2020-01-02",
    reason: "Label error",
    source: "Label",
  });
  await admin.inventory.correctRemoval({
    operationId: crypto.randomUUID(),
    removalId: removed.removalId,
  });
  const after = await admin.inventory.detail({ id: item.id });
  expect(after).toMatchObject({
    physicalQuantity: "10.000000",
    availableQuantity: "0.000000",
    expiredQuantity: "10.000000",
  });
  expect(after.lots[0]).toMatchObject({
    receivedDate: "2020-01-01",
    expiryDate: "2020-01-02",
  });
});

test("invalid corrections reject precision, incompatible lots, missing evidence and empty-pool value without posting", async () => {
  const item = await stock();
  const input = countInput(item);
  for (const patch of [
    { countedQuantity: "-1" },
    { countedQuantity: "1.0000001" },
    { countedQuantity: "1e2" },
    { countedQuantity: "2.5" },
    { countedQuantity: "100000000000000" },
    { countedQuantity: "10" },
    { lotId: crypto.randomUUID() },
    { reason: " " },
    { source: " " },
  ]) {
    await expect(
      admin.inventory.correctStock({
        ...input,
        ...patch,
        operationId: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
  const tracked = await stock(true);
  for (const patch of [{ lotId: null }, { lotId: crypto.randomUUID() }]) {
    await expect(
      admin.inventory.previewCorrection({ ...countInput(tracked), ...patch })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
  const dates = {
    itemId: tracked.id,
    kind: "lot_dates" as const,
    version: required(tracked.correctionVersion),
    lotId: required(tracked.lots[0]).id,
    receivedDate: "2026-01-01",
    expiryDate: "2020-01-01",
    reason: "Date correction",
    source: "Label",
  };
  await expect(admin.inventory.previewCorrection(dates)).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  await expect(
    admin.inventory.previewCorrection({ ...dates, receivedDate: "2026-02-30" })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    admin.inventory.previewCorrection({
      ...dates,
      itemId: item.id,
      version: required(item.correctionVersion),
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await admin.inventory.correctStock({
    ...input,
    countedQuantity: "0",
    operationId: crypto.randomUUID(),
  });
  const empty = await admin.inventory.detail({ id: item.id });
  await expect(
    admin.inventory.correctStock({
      itemId: item.id,
      version: required(empty.correctionVersion),
      kind: "valuation",
      stockValue: "5",
      reason: "Value",
      source: "Sheet",
      operationId: crypto.randomUUID(),
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(
    (await admin.inventory.detail({ id: tracked.id })).corrections
  ).toHaveLength(0);
  expect(
    (await admin.inventory.detail({ id: item.id })).corrections
  ).toHaveLength(1);
});

test("only admin can preview or post corrections and operational projections never disclose correction value snapshots", async () => {
  const item = await stock(false, null);
  await admin.inventory.correctStock({
    itemId: item.id,
    version: required(item.correctionVersion),
    operationId: crypto.randomUUID(),
    kind: "valuation",
    stockValue: "987.654321",
    reason: "Verified value",
    source: "Private worksheet",
  });
  const current = await admin.inventory.detail({ id: item.id });
  for (const role of ["mesera", "cocina", "caja"]) {
    const caller = appRouter.createCaller({
      session: {
        user: {
          id: adminId,
          name: "Operator",
          email: "operator@example.test",
          emailVerified: true,
          role,
          banned: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "operator",
          userId: adminId,
          token: "operator",
          expiresAt: new Date(Date.now() + 3_600_000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
    });
    await expect(
      caller.inventory.previewCorrection(countInput(current))
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.inventory.correctStock({
        ...countInput(current),
        operationId: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const detail = await caller.inventory.detail({ id: item.id });
    expect(detail.corrections).toEqual([]);
    expect(detail.correctionVersion).toBeNull();
    expect(detail).not.toHaveProperty("revision");
    expect(JSON.stringify(detail)).not.toContain("987.654321");
    expect(JSON.stringify(detail)).not.toContain("Private worksheet");
    expect(JSON.stringify(await caller.inventory.list({}))).not.toContain(
      "987.654321"
    );
  }
  const { sql } = await import("drizzle-orm");
  await db.execute(sql`CREATE ROLE alina_correction_probe NOLOGIN`);
  await db.execute(sql`GRANT USAGE ON SCHEMA public TO alina_correction_probe`);
  await db.execute(
    sql`GRANT SELECT ON stock_correction TO alina_correction_probe`
  );
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE alina_correction_probe`);
      expect(
        (await tx.execute(sql`SELECT * FROM stock_correction`)).rows
      ).toEqual([]);
    });
  } finally {
    await db.execute(sql`DROP OWNED BY alina_correction_probe`);
    await db.execute(sql`DROP ROLE alina_correction_probe`);
  }
});

test("failed correction ledger persistence rolls back balance, revision, audit and repaired reservations and permits retry", async () => {
  const { sql } = await import("drizzle-orm");
  const original = await stock(true);
  const order = await reserve(original.id, 8);
  const item = await admin.inventory.detail({ id: original.id });
  const commitments = await admin.inventory.orderCommitments({
    orderId: order.id,
  });
  const input = { ...countInput(item, "3"), operationId: crypto.randomUUID() };
  await db.execute(
    sql`CREATE FUNCTION reject_stock_correction_movement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.correction_id IS NOT NULL THEN RAISE EXCEPTION 'injected correction movement failure'; END IF; RETURN NEW; END $$`
  );
  await db.execute(
    sql`CREATE TRIGGER reject_correction_movement BEFORE INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION reject_stock_correction_movement()`
  );
  try {
    await expect(admin.inventory.correctStock(input)).rejects.toThrow();
    expect(await admin.inventory.detail({ id: item.id })).toEqual(item);
    expect(
      await admin.inventory.orderCommitments({ orderId: order.id })
    ).toEqual(commitments);
  } finally {
    await db.execute(
      sql`DROP TRIGGER reject_correction_movement ON stock_movement`
    );
    await db.execute(sql`DROP FUNCTION reject_stock_correction_movement()`);
  }
  await admin.inventory.correctStock(input);
  const after = await admin.inventory.detail({ id: item.id });
  expect(after.physicalQuantity).toBe("3.000000");
  expect(after.corrections).toHaveLength(1);
  expect(
    (await admin.inventory.orderCommitments({ orderId: order.id })).find(
      (row) => row.status === "shortage"
    )?.quantity
  ).toBe("5.000000");
});

test("a Bogota business-date rollover invalidates the count eligibility preview", async () => {
  const { setSystemTime } = await import("bun:test");
  try {
    setSystemTime(new Date("2026-09-12T04:59:59Z"));
    const item = await stock(true);
    const input = countInput(item);
    await admin.inventory.previewCorrection(input);
    setSystemTime(new Date("2026-09-12T05:00:00Z"));
    await expect(
      admin.inventory.correctStock({
        ...input,
        operationId: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  } finally {
    setSystemTime();
  }
});
