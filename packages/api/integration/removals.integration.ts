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

const adminId = "20000000-0000-4000-8000-000000000002";

function callerFor(role: "admin" | "mesera" | "cocina" | "caja") {
  return appRouter.createCaller({
    session: {
      user: {
        id: adminId,
        name: "Operator",
        email: "removal-operator@example.test",
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: "removal-operator",
        userId: adminId,
        token: "removal-operator",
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
    name: "Removal Admin",
    email: "removal-admin@example.test",
    role: "admin",
  });
});

async function lotTrackedItem() {
  const item = await admin.inventory.create({
    name: `Removal flour ${crypto.randomUUID()}`,
    canonicalUnit: "g",
    increment: "0.001",
    lowStockThreshold: "100",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 30,
    purchaseUnits: [{ name: "bag", factor: "1000" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bag",
    quantity: "0.01",
    totalCost: "100",
    source: "Supplier",
    lots: [
      {
        label: "Lot A",
        quantity: "10",
        receivedDate: "2026-01-01",
        expiryDate: "2030-01-01",
      },
    ],
  });
  return item;
}

test("cocina records waste against a lot, removing quantity and value once", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));

  const removal = await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "3",
    reason: "waste",
  });
  expect(removal).toMatchObject({ itemId: item.id });

  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "7.000000" });
  expect(result.lots.find((entry) => entry.id === lot.id)).toMatchObject({
    quantity: "10.000000",
    remainingQuantity: "7.000000",
  });
  const movement = required(
    result.movements.find((entry) => entry.reason === "waste")
  );
  expect(movement).toMatchObject({
    quantity: "-3.000000",
    lotId: lot.id,
    removalId: removal.removalId,
    unitCost: "10.0000000000",
    value: "-30.0000000000",
    valuationStatus: "complete",
    actorId: adminId,
  });
  expect(result.valuation).toMatchObject({
    status: "complete",
    stockValue: "70.0000000000",
    averageCost: "10.0000000000",
  });
  expect(
    result.removals.find((entry) => entry.id === removal.removalId)
  ).toMatchObject({
    quantity: "3.000000",
    reason: "waste",
    lotId: lot.id,
    actorId: adminId,
  });
});

test("caja records own consumption on stock without lots", async () => {
  const item = await admin.inventory.create({
    name: `Removal sugar ${crypto.randomUUID()}`,
    canonicalUnit: "g",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "bag", factor: "1000" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bag",
    quantity: "5",
    totalCost: "50",
    source: "Supplier",
    lots: [],
  });
  const removal = await caja.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: null,
    quantity: "2000",
    reason: "own_consumption",
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "3000.000000" });
  expect(
    result.movements.find((entry) => entry.reason === "own_consumption")
  ).toMatchObject({
    quantity: "-2000.000000",
    lotId: null,
    removalId: removal.removalId,
    value: "-20.0000000000",
  });
});

test("removal validation rejects insufficient, mismatched, and incompatible quantities without posting", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const other = await lotTrackedItem();
  const otherDetail = await admin.inventory.detail({ id: other.id });
  const foreignLot = required(otherDetail.lots[0]);

  const attempts = [
    () =>
      cocina.inventory.remove({
        operationId: crypto.randomUUID(),
        itemId: item.id,
        lotId: lot.id,
        quantity: "10.000001",
        reason: "waste",
      }),
    () =>
      cocina.inventory.remove({
        operationId: crypto.randomUUID(),
        itemId: item.id,
        lotId: foreignLot.id,
        quantity: "1",
        reason: "waste",
      }),
    () =>
      cocina.inventory.remove({
        operationId: crypto.randomUUID(),
        itemId: item.id,
        lotId: null,
        quantity: "1",
        reason: "waste",
      }),
    () =>
      cocina.inventory.remove({
        operationId: crypto.randomUUID(),
        itemId: item.id,
        lotId: lot.id,
        quantity: "0.0001",
        reason: "waste",
      }),
  ];
  for (const attempt of attempts) {
    await expect(attempt()).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({
    physicalQuantity: "10.000000",
    removals: [],
  });
  // Only the fixture receipt movement exists; no removal was posted.
  expect(result.movements).toHaveLength(1);
  expect(result.movements[0]).toMatchObject({ reason: "receipt" });
});

test("expired stock is removed explicitly as waste while expiry alone posts nothing", async () => {
  const item = await admin.inventory.create({
    name: `Removal milk ${crypto.randomUUID()}`,
    canonicalUnit: "ml",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: true,
    expiryTracked: true,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "bottle", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "bottle",
    quantity: "4",
    totalCost: "8",
    source: "Dairy",
    lots: [
      {
        label: "Old",
        quantity: "4",
        receivedDate: "2020-01-01",
        expiryDate: "2020-01-02",
      },
    ],
  });
  const expired = await admin.inventory.detail({ id: item.id });
  expect(expired).toMatchObject({
    expiredQuantity: "4.000000",
    movements: [expect.objectContaining({ reason: "receipt" })],
  });
  const lot = required(expired.lots[0]);
  await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "4",
    reason: "waste",
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({
    physicalQuantity: "0.000000",
    expiredQuantity: "0.000000",
    valuation: { status: "complete", stockValue: "0.0000000000" },
  });
});

test("removals from an incomplete-cost pool stay incomplete and depletion resets the pool", async () => {
  const item = await admin.inventory.create({
    name: `Removal unknown cost ${crypto.randomUUID()}`,
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "6",
    totalCost: null,
    source: "Donation",
    lots: [],
  });
  await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: null,
    quantity: "2",
    reason: "own_consumption",
  });
  const partial = await admin.inventory.detail({ id: item.id });
  expect(partial).toMatchObject({
    physicalQuantity: "4.000000",
    valuation: { status: "incomplete", stockValue: null },
  });
  expect(
    partial.movements.find((entry) => entry.reason === "own_consumption")
  ).toMatchObject({ value: null, valuationStatus: "incomplete" });
  await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: null,
    quantity: "4",
    reason: "waste",
  });
  const depleted = await admin.inventory.detail({ id: item.id });
  expect(depleted).toMatchObject({
    physicalQuantity: "0.000000",
    valuation: { status: "complete", stockValue: "0.0000000000" },
  });
});

test("identical removal retries return the original result and conflicting retries are rejected", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const operationId = crypto.randomUUID();
  const input = {
    operationId,
    itemId: item.id,
    lotId: lot.id,
    quantity: "2",
    reason: "waste" as const,
  };
  const first = await cocina.inventory.remove(input);
  const retry = await cocina.inventory.remove(input);
  expect(retry).toEqual(first);
  await expect(
    cocina.inventory.remove({ ...input, quantity: "1" })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "8.000000" });
  expect(
    result.movements.filter((entry) => entry.reason === "waste")
  ).toHaveLength(1);
});

test("mesera cannot record removals while cocina, caja, and admin can", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const input = (reason: "waste" | "own_consumption") => ({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "1",
    reason,
  });
  await expect(mesera.inventory.remove(input("waste"))).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await cocina.inventory.remove(input("waste"));
  await caja.inventory.remove(input("own_consumption"));
  await admin.inventory.remove(input("waste"));
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "7.000000" });
});

test("operational removal history hides costs while admin sees them", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "1",
    reason: "waste",
  });
  const operational = await cocina.inventory.detail({ id: item.id });
  expect(operational.valuation).toBeNull();
  expect(operational.removals[0]).not.toHaveProperty("value");
  expect(operational.removals[0]).not.toHaveProperty("unitCost");
  expect(operational.movements[0]).not.toHaveProperty("value");
  expect(JSON.stringify(operational)).not.toContain("10.0000000000");
});

test("concurrent removals of the last quantity cannot both succeed", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const outcomes = await Promise.allSettled(
    ["cocina", "caja"].map((_, index) =>
      callerFor(index === 0 ? "cocina" : "caja").inventory.remove({
        operationId: crypto.randomUUID(),
        itemId: item.id,
        lotId: lot.id,
        quantity: "10",
        reason: "waste",
      })
    )
  );
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.filter((o) => o.status === "rejected")).toHaveLength(1);
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "0.000000" });
});

test("admin corrects an erroneous removal through a linked compensation preserving the original", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const removal = await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "4",
    reason: "waste",
  });
  const correction = await admin.inventory.correctRemoval({
    operationId: crypto.randomUUID(),
    removalId: removal.removalId,
  });
  expect(correction).toMatchObject({
    itemId: item.id,
    correctsRemovalId: removal.removalId,
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "10.000000" });
  expect(
    result.lots.find((entry) => entry.id === lot.id)?.remainingQuantity
  ).toBe("10.000000");
  expect(result.valuation).toMatchObject({
    status: "complete",
    stockValue: "100.0000000000",
  });
  // The original removal is preserved and linked to its correction.
  expect(
    result.removals.find((entry) => entry.id === removal.removalId)
  ).toMatchObject({
    quantity: "4.000000",
    reason: "waste",
    correctedByRemovalId: correction.removalId,
  });
  expect(
    result.movements.find((entry) => entry.reason === "removal_correction")
  ).toMatchObject({
    quantity: "4.000000",
    value: "40.0000000000",
    removalId: correction.removalId,
  });
  await expect(
    admin.inventory.correctRemoval({
      operationId: crypto.randomUUID(),
      removalId: removal.removalId,
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(
    admin.inventory.correctRemoval({
      operationId: crypto.randomUUID(),
      removalId: correction.removalId,
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    admin.inventory.correctRemoval({
      operationId: crypto.randomUUID(),
      removalId: crypto.randomUUID(),
    })
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("cocina, caja, and mesera cannot correct removals", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const removal = await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "1",
    reason: "waste",
  });
  for (const caller of [cocina, caja, mesera]) {
    await expect(
      caller.inventory.correctRemoval({
        operationId: crypto.randomUUID(),
        removalId: removal.removalId,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  }
});

test("identical correction retries return the original and conflicting retries are rejected", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const removal = await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "2",
    reason: "waste",
  });
  const operationId = crypto.randomUUID();
  const input = { operationId, removalId: removal.removalId };
  const first = await admin.inventory.correctRemoval(input);
  const retry = await admin.inventory.correctRemoval(input);
  expect(retry).toEqual(first);
  await expect(
    admin.inventory.correctRemoval({
      operationId,
      removalId: crypto.randomUUID(),
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "10.000000" });
  expect(
    result.movements.filter((entry) => entry.reason === "removal_correction")
  ).toHaveLength(1);
});

test("correcting an unknown-cost removal keeps the pool incomplete", async () => {
  const item = await admin.inventory.create({
    name: `Removal correction unknown ${crypto.randomUUID()}`,
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    purchaseUnit: "unit",
    quantity: "6",
    totalCost: null,
    source: "Donation",
    lots: [],
  });
  const removal = await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: null,
    quantity: "6",
    reason: "waste",
  });
  await admin.inventory.correctRemoval({
    operationId: crypto.randomUUID(),
    removalId: removal.removalId,
  });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({
    physicalQuantity: "6.000000",
    valuation: { status: "incomplete", stockValue: null },
  });
  expect(
    result.movements.find((entry) => entry.reason === "removal_correction")
  ).toMatchObject({ value: null, valuationStatus: "incomplete" });
});

test("corrections on archived items are rejected", async () => {
  const item = await lotTrackedItem();
  const before = await admin.inventory.detail({ id: item.id });
  const lot = required(before.lots.find((entry) => entry.label === "Lot A"));
  const removal = await cocina.inventory.remove({
    operationId: crypto.randomUUID(),
    itemId: item.id,
    lotId: lot.id,
    quantity: "1",
    reason: "waste",
  });
  await admin.inventory.archive({ id: item.id });
  await expect(
    admin.inventory.correctRemoval({
      operationId: crypto.randomUUID(),
      removalId: removal.removalId,
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const result = await admin.inventory.detail({ id: item.id });
  expect(result).toMatchObject({ physicalQuantity: "9.000000" });
});
