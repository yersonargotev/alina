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

const adminId = "20000000-0000-4000-8000-000000000001";
const admin = appRouter.createCaller({
  session: {
    user: {
      id: adminId,
      name: "Admin",
      email: "inventory-admin@example.test",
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
    email: "inventory-admin@example.test",
    role: "admin",
  });
});

test("fractional receipts preserve exact quantity and purchase-unit snapshots", async () => {
  const item = await admin.inventory.create({
    name: "Flour",
    canonicalUnit: "g",
    increment: "0.001",
    lowStockThreshold: "100",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "bag", factor: "1000" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bag",
    quantity: "0.123456",
    totalCost: "250.1234567891",
    source: "Supplier",
    lots: [],
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("123.456000");
  expect(result.receipts[0]).toMatchObject({
    enteredQuantity: "0.123456",
    purchaseUnit: "bag",
    factor: "1000.000000",
    canonicalQuantity: "123.456000",
    totalCost: "250.1234567891",
    actorId: adminId,
  });
  expect(result.movements[0]).toMatchObject({
    quantity: "123.456000",
    value: "250.1234567891",
  });
});

test("separate expiry lots keep physical stock while exposing eligible and unknown quantities", async () => {
  const item = await admin.inventory.create({
    name: "Milk",
    canonicalUnit: "ml",
    increment: "0.1",
    lowStockThreshold: "10",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 3650,
    purchaseUnits: [{ name: "bottle", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bottle",
    quantity: "12",
    totalCost: "24",
    source: "Dairy",
    lots: [
      {
        label: "Expired",
        quantity: "3",
        receivedDate: "2020-01-01",
        expiryDate: "2020-01-02",
      },
      {
        label: "Current",
        quantity: "5",
        receivedDate: "2020-01-01",
        expiryDate: "2030-01-01",
      },
      {
        label: "Unknown",
        quantity: "4",
        receivedDate: "2020-01-01",
        expiryDate: null,
      },
    ],
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({
    physicalQuantity: "12.000000",
    availableQuantity: "5.000000",
    expiredQuantity: "3.000000",
    unknownEligibilityQuantity: "4.000000",
    reservedQuantity: "0.000000",
    lowStock: true,
  });
  expect(result.lots).toHaveLength(3);
  expect(result.lots.find((lot) => lot.label === "Current")).toMatchObject({
    eligibility: "eligible",
    upcomingExpiry: true,
  });
  expect(
    (await admin.inventory.list({})).find((entry) => entry.id === item.id)
      ?.availableQuantity
  ).toBe("5.000000");
});

test("receipt validation rejects inexact, incompatible, and inconsistent stock without posting", async () => {
  const config = {
    name: "Exact stock",
    canonicalUnit: "g" as const,
    increment: "0.01",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "bag", factor: "2.5" }],
  };
  await expect(
    admin.inventory.create({ ...config, increment: "0" })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    admin.inventory.create({
      ...config,
      purchaseUnits: [{ name: "ml", factor: "1" }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const item = await admin.inventory.create(config);
  const receipt = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bag",
    quantity: "2",
    totalCost: "5",
    source: "Supplier",
    lots: [
      {
        label: "Lot",
        quantity: "5",
        receivedDate: "2026-01-01",
        expiryDate: "2026-01-02",
      },
    ],
  };
  for (const changes of [
    { quantity: "0" },
    { quantity: "0.001" },
    { quantity: "1.0000001" },
    { quantity: "100000000000000" },
    { quantity: "99999999999999" },
    { quantity: "1e3" },
    { quantity: "NaN" },
    { quantity: "-1" },
    { purchaseUnit: "ml" },
    { totalCost: "1.00000000001" },
    { totalCost: "1000000000000000000" },
    { lots: [] },
    { lots: [{ ...required(receipt.lots[0]), quantity: "4" }] },
    { lots: [{ ...required(receipt.lots[0]), expiryDate: "2025-12-31" }] },
  ]) {
    await expect(
      admin.inventory.receive({ ...receipt, ...changes })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("0.000000");
  expect(result.receipts).toHaveLength(0);
  expect(result.movements).toHaveLength(0);
  expect(result.lots).toHaveLength(0);
});

test("concurrent and duplicate receipts post once and retain weighted and incomplete valuations", async () => {
  const item = await admin.inventory.create({
    name: "Valued stock",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  const first = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "2",
    totalCost: "10",
    source: "Supplier",
    lots: [],
  };
  await Promise.all([
    admin.inventory.receive(first),
    admin.inventory.receive(first),
  ]);
  await expect(
    admin.inventory.receive({ ...first, totalCost: "12" })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  await Promise.all([
    admin.inventory.receive({
      ...first,
      operationId: crypto.randomUUID(),
      quantity: "3",
      totalCost: "30",
    }),
    admin.inventory.receive({
      ...first,
      operationId: crypto.randomUUID(),
      quantity: "5",
      totalCost: "60",
    }),
  ]);
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({
    physicalQuantity: "10.000000",
    valuation: {
      status: "complete",
      stockValue: "100.0000000000",
      averageCost: "10.0000000000",
    },
  });
  expect(result.receipts).toHaveLength(3);
  expect(result.movements).toHaveLength(3);
  await admin.inventory.receive({
    ...first,
    operationId: crypto.randomUUID(),
    totalCost: null,
  });
  await admin.inventory.receive({
    ...first,
    operationId: crypto.randomUUID(),
    totalCost: "50",
  });
  const incomplete = await admin.inventory.detail({ id: item.id });
  expect(incomplete).toMatchObject({
    physicalQuantity: "14.000000",
    valuation: { status: "incomplete", stockValue: null, averageCost: null },
  });
  expect(incomplete.receipts.map((receipt) => receipt.totalCost)).toEqual([
    "50.0000000000",
    null,
    expect.any(String),
    expect.any(String),
    "10.0000000000",
  ]);
});

test("configuration edits preserve receipt conversion history and archived references", async () => {
  const config = {
    name: "Packaged flour",
    canonicalUnit: "g" as const,
    increment: "0.001",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "bag", factor: "1000" }],
  };
  const item = await admin.inventory.create(config);
  const receipt = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bag",
    quantity: "0.001",
    totalCost: "5",
    source: "Supplier",
    lots: [],
  };
  await admin.inventory.receive(receipt);
  for (const changes of [
    { canonicalUnit: "ml" as const },
    { increment: "1" },
    { lotTracked: true },
    { expiryTracked: true, lotTracked: true },
  ]) {
    await expect(
      admin.inventory.update({ ...config, ...changes, id: item.id })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  }
  await admin.inventory.update({
    ...config,
    id: item.id,
    name: "Renamed flour",
    purchaseUnits: [{ name: "bag", factor: "500" }],
  });
  await admin.inventory.receive(receipt);
  await admin.inventory.receive({
    ...receipt,
    operationId: crypto.randomUUID(),
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("1.500000");
  expect(result.receipts.map((entry) => entry.factor)).toEqual([
    "500.000000",
    "1000.000000",
  ]);
  await admin.inventory.archive({ id: item.id });
  expect(
    (await admin.inventory.list({})).find((entry) => entry.id === item.id)
  ).toBeUndefined();
  expect(
    (await admin.inventory.list({ includeArchived: true })).find(
      (entry) => entry.id === item.id
    )?.archived
  ).toBe(true);
  expect((await admin.inventory.detail({ id: item.id })).receipts).toHaveLength(
    2
  );
  await expect(
    admin.inventory.receive({ ...receipt, operationId: crypto.randomUUID() })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("operational roles can inspect quantities and dates without any purchase costs or valuations", async () => {
  const config = {
    name: "Restricted costs",
    canonicalUnit: "unit" as const,
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  };
  const item = await admin.inventory.create(config);
  const receipt = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "2",
    totalCost: "123.456789",
    source: "Supplier",
    lots: [],
  };
  await admin.inventory.receive(receipt);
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
    const result = await caller.inventory.detail({ id: item.id });
    expect(result.physicalQuantity).toBe("2.000000");
    expect(result.valuation).toBeNull();
    expect(result.receipts[0]).not.toHaveProperty("totalCost");
    expect(result.receipts[0]).not.toHaveProperty("payload");
    expect(result.movements[0]).not.toHaveProperty("value");
    expect(JSON.stringify(await caller.inventory.list({}))).not.toContain(
      "123.456789"
    );
    for (const operation of [
      () => caller.inventory.create(config),
      () => caller.inventory.update({ ...config, id: item.id }),
      () => caller.inventory.archive({ id: item.id }),
      () =>
        caller.inventory.receive({
          ...receipt,
          operationId: crypto.randomUUID(),
        }),
    ]) {
      await expect(operation()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  }
});

test("failed movement persistence rolls back receipt, lots, balance and valuation and permits retry", async () => {
  const { sql } = await import("drizzle-orm");
  const item = await admin.inventory.create({
    name: "Rollback",
    canonicalUnit: "g",
    increment: "0.001",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "g", factor: "1" }],
  });
  const receipt = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "g",
    quantity: "2",
    totalCost: "10",
    source: "Supplier",
    lots: [
      {
        label: "Lot",
        quantity: "2",
        receivedDate: "2026-01-01",
        expiryDate: "2030-01-01",
      },
    ],
  };
  // Fault injection is limited to this disposable database; observe only public operations.
  await db.execute(
    sql`CREATE FUNCTION reject_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected movement failure'; END $$`
  );
  await db.execute(
    sql`CREATE TRIGGER reject_movement BEFORE INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION reject_stock_movement()`
  );
  try {
    await expect(admin.inventory.receive(receipt)).rejects.toThrow();
    const result = await admin.inventory.detail({ id: item.id });
    expect(result).toMatchObject({
      physicalQuantity: "0.000000",
      valuation: { stockValue: "0.0000000000", averageCost: "0.0000000000" },
      receipts: [],
      movements: [],
      lots: [],
    });
  } finally {
    await db.execute(sql`DROP TRIGGER reject_movement ON stock_movement`);
    await db.execute(sql`DROP FUNCTION reject_stock_movement()`);
  }
  await admin.inventory.receive(receipt);
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("2.000000");
  expect(result.receipts).toHaveLength(1);
  expect(result.lots).toHaveLength(1);
});

test("aggregate overflow is explicitly rejected without losing the earlier exact receipt", async () => {
  const item = await admin.inventory.create({
    name: "Large stock",
    canonicalUnit: "g",
    increment: "0.000001",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "g", factor: "1" }],
  });
  const receipt = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "g",
    quantity: "99999999999999.999999",
    totalCost: "999999999999999999.9999999999",
    source: "Supplier",
    lots: [],
  };
  await admin.inventory.receive(receipt);
  await expect(
    admin.inventory.receive({
      ...receipt,
      operationId: crypto.randomUUID(),
      quantity: "0.000001",
      totalCost: "0",
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("99999999999999.999999");
  expect(result.valuation?.stockValue).toBe("999999999999999999.9999999999");
  expect(result.receipts).toHaveLength(1);
});

test("receipt retry returns the original result after later stock and configuration changes", async () => {
  const config = {
    name: "Stable receipt",
    canonicalUnit: "g" as const,
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "bag", factor: "10" }],
  };
  const item = await admin.inventory.create(config);
  const receipt = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bag",
    quantity: "2",
    totalCost: "5",
    source: "Supplier",
    lots: [],
  };
  const original = await admin.inventory.receive(receipt);
  await admin.inventory.receive({
    ...receipt,
    operationId: crypto.randomUUID(),
    totalCost: "10",
  });
  await admin.inventory.update({
    ...config,
    id: item.id,
    purchaseUnits: [{ name: "bag", factor: "20" }],
  });
  await admin.inventory.archive({ id: item.id });
  expect(await admin.inventory.receive(receipt)).toEqual(original);
});

test("lot movements reconcile exact receipt value and preserve applied costs and timestamps", async () => {
  const item = await admin.inventory.create({
    name: "Split value",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "3",
    totalCost: "1",
    source: "Supplier",
    lots: ["A", "B", "C"].map((label) => ({
      label,
      quantity: "1",
      receivedDate: "2026-01-01",
      expiryDate: null,
    })),
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.movements).toHaveLength(3);
  expect(result.movements.map((entry) => entry.value).toSorted()).toEqual([
    "0.3333333333",
    "0.3333333333",
    "0.3333333334",
  ]);
  expect(
    result.movements.every((entry) =>
      result.lots.some((lot) => lot.id === entry.lotId)
    )
  ).toBe(true);
  expect(result.receipts[0]).toMatchObject({
    unitCost: "0.3333333333",
    currency: "USD",
    valuationStatus: "complete",
  });
  expect(result.movements[0]).toMatchObject({
    unitCost: "0.3333333333",
    currency: "USD",
    valuationStatus: "complete",
  });
  expect(result.movements[0]?.effectiveAt).toBeInstanceOf(Date);
  expect(result.movements[0]?.recordedAt).toBeInstanceOf(Date);
});

test("expiry is eligible through the last Bogota calendar day and expires at local midnight", async () => {
  const { setSystemTime } = await import("bun:test");
  const item = await admin.inventory.create({
    name: "Expiry boundary",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 0,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "1",
    totalCost: null,
    source: "Supplier",
    lots: [
      {
        label: "Last day",
        quantity: "1",
        receivedDate: "2026-09-10",
        expiryDate: "2026-09-10",
      },
    ],
  });
  try {
    setSystemTime(new Date("2026-09-11T04:59:59Z"));
    const eligible = await admin.inventory.detail({ id: item.id });
    expect(eligible.availableQuantity).toBe("1.000000");
    expect(eligible.lots[0]?.upcomingExpiry).toBe(true);
    setSystemTime(new Date("2026-09-11T05:00:00Z"));
    const expired = await admin.inventory.detail({ id: item.id });
    expect(expired).toMatchObject({
      availableQuantity: "0.000000",
      physicalQuantity: "1.000000",
      expiredQuantity: "1.000000",
    });
  } finally {
    setSystemTime();
  }
});

test("numeric JSON and array values cannot bypass the decimal-string procedure contract", async () => {
  const config = {
    name: "String contract",
    canonicalUnit: "unit" as const,
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  };
  const item = await admin.inventory.create(config);
  const receipt = {
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "1",
    totalCost: "2",
    source: "Supplier",
    lots: [
      {
        label: "Lot",
        quantity: "1",
        receivedDate: "2026-01-01",
        expiryDate: null,
      },
    ],
  };
  await expect(
    // @ts-expect-error Deliberately cross the public runtime boundary with JSON numeric input.
    admin.inventory.receive({ ...receipt, quantity: 1 })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    admin.inventory.receive({
      ...receipt,
      // @ts-expect-error Nested arrays obey the same decimal-string contract.
      lots: [{ ...required(receipt.lots[0]), quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    admin.inventory.create({
      ...config,
      // @ts-expect-error JSON configuration factors must never enter storage as numbers.
      purchaseUnits: [{ name: "unit", factor: 1 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result.physicalQuantity).toBe("0.000000");
  expect(result.receipts).toHaveLength(0);
});

test("direct unprivileged database readers cannot bypass inventory cost projection", async () => {
  const { sql } = await import("drizzle-orm");
  await db.execute(sql`CREATE ROLE alina_inventory_probe NOLOGIN`);
  await db.execute(sql`GRANT USAGE ON SCHEMA public TO alina_inventory_probe`);
  await db.execute(
    sql`GRANT SELECT ON stock_item, stock_receipt, stock_lot, stock_movement TO alina_inventory_probe`
  );
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE alina_inventory_probe`);
      // The public SQL permission boundary must return no rows even with table SELECT grants.
      for (const table of [
        "stock_item",
        "stock_receipt",
        "stock_lot",
        "stock_movement",
      ]) {
        const result = await tx.execute(
          sql`SELECT * FROM ${sql.identifier(table)}`
        );
        expect(result.rows).toEqual([]);
      }
    });
  } finally {
    await db.execute(sql`DROP OWNED BY alina_inventory_probe`);
    await db.execute(sql`DROP ROLE alina_inventory_probe`);
  }
});
