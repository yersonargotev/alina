import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}
const { db } = await import("@alina/db");
const { order, user } = await import("@alina/db/schema");
const { eq } = await import("drizzle-orm");
const { appRouter } = await import("../src/routers");

const userId = "50000000-0000-4000-8000-000000000050";
const now = new Date();
const admin = appRouter.createCaller({
  session: {
    user: {
      id: userId,
      name: "Store time admin",
      email: "store-time@example.test",
      emailVerified: true,
      role: "admin",
      banned: false,
      createdAt: now,
      updatedAt: now,
    },
    session: {
      id: "store-time",
      userId,
      token: "store-time",
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: now,
      updatedAt: now,
    },
  },
});

// Bogota is UTC-05:00 all year. These dates are reserved for this suite.
const LATE_EVENING_DAY = "2031-05-13";
const AFTER_MIDNIGHT_DAY = "2031-05-14";
const LATE_EVENING = new Date("2031-05-13T23:30:00-05:00");
const AFTER_MIDNIGHT = new Date("2031-05-14T00:10:00-05:00");
const LATE_PRICE = 700;
const MIDNIGHT_PRICE = 1100;

let categoryId = "";
let lateOrderId = "";
let afterMidnightOrderId = "";

const paidOrderAt = async (
  tableId: string,
  productId: string,
  createdAt: Date
) => {
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId,
    items: [{ productId, quantity: 1 }],
  });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: created.items.map((line) => line.id),
  });
  await admin.orders.processPayment({
    orderId: created.id,
    paymentMethod: "efectivo",
  });
  await db.update(order).set({ createdAt }).where(eq(order.id, created.id));
  return created.id;
};

beforeAll(async () => {
  await db.insert(user).values({
    id: userId,
    name: "Store time admin",
    email: "store-time@example.test",
    role: "admin",
  });
  const category = await admin.categories.create({
    name: `Store time ${crypto.randomUUID()}`,
  });
  if (!category) {
    throw new Error("Missing category fixture");
  }
  categoryId = category.id;
  const late = await admin.products.create({
    name: "Late evening coffee",
    categoryId,
    price: LATE_PRICE,
    fulfillmentMode: "ready_to_serve",
  });
  const early = await admin.products.create({
    name: "After midnight coffee",
    categoryId,
    price: MIDNIGHT_PRICE,
    fulfillmentMode: "ready_to_serve",
  });
  const table = await admin.tables.create({
    number: 550,
    label: "Store time fixture",
  });
  if (!table) {
    throw new Error("Missing table fixture");
  }
  lateOrderId = await paidOrderAt(table.id, late.id, LATE_EVENING);
  afterMidnightOrderId = await paidOrderAt(table.id, early.id, AFTER_MIDNIGHT);
});

const revenueHours = async (date: string, withCategory: boolean) => {
  const hours = await admin.orders.getRevenueByHour({
    dateFrom: date,
    dateTo: date,
    ...(withCategory ? { categoryId } : {}),
  });
  return hours.filter((hour) => hour.orderCount > 0);
};

test("an order at 23:30 Bogota time counts in that day and in hour 23", async () => {
  for (const withCategory of [true, false]) {
    expect(await revenueHours(LATE_EVENING_DAY, withCategory)).toEqual([
      { hour: 23, orderCount: 1, totalRevenue: LATE_PRICE },
    ]);
  }
  expect(
    await admin.orders.getTopProducts({
      dateFrom: LATE_EVENING_DAY,
      dateTo: LATE_EVENING_DAY,
      categoryId,
    })
  ).toEqual([
    expect.objectContaining({
      productName: "Late evening coffee",
      totalRevenue: LATE_PRICE,
    }),
  ]);
});

test("an order at 00:10 Bogota time counts in the next day and in hour 0", async () => {
  for (const withCategory of [true, false]) {
    expect(await revenueHours(AFTER_MIDNIGHT_DAY, withCategory)).toEqual([
      { hour: 0, orderCount: 1, totalRevenue: MIDNIGHT_PRICE },
    ]);
  }
  expect(
    await admin.orders.getTopProducts({
      dateFrom: AFTER_MIDNIGHT_DAY,
      dateTo: AFTER_MIDNIGHT_DAY,
      categoryId,
    })
  ).toEqual([
    expect.objectContaining({
      productName: "After midnight coffee",
      totalRevenue: MIDNIGHT_PRICE,
    }),
  ]);
});

test("period comparison and daily summary use Bogota days", async () => {
  const comparison = await admin.orders.getComparativeSummary({
    periodA: { dateFrom: LATE_EVENING_DAY, dateTo: LATE_EVENING_DAY },
    periodB: { dateFrom: AFTER_MIDNIGHT_DAY, dateTo: AFTER_MIDNIGHT_DAY },
  });
  expect(comparison.periodA).toMatchObject({
    orderCount: 1,
    totalRevenue: LATE_PRICE,
    topProduct: "Late evening coffee",
  });
  expect(comparison.periodB).toMatchObject({
    orderCount: 1,
    totalRevenue: MIDNIGHT_PRICE,
    topProduct: "After midnight coffee",
  });
  expect(
    await admin.orders.getDailySummary({ date: LATE_EVENING_DAY })
  ).toMatchObject({ orderCount: 1, totalSales: LATE_PRICE });
  expect(
    await admin.orders.getDailySummary({ date: AFTER_MIDNIGHT_DAY })
  ).toMatchObject({ orderCount: 1, totalSales: MIDNIGHT_PRICE });
});

const historyIds = async (date: string) =>
  (await admin.orders.getHistory({ date, limit: 20 })).items.map(
    (item) => item.id
  );

test("order history filters by Bogota day", async () => {
  expect(await historyIds(LATE_EVENING_DAY)).toEqual([lateOrderId]);
  expect(await historyIds(AFTER_MIDNIGHT_DAY)).toEqual([afterMidnightOrderId]);
});
