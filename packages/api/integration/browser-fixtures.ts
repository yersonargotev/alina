import { auth } from "@alina/auth";

import { appRouter } from "../src/routers";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error(
    "Run browser fixtures only through integration/run.ts --serve"
  );
}

for (const role of ["admin", "mesera", "cocina", "caja"] as const) {
  const created = await auth.api.createUser({
    body: {
      email: `${role}@alina.com`,
      name: role,
      role,
      password: "Alina.312",
    },
  });
  if (role !== "admin") {
    continue;
  }
  const caller = appRouter.createCaller({
    session: {
      user: { ...created.user, role, banned: false },
      session: {
        id: "fixture",
        userId: created.user.id,
        token: "fixture",
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
  });
  const category = await caller.categories.create({
    name: "Verification coffee",
  });
  if (!category) {
    throw new Error("Category creation failed");
  }
  const product = await caller.products.create({
    name: "Café histórico",
    description: "Receta original",
    price: 500,
    categoryId: category.id,
    fulfillmentMode: "ready_to_serve",
  });
  const table = await caller.tables.create({
    number: 1,
    label: "Verificación",
  });
  // The default notification settings a store starts with
  await caller.notificationConfig.resetDefaults();
  if (process.env.ALINA_BROWSER_MODE === "e2e") {
    continue;
  }
  const group = await caller.products.createModifierGroup({
    productId: product.id,
    name: "Leche",
  });
  if (!group.id) {
    throw new Error("Group creation failed");
  }
  const option = await caller.products.createModifier({
    groupId: group.id,
    name: "Avena",
    priceDelta: 100,
  });
  if (!(option && table)) {
    throw new Error("Fixture creation failed");
  }
  const order = await caller.orders.create({
    tableId: table.id,
    items: [
      {
        productId: product.id,
        quantity: 2,
        modifiers: [{ modifierId: option.id }],
      },
    ],
  });
  await caller.orders.markItemsDelivered({
    orderId: order.id,
    itemIds: order.items.map((item) => item.id),
  });
  await caller.orders.processPayment({
    orderId: order.id,
    paymentMethod: "efectivo",
  });
}
process.exit(0);
