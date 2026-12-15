import { beforeAll, expect, test } from "bun:test";

import { testSession } from "./sessions";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
const { NOTIFICATION_CONFIG_DEFAULTS } =
  await import("@alina/db/notification-config-defaults");
const { appRouter } = await import("../src/routers");

const adminId = "58000000-0000-4000-8000-000000000041";
const admin = appRouter.createCaller({
  session: testSession({ id: adminId, role: "admin", name: "Catalog admin" }),
});

beforeAll(async () => {
  await db.insert(user).values({
    id: adminId,
    name: "Catalog admin",
    email: "catalog-admin@example.test",
    role: "admin",
  });
});

test("two simultaneous availability toggles both apply", async () => {
  const category = await admin.categories.create({ name: "Catalog toggles" });
  const product = await admin.products.create({
    name: "Toggled tea",
    price: 900,
    categoryId: category?.id ?? "",
  });
  await Promise.all([
    admin.products.toggleAvailability({ id: product.id }),
    admin.products.toggleAvailability({ id: product.id }),
  ]);
  const catalog = await admin.products.list({ onlyAvailable: false });
  expect(catalog.find((entry) => entry.id === product.id)?.isAvailable).toBe(
    true
  );
});

test("the product list filters by a partial name, ignoring case", async () => {
  const category = await admin.categories.create({ name: "Catalog search" });
  const categoryId = category?.id ?? "";
  const chocolate = await admin.products.create({
    name: "Torta de chocolate",
    price: 4500,
    categoryId,
  });
  const vanilla = await admin.products.create({
    name: "Torta de vainilla",
    price: 4200,
    categoryId,
  });
  await admin.products.create({ name: "Croissant", price: 300, categoryId });

  const matches = await admin.products.list({ categoryId, name: "CHOCO" });
  const cakes = await admin.products.list({ categoryId, name: "torta" });
  const everything = await admin.products.list({ categoryId });

  expect(matches.map((entry) => entry.id)).toEqual([chocolate.id]);
  expect(cakes.map((entry) => entry.id).toSorted()).toEqual(
    [chocolate.id, vanilla.id].toSorted()
  );
  expect(everything).toHaveLength(3);
});

test("resetting notification config restores every default", async () => {
  await admin.notificationConfig.resetDefaults();
  const defaults = await admin.notificationConfig.listAll();
  const target = defaults.find(
    (row) => row.role === "mesera" && row.event === "order_ready"
  );
  expect(target).toBeDefined();
  await admin.notificationConfig.upsertMany({
    configs: [
      {
        role: "mesera",
        event: "order_ready",
        ephemeral: !target?.ephemeral,
        persisted: !target?.persisted,
        sound: !target?.sound,
      },
    ],
  });
  await admin.notificationConfig.resetDefaults();
  const restored = await admin.notificationConfig.listAll();
  const strip = (rows: typeof defaults) =>
    rows.map(({ role, event, ephemeral, persisted, sound }) => ({
      role,
      event,
      ephemeral,
      persisted,
      sound,
    }));
  expect(strip(restored)).toEqual(strip(defaults));
  expect(restored).toHaveLength(NOTIFICATION_CONFIG_DEFAULTS.length);
});
