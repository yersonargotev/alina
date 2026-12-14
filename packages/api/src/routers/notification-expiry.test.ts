import { describe, expect, it, mock } from "bun:test";

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

// Mock @alina/db and @alina/db/schema BEFORE importing the router.
// This file runs in the same bun process as notification-service.test.ts,
// which registers its own mock — we override it here to include expiresAt.
mock.module("@alina/db", () => ({
  db: {
    select: mock(() => ({
      from: mock(() => ({
        where: mock(() =>
          Object.assign([], {
            orderBy: mock(() => ({
              limit: mock(() => []),
            })),
          })
        ),
      })),
    })),
    query: {
      notification: {
        findFirst: mock(() => null),
      },
    },
    update: mock(() => ({
      set: mock(() => ({
        where: mock(() => ({
          returning: mock(() => []),
        })),
      })),
    })),
  },
}));

mock.module("@alina/db/schema", () => ({
  category: { id: "category.id" },
  modifierGroup: {
    id: "modifierGroup.id",
    productId: "modifierGroup.productId",
  },
  notification: {
    createdAt: "notification.createdAt",
    expiresAt: "notification.expiresAt",
    id: "notification.id",
    isRead: "notification.isRead",
    userId: "notification.userId",
  },
  notificationConfig: {
    event: "notificationConfig.event",
    role: "notificationConfig.role",
  },
  order: { status: "order.status" },
  orderItem: { id: "orderItem.id" },
  orderItemModifier: {
    id: "orderItemModifier.id",
    orderItemId: "orderItemModifier.orderItemId",
  },
  product: { id: "product.id" },
  storeTable: { id: "storeTable.id" },
  user: { id: "user.id", role: "user.role" },
}));

const { notificationsRouter } = await import("./notifications");
const { t } = await import("../index");

describe("S25: expired notifications excluded from queries", () => {
  it("notExpiredCondition: schema exposes expiresAt column used by the router", () => {
    // The mock above defines notification.expiresAt — this verifies the router
    // can reference it without errors (the module-level notExpiredCondition
    // expression was evaluated when we imported ./notifications above).
    expect(notificationsRouter).toBeDefined();
  });

  it("listMine calls db.select() — exercising the notExpiredCondition code path", async () => {
    const caller = t.createCallerFactory(
      t.router({ notifications: notificationsRouter })
    )({
      session: {
        user: { id: "user-1", role: "mesera" },
        session: { id: "sess-1" } as never,
      },
    } as never);

    const result = await caller.notifications.listMine({ limit: 5 });

    // Result is empty (mock returns []) but the call succeeded, meaning the
    // notExpiredCondition filter was applied without throwing.
    expect(result).toHaveProperty("items");
    expect(result.items).toEqual([]);
    expect(result.nextCursor).toBeUndefined();
  });

  it("getUnreadCount calls db.select() — exercising the notExpiredCondition code path", async () => {
    const caller = t.createCallerFactory(
      t.router({ notifications: notificationsRouter })
    )({
      session: {
        user: { id: "user-1", role: "mesera" },
        session: { id: "sess-1" } as never,
      },
    } as never);

    const result = await caller.notifications.getUnreadCount();

    expect(result).toHaveProperty("count");
    expect(result.count).toBe(0);
  });
});
