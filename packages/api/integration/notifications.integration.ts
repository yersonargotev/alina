import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { notification, user } = await import("@alina/db/schema");
const { appRouter } = await import("../src/routers");

const meseraId = "58000000-0000-4000-8000-000000000021";
const HOUR_MS = 3_600_000;
const now = new Date();
const mesera = appRouter.createCaller({
  session: {
    user: {
      id: meseraId,
      name: "Notified mesera",
      email: "notified-mesera@example.test",
      emailVerified: true,
      role: "mesera",
      banned: false,
      createdAt: now,
      updatedAt: now,
    },
    session: {
      id: "notified-mesera",
      userId: meseraId,
      token: "notified-mesera",
      expiresAt: new Date(Date.now() + HOUR_MS),
      createdAt: now,
      updatedAt: now,
    },
  },
});

const at = (hoursFromNow: number) =>
  new Date(Date.now() + hoursFromNow * HOUR_MS);

beforeAll(async () => {
  await db.insert(user).values({
    id: meseraId,
    name: "Notified mesera",
    email: "notified-mesera@example.test",
    role: "mesera",
  });
  // Notifications are produced by order events; rows here isolate expiry.
  const base = {
    userId: meseraId,
    role: "mesera" as const,
    event: "order_ready" as const,
    message: "Pedido listo",
  };
  await db.insert(notification).values([
    { ...base, title: "Oldest live", createdAt: at(-3), expiresAt: null },
    { ...base, title: "Expired", createdAt: at(-2), expiresAt: at(-1) },
    { ...base, title: "Middle live", createdAt: at(-1), expiresAt: at(70) },
    { ...base, title: "Newest live", createdAt: at(-0.5), expiresAt: at(71) },
  ]);
});

test("expired notifications are hidden from the list and the unread count", async () => {
  const page = await mesera.notifications.listMine();
  expect(page.items.map((item) => item.title)).toEqual([
    "Newest live",
    "Middle live",
    "Oldest live",
  ]);
  expect(await mesera.notifications.getUnreadCount()).toEqual({ count: 3 });
});

test("the cursor pages through live notifications newest first", async () => {
  const first = await mesera.notifications.listMine({ limit: 2 });
  expect(first.items.map((item) => item.title)).toEqual([
    "Newest live",
    "Middle live",
  ]);
  const second = await mesera.notifications.listMine({
    limit: 2,
    cursor: first.nextCursor,
  });
  expect(second.items.map((item) => item.title)).toEqual(["Oldest live"]);
  expect(second.nextCursor).toBeUndefined();
});

test("marking all read clears the unread count", async () => {
  expect(await mesera.notifications.markAllRead()).toEqual({ count: 4 });
  expect(await mesera.notifications.getUnreadCount()).toEqual({ count: 0 });
});
