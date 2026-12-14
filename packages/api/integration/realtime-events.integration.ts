import { afterEach, beforeAll, expect, test } from "bun:test";

import type {
  OrderStatus,
  RealtimeEvent,
  RealtimeTopic,
} from "@alina/realtime/events";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { order, user } = await import("@alina/db/schema");
const { eq, sql } = await import("drizzle-orm");
const { appRouter } = await import("../src/routers");

type Role = "admin" | "mesera" | "cocina" | "caja";

const ids: Record<Role, string> = {
  admin: "63000000-0000-4000-8000-000000000001",
  mesera: "63000000-0000-4000-8000-000000000002",
  cocina: "63000000-0000-4000-8000-000000000003",
  caja: "63000000-0000-4000-8000-000000000004",
};

let published: RealtimeEvent[][] = [];
let onPublish: (events: RealtimeEvent[]) => Promise<void> = () =>
  Promise.resolve();

const publisher = {
  publish: async (events: RealtimeEvent[]) => {
    await onPublish(events);
    published.push(events);
  },
};

const callerFor = (role: Role) => {
  const now = new Date();
  return appRouter.createCaller({
    publisher,
    session: {
      user: {
        id: ids[role],
        name: `Events ${role}`,
        email: `events-${role}@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: now,
        updatedAt: now,
      },
      session: {
        id: `events-${role}`,
        userId: ids[role],
        token: `events-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: now,
        updatedAt: now,
      },
    },
  });
};
const admin = callerFor("admin");
const mesera = callerFor("mesera");
const cocina = callerFor("cocina");
const caja = callerFor("caja");

const topics = (...names: RealtimeTopic[]): RealtimeEvent[] =>
  names.map((topic) => ({ type: "topic.changed", topic }));

/** The events published by the next call, in one batch */
const publishedBy = async (call: () => Promise<unknown>) => {
  published = [];
  await call();
  expect(published).toHaveLength(1);
  return published[0] ?? [];
};

let tableId = "";
let soupId = "";

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as Role[]).map((role) => ({
      id: ids[role],
      name: `Events ${role}`,
      email: `events-${role}@example.test`,
      role,
    }))
  );
  const category = await admin.categories.create({ name: "Events soups" });
  const soup = await admin.products.create({
    name: "Events soup",
    price: 1500,
    categoryId: category?.id ?? "",
    fulfillmentMode: "kitchen_required",
  });
  const table = await admin.tables.create({ number: 630, label: "Events" });
  soupId = soup.id;
  tableId = table?.id ?? "";
});

afterEach(() => {
  published = [];
  onPublish = () => Promise.resolve();
});

const closeCurrentShift = async () => {
  const current = await caja.cashShifts.getCurrent();
  if (current) {
    await caja.cashShifts.close({ closingCash: current.summary.expectedCash });
  }
};

const createOrder = async () =>
  await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId,
    items: [{ productId: soupId, quantity: 1 }],
  });

test("a created order is announced after its transaction committed", async () => {
  let committed: unknown[] = [];
  onPublish = async (events) => {
    const created = events.find((event) => event.type === "order.created");
    if (created?.type === "order.created") {
      committed = await db
        .select({ id: order.id })
        .from(order)
        .where(eq(order.id, created.orderId));
    }
  };

  let orderId = "";
  const events = await publishedBy(async () => {
    orderId = (await createOrder()).id;
  });

  expect(events).toEqual([
    ...topics("order", "order_item"),
    { type: "order.created", orderId, waitressId: ids.mesera },
  ]);
  expect(committed).toEqual([{ id: orderId }]);
});

test("a rolled back order publishes nothing", async () => {
  await db.run(
    sql.raw(
      "CREATE TRIGGER events_fail_operation BEFORE INSERT ON order_operation BEGIN SELECT RAISE(ABORT, 'injected operation failure'); END"
    )
  );
  try {
    await expect(createOrder()).rejects.toThrow(
      'insert into "order_operation"'
    );
  } finally {
    await db.run(sql.raw("DROP TRIGGER events_fail_operation"));
  }

  expect(published).toEqual([]);
});

const statusChanged = (
  orderId: string,
  from: OrderStatus,
  to: OrderStatus
): RealtimeEvent => ({
  type: "order.status_changed",
  orderId,
  from,
  to,
  waitressId: ids.mesera,
});

test("each order status change is announced as it happens", async () => {
  const created = await createOrder();
  const orderId = created.id;
  const itemId = created.items[0]?.id ?? "";

  expect(
    await publishedBy(() =>
      mesera.orders.addItems({
        operationId: crypto.randomUUID(),
        orderId,
        items: [{ productId: soupId, quantity: 1 }],
      })
    )
  ).toEqual([
    ...topics("order_item", "order"),
    { type: "order.items_added", orderId, waitressId: ids.mesera },
  ]);
  const active = await mesera.orders.getById({ id: orderId });
  const addedId = active.items.find((item) => item.id !== itemId)?.id ?? "";
  await mesera.orders.removeItem({ orderItemId: addedId });

  expect(
    await publishedBy(() =>
      cocina.orders.updateItemStatus({ itemId, status: "preparing" })
    )
  ).toEqual([
    ...topics("order_item", "order"),
    statusChanged(orderId, "pending", "in_progress"),
  ]);
  expect(
    await publishedBy(() =>
      cocina.orders.updateItemStatus({ itemId, status: "ready" })
    )
  ).toEqual([
    ...topics("order_item", "order"),
    statusChanged(orderId, "in_progress", "ready"),
  ]);
  expect(
    await publishedBy(() =>
      mesera.orders.markItemsDelivered({
        operationId: crypto.randomUUID(),
        orderId,
        itemIds: [itemId],
      })
    )
  ).toEqual([
    ...topics("order_item", "order"),
    statusChanged(orderId, "ready", "delivered"),
  ]);
  expect(
    await publishedBy(() =>
      mesera.orders.unmarkItemsDelivered({ orderId, itemIds: [itemId] })
    )
  ).toEqual([
    ...topics("order_item", "order"),
    statusChanged(orderId, "delivered", "ready"),
  ]);
  expect(
    await publishedBy(() =>
      mesera.orders.markDelivered({ operationId: crypto.randomUUID(), orderId })
    )
  ).toEqual([
    ...topics("order_item", "order"),
    statusChanged(orderId, "ready", "delivered"),
  ]);
  expect(
    await publishedBy(() =>
      caja.orders.processPayment({ orderId, paymentMethod: "efectivo" })
    )
  ).toEqual([...topics("order"), statusChanged(orderId, "delivered", "paid")]);
});

test("removing a line and cancelling an order are announced", async () => {
  const created = await mesera.orders.create({
    operationId: crypto.randomUUID(),
    tableId,
    items: [
      { productId: soupId, quantity: 1 },
      { productId: soupId, quantity: 2 },
    ],
  });
  const orderId = created.id;

  expect(
    await publishedBy(() =>
      mesera.orders.removeItem({ orderItemId: created.items[1]?.id ?? "" })
    )
  ).toEqual(topics("order_item", "order"));
  expect(await publishedBy(() => mesera.orders.cancel({ orderId }))).toEqual([
    ...topics("order"),
    statusChanged(orderId, "pending", "cancelled"),
  ]);
});

test("a status change that changes nothing publishes nothing", async () => {
  const created = await createOrder();
  const itemId = created.items[0]?.id ?? "";
  await cocina.orders.updateItemStatus({ itemId, status: "preparing" });

  published = [];
  await cocina.orders.updateItemStatus({ itemId, status: "preparing" });

  expect(published).toEqual([]);
});

test("catalog changes announce the product topic", async () => {
  const category = await admin.categories.create({ name: "Events drinks" });
  let productId = "";
  expect(
    await publishedBy(async () => {
      productId = (
        await admin.products.create({
          name: "Events juice",
          price: 900,
          categoryId: category?.id ?? "",
          fulfillmentMode: "ready_to_serve",
        })
      ).id;
    })
  ).toEqual(topics("product"));
  expect(
    await publishedBy(() =>
      admin.products.update({ id: productId, name: "Events lemonade" })
    )
  ).toEqual(topics("product"));
  expect(
    await publishedBy(() =>
      admin.products.toggleAvailability({ id: productId })
    )
  ).toEqual(topics("product"));
  expect(
    await publishedBy(() =>
      admin.products.updateStock({ id: productId, stockCount: 4 })
    )
  ).toEqual(topics("product"));
});

test("store settings, cash shifts and notification config announce their topics", async () => {
  await closeCurrentShift();
  expect(
    await publishedBy(() =>
      caja.settings.update({ key: "caja_can_manage_orders", value: true })
    )
  ).toEqual(topics("store_settings"));
  expect(
    await publishedBy(() => caja.cashShifts.open({ openingCash: 0 }))
  ).toEqual(topics("cash_shift"));
  expect(
    await publishedBy(() => caja.cashShifts.close({ closingCash: 0 }))
  ).toEqual(topics("cash_shift"));
  expect(
    await publishedBy(() => admin.notificationConfig.resetDefaults())
  ).toEqual(topics("notification_config"));
  expect(
    await publishedBy(() =>
      admin.notificationConfig.upsertMany({
        configs: [
          {
            role: "cocina",
            event: "order_created",
            ephemeral: false,
            persisted: false,
            sound: false,
          },
        ],
      })
    )
  ).toEqual(topics("notification_config"));
});

test("encargo orders announce their creation, handover and cancellation", async () => {
  const category = await admin.categories.create({ name: "Events encargos" });
  const cake = await admin.products.create({
    name: "Events cake",
    price: 3000,
    categoryId: category?.id ?? "",
    fulfillmentMode: "ready_to_serve",
  });
  const confirm = async () =>
    await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Cliente eventos",
      customerPhone: "3100000063",
      fulfillmentDate: "2026-10-20",
      fulfillmentChannel: "pickup",
      items: [{ productId: cake.id, quantity: 1 }],
    });

  let handedOver = await confirm();
  const confirmEvents = await publishedBy(async () => {
    handedOver = await confirm();
  });
  expect(confirmEvents).toEqual([
    ...topics("order", "order_item"),
    {
      type: "order.created",
      orderId: handedOver.orderId,
      waitressId: ids.mesera,
    },
  ]);

  await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: handedOver.id,
  });
  await closeCurrentShift();
  const shift = await caja.cashShifts.open({ openingCash: 0 });
  handedOver = await caja.encargos.recordPayment({
    operationId: crypto.randomUUID(),
    encargoId: handedOver.id,
    amount: 3000,
    paymentMethod: "efectivo",
    collectionChannel: "pickup",
    cashShiftId: shift.id,
  });
  expect(
    await publishedBy(() =>
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: handedOver.id,
        expectedRevisionId: handedOver.agreement.revisionId,
      })
    )
  ).toEqual([
    ...topics("order", "order_item"),
    statusChanged(handedOver.orderId, "pending", "delivered"),
  ]);

  const cancelled = await confirm();
  expect(
    await publishedBy(() =>
      admin.encargos.cancelUnprepared({
        operationId: crypto.randomUUID(),
        encargoId: cancelled.id,
        refundAmount: 0,
        reason: "Cliente canceló",
      })
    )
  ).toEqual([
    ...topics("order", "order_item"),
    statusChanged(cancelled.orderId, "pending", "cancelled"),
  ]);
  await closeCurrentShift();
});
