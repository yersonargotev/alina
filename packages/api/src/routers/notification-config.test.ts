import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

let mockQueryResults: Record<string, unknown> = {};
let updatePayloads: unknown[] = [];
let deletedTables: unknown[] = [];
let insertedRows: unknown[] = [];

const mockDb = {
  select: mock(() => ({
    from: mock(() => ({
      where: mock(() => ({
        orderBy: mock(() => mockQueryResults.configRows ?? []),
      })),
      orderBy: mock(() => mockQueryResults.configRows ?? []),
    })),
  })),
  update: mock(() => ({
    set: mock((values: unknown) => {
      updatePayloads.push(values);
      return {
        where: mock(() => ({
          returning: mock(() => mockQueryResults.updatedRows ?? []),
        })),
      };
    }),
  })),
  delete: mock((table: unknown) => {
    deletedTables.push(table);
    return Promise.resolve();
  }),
  insert: mock(() => ({
    values: mock((values: unknown) => {
      insertedRows.push(values);
      return values;
    }),
  })),
  batch: mock(async (queries: unknown[]) => await Promise.all(queries)),
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

mock.module("@alina/db", () => ({ db: mockDb }));
mock.module("@alina/db/notification-config-defaults", () => ({
  NOTIFICATION_CONFIG_DEFAULTS: [
    {
      role: "cocina",
      event: "order_created",
      ephemeral: true,
      persisted: true,
      sound: true,
    },
  ],
}));
mock.module("@alina/db/schema", () => ({
  category: {
    id: "category.id",
  },
  modifierGroup: {
    id: "modifierGroup.id",
    productId: "modifierGroup.productId",
  },
  notification: {
    id: "notification.id",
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

const { notificationConfigRouter } = await import("./notification-config");
const { t } = await import("../index");

const createCaller = (role: string) =>
  t.createCallerFactory(
    t.router({ notificationConfig: notificationConfigRouter })
  )({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);

beforeEach(() => {
  mockQueryResults = {};
  updatePayloads = [];
  deletedTables = [];
  insertedRows = [];
});

describe("notificationConfig.listByRole", () => {
  it("returns rows for the caller role", async () => {
    mockQueryResults.configRows = [{ role: "mesera", event: "order_ready" }];

    const caller = createCaller("mesera");
    const result = await caller.notificationConfig.listByRole({
      role: "mesera",
    });

    expect(result).toMatchObject([{ role: "mesera", event: "order_ready" }]);
  });

  it("returns empty array when a non-admin queries another role", async () => {
    const caller = createCaller("mesera");
    const result = await caller.notificationConfig.listByRole({
      role: "cocina",
    });

    expect(result).toEqual([]);
  });
});

describe("notificationConfig.upsertMany", () => {
  it("updates rows as admin", async () => {
    mockQueryResults.updatedRows = [
      {
        role: "cocina",
        event: "order_created",
        ephemeral: true,
        persisted: false,
        sound: false,
      },
    ];

    const caller = createCaller("admin");
    const result = await caller.notificationConfig.upsertMany({
      configs: [
        {
          role: "cocina",
          event: "order_created",
          ephemeral: true,
          persisted: false,
          sound: false,
        },
      ],
    });

    expect(updatePayloads).toHaveLength(1);
    expect(result).toMatchObject([
      {
        ephemeral: true,
        event: "order_created",
        persisted: false,
        role: "cocina",
        sound: false,
      },
    ]);
  });

  it("rejects non-admin writes", async () => {
    const caller = createCaller("mesera");

    try {
      await caller.notificationConfig.upsertMany({
        configs: [
          {
            role: "cocina",
            event: "order_created",
            ephemeral: true,
            persisted: false,
            sound: false,
          },
        ],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("notificationConfig.resetDefaults", () => {
  it("replaces rows with defaults as admin", async () => {
    const caller = createCaller("admin");
    const result = await caller.notificationConfig.resetDefaults();

    expect(deletedTables).toHaveLength(1);
    expect(insertedRows).toHaveLength(1);
    expect(result).toEqual({ success: true, rowCount: 1 });
  });
});
