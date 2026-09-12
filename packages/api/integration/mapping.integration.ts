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

const adminId = "70000000-0000-4000-8000-000000000007";
const admin = appRouter.createCaller({
  session: {
    user: {
      id: adminId,
      name: "Admin",
      email: "mapping@example.test",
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
    email: "mapping@example.test",
    role: "admin",
  });
});

test("direct stock activation is immutable and disables legacy stock writes", async () => {
  const category = required(await admin.categories.create({ name: "Mapping" }));
  const product = required(
    await admin.products.create({
      name: "Bread",
      price: 500,
      categoryId: category.id,
    })
  );
  const item = await admin.inventory.create({
    name: "Bread stock",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  const input = {
    productId: product.id,
    itemId: item.id,
    quantityPerUnit: "1",
    operationId: crypto.randomUUID(),
  };
  expect((await admin.inventory.activationPreview(input)).canActivate).toBe(
    true
  );
  const mapping = await admin.inventory.activateDirectStock(input);
  expect(await admin.inventory.activateDirectStock(input)).toEqual(mapping);
  expect((await admin.inventory.activationPreview(input)).canActivate).toBe(
    false
  );
  await expect(
    admin.products.updateStock({ id: product.id, stockCount: 10 })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("simultaneous activation requests preserve one immutable mapping and explicit retry conflicts", async () => {
  const category = required(
    await admin.categories.create({ name: "Concurrent mapping" })
  );
  const product = required(
    await admin.products.create({
      name: "Roll",
      price: 500,
      categoryId: category.id,
    })
  );
  const item = await admin.inventory.create({
    name: "Roll stock",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  const input = {
    productId: product.id,
    itemId: item.id,
    quantityPerUnit: "1",
    operationId: crypto.randomUUID(),
  };
  const results = await Promise.all([
    admin.inventory.activateDirectStock(input),
    admin.inventory.activateDirectStock(input),
  ]);
  expect(results[0]).toEqual(results[1]);
  await expect(
    admin.inventory.activateDirectStock({ ...input, quantityPerUnit: "2" })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const secondProduct = required(
    await admin.products.create({
      name: "Second roll",
      price: 500,
      categoryId: category.id,
    })
  );
  await expect(
    admin.inventory.activateDirectStock({
      ...input,
      productId: secondProduct.id,
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(
    (
      await admin.inventory.activationPreview({
        ...input,
        productId: secondProduct.id,
      })
    ).canActivate
  ).toBe(true);
});

test("activation and legacy order creation racing never leave an unresolved legacy line behind a new mapping", async () => {
  const category = required(
    await admin.categories.create({ name: "Rollout race" })
  );
  const product = required(
    await admin.products.create({
      name: "Cookie",
      price: 500,
      categoryId: category.id,
    })
  );
  const table = required(await admin.tables.create({ number: 709 }));
  const item = await admin.inventory.create({
    name: "Empty cookie stock",
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
  const input = {
    productId: product.id,
    itemId: item.id,
    quantityPerUnit: "1",
    operationId: crypto.randomUUID(),
  };
  const results = await Promise.allSettled([
    admin.inventory.activateDirectStock(input),
    admin.orders.create({
      tableId: table.id,
      items: [{ productId: product.id, quantity: 1 }],
      operationId: crypto.randomUUID(),
    }),
  ]);
  expect(
    results.filter((result) => result.status === "fulfilled")
  ).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(
    1
  );
});
