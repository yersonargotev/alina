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

const createCaller = (userId: string) => {
  return t.createCallerFactory(
    t.router({ notifications: notificationsRouter })
  )({
    session: {
      user: { id: userId, role: "mesera" },
      session: { id: "sess-1" } as never,
    },
  } as never);
};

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

    expect(result.items).toEqual([{ id: "n1" }, { id: "n2" }]);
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
    expect(result).toEqual({ id: "n1", isRead: true });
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
