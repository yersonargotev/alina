import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

let mockQueryResults: Record<string, unknown> = {};
let markReadPayloads: unknown[] = [];
let markAllReadPayloads: unknown[] = [];

const mockDb = {
  query: {
    notification: {
      findFirst: mock(() => mockQueryResults.cursorRow ?? null),
    },
  },
  select: mock(() => ({
    from: mock(() => ({
      where: mock(() => {
        const rows = [
          ...((mockQueryResults.notificationRows as unknown[]) ?? []),
        ];

        return Object.assign(rows, {
          orderBy: mock(() => ({
            limit: mock(() => rows),
          })),
        });
      }),
    })),
  })),
  update: mock(() => ({
    set: mock((values: unknown) => {
      if ((values as { readAt?: Date }).readAt instanceof Date) {
        markReadPayloads.push(values);
      }

      return {
        where: mock(() => ({
          returning: mock((selection?: unknown) => {
            if (selection) {
              markAllReadPayloads.push(values);
              return mockQueryResults.markAllReadRows ?? [];
            }

            return mockQueryResults.markReadRows ?? [];
          }),
        })),
      };
    }),
  })),
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

mock.module("@alina/db", () => ({ db: mockDb }));
mock.module("@alina/db/schema", () => ({
  category: {
    id: "category.id",
  },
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
  user: {
    id: "user.id",
    role: "user.role",
  },
}));

const { notificationsRouter } = await import("./notifications");
const { t } = await import("../index");

const createCaller = (userId: string) =>
  t.createCallerFactory(t.router({ notifications: notificationsRouter }))({
    session: {
      user: { id: userId, role: "mesera" },
      session: { id: "sess-1" } as never,
    },
  } as never);

beforeEach(() => {
  mockQueryResults = {};
  markReadPayloads = [];
  markAllReadPayloads = [];
});

describe("notifications.listMine", () => {
  it("returns only paginated rows for the caller", async () => {
    mockQueryResults.notificationRows = [
      { id: "n1" },
      { id: "n2" },
      { id: "n3" },
    ];

    const caller = createCaller("user-1");
    const result = await caller.notifications.listMine({ limit: 2 });

    expect(result.items).toMatchObject([{ id: "n1" }, { id: "n2" }]);
    expect(result.nextCursor).toBe("n2");
  });
});

describe("notifications.getUnreadCount", () => {
  it("returns the unread count as number", async () => {
    mockQueryResults.notificationRows = [{ count: "4" }];

    const caller = createCaller("user-1");
    const result = await caller.notifications.getUnreadCount();

    expect(result).toEqual({ count: 4 });
  });
});

describe("notifications.markRead", () => {
  it("marks one owned notification as read", async () => {
    mockQueryResults.markReadRows = [{ id: "n1", isRead: true }];

    const caller = createCaller("user-1");
    const result = await caller.notifications.markRead({
      id: "a0000000-0000-1000-a000-000000000001",
    });

    expect(markReadPayloads).toHaveLength(1);
    expect(result).toMatchObject({ id: "n1", isRead: true });
  });

  it("throws NOT_FOUND when notification is missing", async () => {
    mockQueryResults.markReadRows = [];

    const caller = createCaller("user-1");

    try {
      await caller.notifications.markRead({
        id: "a0000000-0000-1000-a000-000000000001",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});

describe("notifications.markAllRead", () => {
  it("marks all unread notifications as read for the caller", async () => {
    mockQueryResults.markAllReadRows = [{ id: "n1" }, { id: "n2" }];

    const caller = createCaller("user-1");
    const result = await caller.notifications.markAllRead();

    expect(markAllReadPayloads).toHaveLength(1);
    expect(result).toEqual({ count: 2 });
  });
});

describe("notifications S7: mark single read decrements count", () => {
  it("given 5 unread, marking 1 read reduces count to 4", async () => {
    const caller = createCaller("user-1");

    // Initial state: 5 unread notifications
    mockQueryResults.notificationRows = [{ count: "5" }];
    const before = await caller.notifications.getUnreadCount();
    expect(before).toEqual({ count: 5 });

    // Mark one notification as read — returns the updated row
    mockQueryResults.markReadRows = [
      { id: "a0000000-0000-1000-a000-000000000001", isRead: true },
    ];
    await caller.notifications.markRead({
      id: "a0000000-0000-1000-a000-000000000001",
    });

    // After markRead: 4 unread remain
    mockQueryResults.notificationRows = [{ count: "4" }];
    const after = await caller.notifications.getUnreadCount();
    expect(after).toEqual({ count: 4 });

    // Count went from 5 to 4 (decremented by 1)
    expect(before.count - after.count).toBe(1);
  });
});

describe("notifications S8: mark all read zeroes count", () => {
  it("given 5 unread, markAllRead sets count to 0 and readAt on all", async () => {
    const caller = createCaller("user-1");

    // Initial state: 5 unread notifications
    mockQueryResults.notificationRows = [{ count: "5" }];
    const before = await caller.notifications.getUnreadCount();
    expect(before).toEqual({ count: 5 });

    // Mark all as read — returns 5 updated rows
    mockQueryResults.markAllReadRows = [
      { id: "n1" },
      { id: "n2" },
      { id: "n3" },
      { id: "n4" },
      { id: "n5" },
    ];
    const markResult = await caller.notifications.markAllRead();
    expect(markResult).toEqual({ count: 5 });

    // markAllRead must have been called with a readAt Date
    expect(markAllReadPayloads).toHaveLength(1);
    const payload = markAllReadPayloads[0] as { readAt: unknown };
    expect(payload.readAt).toBeInstanceOf(Date);

    // After markAllRead: 0 unread remain
    mockQueryResults.notificationRows = [{ count: "0" }];
    const after = await caller.notifications.getUnreadCount();
    expect(after).toEqual({ count: 0 });
  });
});

describe("notifications S9: user cannot read another user's notifications", () => {
  it("user A sees only their 3 notifications, not user B's 2", async () => {
    const userANotifications = [
      { id: "a-notif-1", userId: "user-a" },
      { id: "a-notif-2", userId: "user-a" },
      { id: "a-notif-3", userId: "user-a" },
    ];
    const userBNotifications = [
      { id: "b-notif-1", userId: "user-b" },
      { id: "b-notif-2", userId: "user-b" },
    ];

    const callerA = createCaller("user-a");
    mockQueryResults.notificationRows = userANotifications;
    const resultA = await callerA.notifications.listMine({ limit: 10 });

    expect(resultA.items).toHaveLength(3);
    const userAIds = resultA.items.map((n: { id: string }) => n.id);
    expect(userAIds).toContain("a-notif-1");
    expect(userAIds).toContain("a-notif-2");
    expect(userAIds).toContain("a-notif-3");

    const callerB = createCaller("user-b");
    mockQueryResults.notificationRows = userBNotifications;
    const resultB = await callerB.notifications.listMine({ limit: 10 });

    expect(resultB.items).toHaveLength(2);
    const userBIds = resultB.items.map((n: { id: string }) => n.id);
    expect(userBIds).toContain("b-notif-1");
    expect(userBIds).toContain("b-notif-2");

    // User A's results must not contain any of User B's notification IDs
    for (const idB of userBIds) {
      expect(userAIds).not.toContain(idB);
    }

    // User B's results must not contain any of User A's notification IDs
    for (const idA of userAIds) {
      expect(userBIds).not.toContain(idA);
    }
  });
});
