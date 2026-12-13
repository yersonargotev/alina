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

const adminId = "10000000-0000-4000-8000-000000000001";
const admin = appRouter.createCaller({
  session: {
    user: {
      id: adminId,
      name: "Admin",
      email: "admin@example.test",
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
    email: "admin@example.test",
    role: "admin",
  });
});

test("admin price edits retain the previous agreement and an auditable current price", async () => {
  const category = required(await admin.categories.create({ name: "Coffee" }));
  const product = required(
    await admin.products.create({
      name: "Coffee",
      price: 500,
      categoryId: category.id,
    })
  );
  await admin.products.update({
    id: product.id,
    price: 650,
    reason: "Supplier adjustment",
  });
  const catalog = await admin.products.list({ onlyAvailable: false });
  expect(catalog.find((item) => item.id === product.id)?.price).toBe(650);
  const history = await admin.products.priceHistory({ productId: product.id });
  expect(history).toHaveLength(2);
  expect(history[0]).toMatchObject({
    previousAmount: 500,
    newAmount: 650,
    currency: "USD",
    actorId: adminId,
    reason: "Supplier adjustment",
  });
  expect(history[0]?.recordedAt).toBeInstanceOf(Date);
  expect(history[0]?.effectiveAt).toBeInstanceOf(Date);
});

test("option price edits retain history independently of the product price", async () => {
  const category = required(await admin.categories.create({ name: "Options" }));
  const product = required(
    await admin.products.create({
      name: "Latte",
      price: 500,
      categoryId: category.id,
    })
  );
  const group = await admin.products.createModifierGroup({
    productId: product.id,
    name: "Milk",
  });
  const option = await admin.products.createModifier({
    groupId: required(group.id),
    name: "Oat",
    priceDelta: 100,
  });
  await admin.products.updateModifier({
    id: required(option).id,
    priceDelta: 150,
    reason: "New supplier",
  });
  const history = await admin.products.priceHistory({ productId: product.id });
  expect(history).toHaveLength(3);
  expect(history[0]).toMatchObject({
    modifierId: required(option).id,
    previousAmount: 100,
    newAmount: 150,
    reason: "New supplier",
  });
});

test("later catalog edits change new lines but preserve old descriptions and paid amounts", async () => {
  const category = required(
    await admin.categories.create({ name: "Agreements" })
  );
  const product = required(
    await admin.products.create({
      name: "Original coffee",
      description: "Original description",
      price: 500,
      categoryId: category.id,
      fulfillmentMode: "ready_to_serve",
    })
  );
  const group = await admin.products.createModifierGroup({
    productId: product.id,
    name: "Milk",
  });
  const option = await admin.products.createModifier({
    groupId: required(group.id),
    name: "Oat",
    priceDelta: 100,
  });
  const table = required(await admin.tables.create({ number: 1 }));
  const first = required(
    await admin.orders.create({
      tableId: table.id,
      items: [
        {
          productId: product.id,
          quantity: 2,
          modifiers: [{ modifierId: required(option).id }],
        },
      ],
    })
  );
  await admin.products.update({
    id: product.id,
    name: "Renamed coffee",
    description: "Changed",
    price: 700,
    reason: "Menu revision",
  });
  await admin.products.updateModifier({
    id: required(option).id,
    name: "Premium oat",
    priceDelta: 150,
    reason: "Menu revision",
  });
  await admin.orders.addItems({
    orderId: first.id,
    items: [
      {
        productId: product.id,
        quantity: 1,
        modifiers: [{ modifierId: required(option).id }],
      },
    ],
  });
  const agreement = await admin.orders.getById({ id: first.id });
  const earlier = agreement.items.find((item) => item.quantity === 2);
  const later = agreement.items.find((item) => item.quantity === 1);
  expect(earlier).toMatchObject({
    unitPrice: 600,
    currency: "USD",
    product: { name: "Original coffee", description: "Original description" },
    modifiers: [{ name: "Oat", priceDelta: 100 }],
  });
  expect(later).toMatchObject({
    unitPrice: 850,
    product: { name: "Renamed coffee" },
    modifiers: [{ name: "Premium oat", priceDelta: 150 }],
  });
  await admin.orders.markItemsDelivered({
    orderId: first.id,
    itemIds: agreement.items.map((item) => item.id),
  });
  const paid = required(
    await admin.orders.processPayment({
      orderId: first.id,
      paymentMethod: "efectivo",
    })
  );
  expect(paid.totalAmount).toBe(2050);
  await admin.products.update({
    id: product.id,
    name: "Latest name",
    price: 900,
  });
  const historical = await admin.orders.getHistory({ limit: 20 });
  expect(historical.items.find((item) => item.id === first.id)).toMatchObject({
    totalAmount: 2050,
  });
  const reprint = await admin.orders.getById({ id: first.id });
  expect(reprint.items.find((item) => item.quantity === 2)?.product.name).toBe(
    "Original coffee"
  );
});

test("failed history writes roll back the catalog price and concurrent edits form a complete chain", async () => {
  const { sql } = await import("drizzle-orm");
  const category = required(
    await admin.categories.create({ name: "Atomicity" })
  );
  const product = required(
    await admin.products.create({
      name: "Atomic coffee",
      price: 500,
      categoryId: category.id,
    })
  );
  const group = await admin.products.createModifierGroup({
    productId: product.id,
    name: "Atomic options",
  });
  const option = await admin.products.createModifier({
    groupId: required(group.id),
    name: "Extra",
    priceDelta: 50,
  });
  // Fault injection only in the disposable database; assertions remain at public procedures.
  await db.execute(
    sql`CREATE FUNCTION reject_price_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected history failure'; END $$`
  );
  await db.execute(
    sql`CREATE TRIGGER reject_history BEFORE INSERT ON price_history FOR EACH ROW EXECUTE FUNCTION reject_price_history()`
  );
  try {
    await expect(
      admin.products.update({ id: product.id, price: 700 })
    ).rejects.toThrow();
    expect(
      (await admin.products.list({ onlyAvailable: false })).find(
        (item) => item.id === product.id
      )?.price
    ).toBe(500);
    expect(
      await admin.products.priceHistory({ productId: product.id })
    ).toHaveLength(2);
    await expect(
      admin.products.updateModifier({
        id: required(option).id,
        priceDelta: 100,
      })
    ).rejects.toThrow();
    const catalog = await admin.products.list({ onlyAvailable: false });
    expect(
      catalog.find((item) => item.id === product.id)?.modifierGroups[0]
        ?.modifiers[0]?.priceDelta
    ).toBe(50);
    expect(
      await admin.products.priceHistory({ productId: product.id })
    ).toHaveLength(2);
  } finally {
    await db.execute(sql`DROP TRIGGER reject_history ON price_history`);
    await db.execute(sql`DROP FUNCTION reject_price_history()`);
  }
  await Promise.all([
    admin.products.update({
      id: product.id,
      price: 600,
      reason: "First concurrent request",
    }),
    admin.products.update({
      id: product.id,
      price: 800,
      reason: "Second concurrent request",
    }),
  ]);
  const history = await admin.products.priceHistory({ productId: product.id });
  expect(history).toHaveLength(4);
  const first = history.find((entry) => entry.previousAmount === 500);
  expect(first).toBeDefined();
  const second = history.find(
    (entry) => entry.previousAmount === first?.newAmount
  );
  expect(second).toBeDefined();
  expect(
    (await admin.products.list({ onlyAvailable: false })).find(
      (item) => item.id === product.id
    )?.price
  ).toBe(second?.newAmount);
});

test("catalog history and price writes are admin-only while historical orders preserve existing role access", async () => {
  const category = required(
    await admin.categories.create({ name: "Permissions" })
  );
  const product = required(
    await admin.products.create({
      name: "Restricted",
      price: 500,
      categoryId: category.id,
    })
  );
  const group = await admin.products.createModifierGroup({
    productId: product.id,
    name: "Options",
  });
  const option = await admin.products.createModifier({
    groupId: required(group.id),
    name: "Extra",
    priceDelta: 50,
  });
  const table = required(await admin.tables.create({ number: 2 }));
  const order = required(
    await admin.orders.create({
      tableId: table.id,
      items: [{ productId: product.id, quantity: 1 }],
    })
  );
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
      caller.products.update({ id: product.id, price: 900 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.products.updateModifier({
        id: required(option).id,
        priceDelta: 900,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.products.priceHistory({ productId: product.id })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      (await caller.orders.getById({ id: order.id })).items[0]?.unitPrice
    ).toBe(500);
    if (role === "caja") {
      expect(await caller.orders.getHistory({ limit: 20 })).toHaveProperty(
        "items"
      );
    } else {
      await expect(
        caller.orders.getHistory({ limit: 20 })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  }
});

test("legacy lines disclose missing descriptions without changing their recorded amounts", async () => {
  const { orderItem } = await import("@alina/db/schema");
  const { eq } = await import("drizzle-orm");
  const category = required(await admin.categories.create({ name: "Legacy" }));
  const product = required(
    await admin.products.create({
      name: "Current name",
      price: 500,
      categoryId: category.id,
    })
  );
  const table = required(await admin.tables.create({ number: 3 }));
  const order = required(
    await admin.orders.create({
      tableId: table.id,
      items: [{ productId: product.id, quantity: 1 }],
    })
  );
  // Reproduce the nullable fields of a pre-migration line, never backfill a fabricated name.
  await db
    .update(orderItem)
    .set({ productName: null, productDescription: null })
    .where(eq(orderItem.orderId, order.id));
  await admin.products.update({
    id: product.id,
    name: "Renamed again",
    price: 700,
  });
  const historical = await admin.orders.getById({ id: order.id });
  expect(historical.items[0]).toMatchObject({
    productName: null,
    unitPrice: 500,
    product: { name: "Descripción histórica no registrada", description: null },
  });
});

test("new catalog entries record their known initial price without inventing an earlier amount", async () => {
  const category = required(
    await admin.categories.create({ name: "Initial prices" })
  );
  const product = required(
    await admin.products.create({
      name: "New offering",
      price: 450,
      categoryId: category.id,
    })
  );
  const history = await admin.products.priceHistory({ productId: product.id });
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({
    previousAmount: null,
    newAmount: 450,
    actorId: adminId,
  });
});

test("rollout records only known legacy prices and is safe to apply twice", async () => {
  const { readFile } = await import("node:fs/promises");
  const { product, modifierGroup, modifier } = await import("@alina/db/schema");
  const { sql } = await import("drizzle-orm");
  const category = required(await admin.categories.create({ name: "Rollout" }));
  const legacyProduct = required(
    (
      await db
        .insert(product)
        .values({
          name: "Legacy offering",
          categoryId: category.id,
          price: 425,
        })
        .returning()
    )[0]
  );
  const group = required(
    (
      await db
        .insert(modifierGroup)
        .values({ productId: legacyProduct.id, name: "Legacy options" })
        .returning()
    )[0]
  );
  await db
    .insert(modifier)
    .values({ groupId: group.id, name: "Legacy extra", priceDelta: 75 });
  const migration = await readFile(
    new URL(
      "../../db/src/migrations/0006_catalog_price_history.sql",
      import.meta.url
    ),
    "utf-8"
  );
  await db.execute(sql.raw(migration));
  await db.execute(sql.raw(migration));
  const history = await admin.products.priceHistory({
    productId: legacyProduct.id,
  });
  expect(history).toHaveLength(2);
  expect(
    history.map((entry) => entry.newAmount).toSorted((a, b) => a - b)
  ).toEqual([75, 425]);
  expect(
    history.every(
      (entry) => entry.previousAmount === null && entry.actorId === null
    )
  ).toBe(true);
});
