import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
const { appRouter } = await import("../src/routers");

const cajaId = "58000000-0000-4000-8000-000000000011";
const now = new Date();
const caja = appRouter.createCaller({
  session: {
    user: {
      id: cajaId,
      name: "Settings caja",
      email: "settings-caja@example.test",
      emailVerified: true,
      role: "caja",
      banned: false,
      createdAt: now,
      updatedAt: now,
    },
    session: {
      id: "settings-caja",
      userId: cajaId,
      token: "settings-caja",
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: now,
      updatedAt: now,
    },
  },
});

beforeAll(async () => {
  await db.insert(user).values({
    id: cajaId,
    name: "Settings caja",
    email: "settings-caja@example.test",
    role: "caja",
  });
});

test("a missing setting reads as null", async () => {
  expect(await caja.settings.get({ key: "settings-suite-missing" })).toBeNull();
});

test("updating a setting twice keeps one row with the latest JSON value", async () => {
  const key = "settings-suite-receipt";
  const first = await caja.settings.update({
    key,
    value: { footer: "Gracias", copies: 1 },
  });
  const second = await caja.settings.update({
    key,
    value: { footer: "Vuelva pronto", copies: 2, tags: ["a", "b"] },
  });
  expect(second).toMatchObject({ id: first?.id, key, updatedById: cajaId });
  expect(second?.updatedAt).toBeInstanceOf(Date);
  expect(second?.updatedAt.getTime()).toBeGreaterThanOrEqual(
    first?.updatedAt.getTime() ?? 0
  );
  expect(await caja.settings.get({ key })).toEqual({
    key,
    value: { footer: "Vuelva pronto", copies: 2, tags: ["a", "b"] },
  });
});
