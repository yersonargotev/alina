import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}
const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
const { appRouter } = await import("../src/routers");
const { businessDate } = await import("../src/lib/inventory/balance");
const userId = "50000000-0000-4000-8000-000000000005";
const now = new Date();
const admin = appRouter.createCaller({
  session: {
    user: {
      id: userId,
      name: "Report admin",
      email: "report-stock@example.test",
      emailVerified: true,
      role: "admin",
      banned: false,
      createdAt: now,
      updatedAt: now,
    },
    session: {
      id: "report-stock",
      userId,
      token: "report-stock",
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: now,
      updatedAt: now,
    },
  },
});
beforeAll(async () => {
  await db.insert(user).values({
    id: userId,
    name: "Report admin",
    email: "report-stock@example.test",
    role: "admin",
  });
});

test("sales reports exclude a removed line retained for reservation history", async () => {
  const category = await admin.categories.create({
    name: `Report ${crypto.randomUUID()}`,
  });
  if (!category) {
    throw new Error("Missing category fixture");
  }
  const retained = await admin.products.create({
    name: "Sold unit",
    categoryId: category.id,
    price: 500,
    fulfillmentMode: "ready_to_serve",
  });
  const removed = await admin.products.create({
    name: "Removed units",
    categoryId: category.id,
    price: 900,
    fulfillmentMode: "ready_to_serve",
  });
  const item = await admin.inventory.create({
    name: "Report stock",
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
    quantity: "50",
    totalCost: "100",
    source: "Report fixture",
    lots: [],
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: removed.id,
    itemId: item.id,
    quantityPerUnit: "1",
  });
  const table = await admin.tables.create({
    number: 505,
    label: "Report fixture",
  });
  if (!table) {
    throw new Error("Missing table fixture");
  }
  const order = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [
      { productId: removed.id, quantity: 50 },
      { productId: retained.id, quantity: 1 },
    ],
  });
  const removedLine = order.items.find((line) => line.productId === removed.id);
  const retainedLine = order.items.find(
    (line) => line.productId === retained.id
  );
  if (!(removedLine && retainedLine)) {
    throw new Error("Missing order lines");
  }
  await admin.orders.removeItem({ orderItemId: removedLine.id });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: order.id,
    itemIds: [retainedLine.id],
  });
  await admin.orders.processPayment({
    orderId: order.id,
    paymentMethod: "efectivo",
  });
  const date = businessDate();
  const filters = { dateFrom: date, dateTo: date, categoryId: category.id };
  expect(await admin.orders.getTopProducts(filters)).toEqual([
    expect.objectContaining({
      productId: retained.id,
      totalQuantity: 1,
      totalRevenue: 500,
    }),
  ]);
  expect(
    (await admin.orders.getRevenueByHour(filters)).reduce(
      (sum, hour) => sum + hour.totalRevenue,
      0
    )
  ).toBe(500);
  const comparison = await admin.orders.getComparativeSummary({
    periodA: { dateFrom: date, dateTo: date },
    periodB: { dateFrom: "2000-01-01", dateTo: "2000-01-01" },
  });
  expect(comparison.periodA.topProduct).not.toBe("Removed units");
  expect(
    (await admin.inventory.orderCommitments({ orderId: order.id })).filter(
      (entry) => entry.orderItemId === removedLine.id
    )
  ).toEqual([
    expect.objectContaining({ status: "released", quantity: "50.000000" }),
  ]);
});
