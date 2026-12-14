import { afterEach, beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
const { appRouter } = await import("../src/routers");

const adminId = "58000000-0000-4000-8000-000000000001";
const cajaId = "58000000-0000-4000-8000-000000000002";
const OPENING_CASH = 10_000;
const COFFEE_PRICE = 2500;

const callerFor = (id: string, role: "admin" | "caja") => {
  const now = new Date();
  return appRouter.createCaller({
    session: {
      user: {
        id,
        name: `Cash ${role}`,
        email: `cash-${role}@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: now,
        updatedAt: now,
      },
      session: {
        id: `cash-${role}`,
        userId: id,
        token: `cash-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: now,
        updatedAt: now,
      },
    },
  });
};
const admin = callerFor(adminId, "admin");
const caja = callerFor(cajaId, "caja");

const closeOpenShift = async () => {
  if (await caja.cashShifts.getCurrent()) {
    await caja.cashShifts.close({ closingCash: 0 });
  }
};

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: adminId,
      name: "Cash admin",
      email: "cash-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Cash caja",
      email: "cash-caja@example.test",
      role: "caja",
    },
  ]);
  await closeOpenShift();
});

afterEach(closeOpenShift);

test("only one shift can be open, even when two cashiers open at once", async () => {
  const results = await Promise.allSettled([
    caja.cashShifts.open({ openingCash: OPENING_CASH }),
    caja.cashShifts.open({ openingCash: OPENING_CASH }),
  ]);
  expect(
    results.filter((result) => result.status === "fulfilled")
  ).toHaveLength(1);
  await expect(caja.cashShifts.open({ openingCash: 0 })).rejects.toThrow(
    "Ya hay un turno de caja abierto"
  );
  const current = await caja.cashShifts.getCurrent();
  expect(current?.shift).toMatchObject({
    status: "open",
    openingCash: OPENING_CASH,
  });
  expect(current?.shift.openedAt).toBeInstanceOf(Date);
  await closeOpenShift();
});

test("closing counts cash sales paid during the shift and records the difference", async () => {
  const category = await admin.categories.create({ name: "Cash shift drinks" });
  const product = await admin.products.create({
    name: "Cash shift coffee",
    price: COFFEE_PRICE,
    categoryId: category?.id ?? "",
    fulfillmentMode: "ready_to_serve",
  });
  const table = await admin.tables.create({ number: 581, label: "Cash shift" });
  await caja.cashShifts.open({ openingCash: OPENING_CASH });
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table?.id ?? "",
    items: [{ productId: product.id, quantity: 2 }],
  });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: created.items.map((line) => line.id),
  });
  await caja.orders.processPayment({
    orderId: created.id,
    paymentMethod: "efectivo",
  });

  const expectedCash = OPENING_CASH + 2 * COFFEE_PRICE;
  const current = await caja.cashShifts.getCurrent();
  expect(current?.summary).toMatchObject({
    cashSales: 2 * COFFEE_PRICE,
    expectedCash,
    orderCount: 1,
  });

  const closed = await caja.cashShifts.close({
    closingCash: expectedCash - 100,
  });
  expect(closed).toMatchObject({
    difference: -100,
    kind: "shortage",
    shift: {
      status: "closed",
      expectedCash,
      closingCash: expectedCash - 100,
      cashSales: 2 * COFFEE_PRICE,
      orderCount: 1,
    },
  });
  expect(closed.shift.closedAt).toBeInstanceOf(Date);
  const [latest] = await caja.cashShifts.getHistory({ limit: 1 });
  expect(latest?.shift.id).toBe(closed.shift.id);
});

test("two simultaneous closes close the shift once", async () => {
  await caja.cashShifts.open({ openingCash: OPENING_CASH });
  const results = await Promise.allSettled([
    caja.cashShifts.close({ closingCash: OPENING_CASH }),
    caja.cashShifts.close({ closingCash: OPENING_CASH + 500 }),
  ]);
  expect(
    results.filter((result) => result.status === "fulfilled")
  ).toHaveLength(1);
  expect(await caja.cashShifts.getCurrent()).toBeNull();
});
