import { beforeEach, describe, expect, it, mock } from "bun:test";

let mockConfigs: { persisted: boolean; role: string }[] = [];
let mockUserSelections: { id: string }[][] = [];
let insertedNotifications: unknown[] = [];

const mockDb = {
  select: mock((selection?: unknown) => {
    if (selection) {
      return {
        from: mock(() => ({
          where: mock(() => mockUserSelections.shift() ?? []),
        })),
      };
    }

    return {
      from: mock(() => ({
        where: mock(() => mockConfigs),
      })),
    };
  }),
  insert: mock(() => ({
    values: mock((values: unknown) => {
      insertedNotifications = Array.isArray(values) ? values : [values];
      return insertedNotifications;
    }),
  })),
};

mock.module("@alina/db", () => ({
  db: {
    ...mockDb,
    transaction: async (callback: (tx: typeof mockDb) => Promise<unknown>) =>
      await callback(mockDb),
  },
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
  order: { id: "order.id" },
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

const { emitNotification } = await import("./notification-service");

beforeEach(() => {
  mockConfigs = [];
  mockUserSelections = [];
  insertedNotifications = [];
});

describe("emitNotification", () => {
  it("persists one notification per configured recipient and excludes the actor", async () => {
    mockConfigs = [
      { role: "cocina", persisted: true },
      { role: "admin", persisted: false },
    ];
    mockUserSelections = [[{ id: "cook-1" }, { id: "cook-2" }]];

    await emitNotification({
      actorUserId: "mesera-1",
      event: "order_created",
      orderContext: {
        tableLabel: "Mesa 4",
        waitressId: "mesera-1",
      },
      orderId: "order-1",
    });

    expect(insertedNotifications).toHaveLength(2);
    expect(insertedNotifications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "order_created",
          message: "Nuevo pedido en Mesa 4",
          orderId: "order-1",
          role: "cocina",
          title: "Nuevo pedido",
          userId: "cook-1",
        }),
        expect.objectContaining({ userId: "cook-2" }),
      ])
    );
  });

  it("does not persist when no target role has persisted enabled", async () => {
    mockConfigs = [{ role: "cocina", persisted: false }];

    await emitNotification({
      actorUserId: "mesera-1",
      event: "order_created",
      orderContext: {
        tableLabel: "Mesa 7",
        waitressId: "mesera-1",
      },
      orderId: "order-2",
    });

    expect(insertedNotifications).toHaveLength(0);
  });

  it("targets only the order waitress for mesera events and excludes the actor", async () => {
    mockConfigs = [
      { role: "mesera", persisted: true },
      { role: "admin", persisted: false },
    ];

    await emitNotification({
      actorUserId: "cocina-1",
      event: "order_ready",
      orderContext: {
        tableLabel: "Mesa VIP",
        waitressId: "mesera-2",
      },
      orderId: "order-3",
    });

    expect(insertedNotifications).toHaveLength(1);
    expect(insertedNotifications[0]).toEqual(
      expect.objectContaining({
        event: "order_ready",
        role: "mesera",
        userId: "mesera-2",
      })
    );

    insertedNotifications = [];

    await emitNotification({
      actorUserId: "mesera-2",
      event: "order_ready",
      orderContext: {
        tableLabel: "Mesa VIP",
        waitressId: "mesera-2",
      },
      orderId: "order-4",
    });

    expect(insertedNotifications).toHaveLength(0);
  });
});
