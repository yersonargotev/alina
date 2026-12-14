import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { clearOrders } = await import("@alina/db/clear-orders");
const {
  cashShift,
  encargo,
  encargoPayment,
  order,
  orderItem,
  stockMovement,
  stockReservation,
  user,
} = await import("@alina/db/schema");
const { count, eq, isNotNull } = await import("drizzle-orm");
const { appRouter } = await import("../src/routers");

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
}

const adminId = "c1000000-0000-4000-8000-000000000021";
const cajaId = "c1000000-0000-4000-8000-000000000022";

function callerFor(role: "admin" | "caja", userId: string) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Clear ${role}`,
        email: `${role}-clear@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `clear-${role}`,
        userId,
        token: `clear-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
  });
}

const admin = callerFor("admin", adminId);
const caja = callerFor("caja", cajaId);

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: adminId,
      name: "Clear admin",
      email: "clear-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Clear caja",
      email: "clear-caja@example.test",
      role: "caja",
    },
  ]);
});

const rows = async (query: Promise<{ value: number }[]>): Promise<number> =>
  required((await query)[0]).value;

test("clearing orders removes delivered stock orders and paid encargos but keeps cash shifts", async () => {
  const category = required(
    await admin.categories.create({ name: "Clear orders" })
  );
  const product = required(
    await admin.products.create({
      name: "Clear bun",
      price: 500,
      categoryId: category.id,
      fulfillmentMode: "ready_to_serve",
    })
  );
  const item = await admin.inventory.create({
    name: "Clear buns",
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
    quantity: "5",
    totalCost: "50",
    source: "Bakery",
    lots: [],
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: product.id,
    itemId: item.id,
    quantityPerUnit: "1",
  });
  const table = required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 5000,
    })
  );
  const created = await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 2 }],
  });
  await admin.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: created.items.map((line) => line.id),
  });
  await admin.orders.create({
    operationId: crypto.randomUUID(),
    tableId: table.id,
    items: [{ productId: product.id, quantity: 1 }],
  });
  const confirmed = await admin.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Cliente",
    customerPhone: "3100000021",
    fulfillmentDate: "2026-10-20",
    fulfillmentChannel: "pickup",
    items: [{ productId: product.id, quantity: 1 }],
  });
  const shift = await caja.cashShifts.open({ openingCash: 0 });
  await caja.encargos.recordPayment({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
    amount: 200,
    paymentMethod: "efectivo",
    collectionChannel: "pickup",
    cashShiftId: shift.id,
    occurredAt: "2026-09-01T15:00:00.000Z",
    reference: "Adelanto",
  });

  await clearOrders();

  expect(await rows(db.select({ value: count() }).from(order))).toBe(0);
  expect(await rows(db.select({ value: count() }).from(orderItem))).toBe(0);
  expect(await rows(db.select({ value: count() }).from(encargo))).toBe(0);
  expect(await rows(db.select({ value: count() }).from(encargoPayment))).toBe(
    0
  );
  expect(await rows(db.select({ value: count() }).from(stockReservation))).toBe(
    0
  );
  expect(
    await rows(
      db
        .select({ value: count() })
        .from(stockMovement)
        .where(isNotNull(stockMovement.orderItemId))
    )
  ).toBe(0);
  expect(
    await rows(
      db
        .select({ value: count() })
        .from(cashShift)
        .where(eq(cashShift.id, shift.id))
    )
  ).toBe(1);
});
