import { beforeAll, expect, test } from "bun:test";

import type { UserRole } from "@alina/db/schema/enums";

import { testSession } from "./sessions";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
const { appRouter } = await import("../src/routers");

const ids: Record<UserRole, string> = {
  admin: "58000000-0000-4000-8000-000000000031",
  mesera: "58000000-0000-4000-8000-000000000032",
  cocina: "58000000-0000-4000-8000-000000000033",
  caja: "58000000-0000-4000-8000-000000000034",
};
const SOUP_PRICE = 1800;

const callerFor = (role: UserRole) =>
  appRouter.createCaller({
    session: testSession({ id: ids[role], role, name: `Orders ${role}` }),
  });
const admin = callerFor("admin");
const mesera = callerFor("mesera");
const cocina = callerFor("cocina");
const caja = callerFor("caja");

let tableId = "";
let soupId = "";

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as UserRole[]).map((role) => ({
      id: ids[role],
      name: `Orders ${role}`,
      email: `orders-${role}@example.test`,
      role,
    }))
  );
  const category = await admin.categories.create({ name: "Orders soups" });
  const soup = await admin.products.create({
    name: "Orders soup",
    price: SOUP_PRICE,
    categoryId: category?.id ?? "",
    fulfillmentMode: "kitchen_required",
  });
  const table = await admin.tables.create({ number: 582, label: "Orders" });
  soupId = soup.id;
  tableId = table?.id ?? "";
});

test("an order moves from the mesera through the kitchen to payment", async () => {
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId,
    items: [{ productId: soupId, quantity: 2 }],
  });
  expect(created.status).toBe("pending");
  const [line] = created.items;
  const itemId = line?.id ?? "";

  await cocina.orders.updateItemStatus({ itemId, status: "preparing" });
  expect((await cocina.orders.getById({ id: created.id })).status).toBe(
    "in_progress"
  );
  await cocina.orders.updateItemStatus({ itemId, status: "ready" });
  expect((await mesera.orders.getById({ id: created.id })).status).toBe(
    "ready"
  );
  await mesera.orders.markItemsDelivered({
    operationId: crypto.randomUUID(),
    orderId: created.id,
    itemIds: [itemId],
  });
  expect((await caja.orders.getById({ id: created.id })).status).toBe(
    "delivered"
  );

  const paid = await caja.orders.processPayment({
    orderId: created.id,
    paymentMethod: "tarjeta",
  });
  expect(paid).toMatchObject({
    status: "paid",
    paymentMethod: "tarjeta",
    totalAmount: 2 * SOUP_PRICE,
  });
  expect(paid?.paidAt).toBeInstanceOf(Date);
  const active = await admin.orders.getActive();
  expect(active.some((entry) => entry.id === created.id)).toBe(false);
  const history = await caja.orders.getHistory({ limit: 100 });
  expect(history.items.some((entry) => entry.id === created.id)).toBe(true);
});

test("retried and simultaneous creates with one operation id record one order", async () => {
  const input = {
    operationId: crypto.randomUUID(),
    tableId,
    items: [{ productId: soupId, quantity: 1 }],
  };
  const results = await Promise.all([
    mesera.orders.create(input),
    mesera.orders.create(input),
  ]);
  const retried = await mesera.orders.create(input);
  expect(new Set([...results, retried].map((entry) => entry.id)).size).toBe(1);
  const tableOrders = await mesera.orders.getByTable({ tableId });
  expect(tableOrders.filter((entry) => entry.id === retried.id)).toHaveLength(
    1
  );
  await mesera.orders.cancel({ orderId: retried.id });
  expect((await admin.orders.getById({ id: retried.id })).status).toBe(
    "cancelled"
  );
});
