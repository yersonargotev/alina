import { beforeEach, describe, expect, it, mock } from "bun:test";
import { TRPCError } from "@trpc/server";

/**
 * Orders router tests.
 *
 * We mock @alina/db at the module level to avoid hitting a real database.
 * Each test configures the mock return values for the specific db calls it needs.
 */

// ── Mock state ──────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};
let mockInsertValues: unknown[] = [];
let mockUpdateValues: unknown[] = [];

const createMockTx = () => ({
  query: {
    orderItem: {
      findFirst: mock(async () => mockQueryResults.orderItemFirst ?? null),
      findMany: mock(async () => mockQueryResults.orderItemMany ?? []),
    },
    order: {
      findFirst: mock(async () => mockQueryResults.orderFirst ?? null),
    },
  },
  insert: mock(() => ({
    values: mock((vals: unknown) => {
      mockInsertValues.push(vals);
      return {
        returning: mock(async () => mockQueryResults.insertReturning ?? []),
      };
    }),
  })),
  update: mock(() => ({
    set: mock((vals: unknown) => {
      mockUpdateValues.push(vals);
      return {
        where: mock(() => ({
          returning: mock(async () => mockQueryResults.updateReturning ?? []),
        })),
      };
    }),
  })),
  delete: mock(() => ({
    where: mock(() => undefined),
  })),
});

// We need to mock the db module before importing the router
const mockDb = {
  query: {
    order: {
      findMany: mock(async () => mockQueryResults.orderMany ?? []),
      findFirst: mock(async () => mockQueryResults.orderFirst ?? null),
    },
    storeTable: {
      findFirst: mock(async () => mockQueryResults.tableFirst ?? null),
    },
    product: {
      findMany: mock(async () => mockQueryResults.productMany ?? []),
    },
    modifierGroup: {
      findMany: mock(async () => mockQueryResults.modifierGroupMany ?? []),
    },
    orderItem: {
      findFirst: mock(async () => mockQueryResults.orderItemFirst ?? null),
      findMany: mock(async () => mockQueryResults.orderItemMany ?? []),
    },
  },
  insert: mock(() => ({
    values: mock((vals: unknown) => {
      mockInsertValues.push(vals);
      return {
        returning: mock(async () => mockQueryResults.insertReturning ?? []),
      };
    }),
  })),
  update: mock(() => ({
    set: mock((vals: unknown) => {
      mockUpdateValues.push(vals);
      return {
        where: mock(() => ({
          returning: mock(async () => mockQueryResults.updateReturning ?? []),
        })),
      };
    }),
  })),
  delete: mock(() => ({
    where: mock(() => undefined),
  })),
  select: mock(() => ({
    from: mock(() => ({
      where: mock(async () => mockQueryResults.selectCount ?? [{ count: 2 }]),
    })),
  })),
  transaction: mock(async (fn: (tx: unknown) => Promise<unknown>) => {
    const tx = createMockTx();
    return await fn(tx);
  }),
};

// Mock the db module
mock.module("@alina/db", () => ({
  db: mockDb,
}));

// Mock the schema module (need table references for eq/notInArray etc.)
mock.module("@alina/db/schema", () => ({
  notification: {
    id: "notification.id",
  },
  notificationConfig: {
    event: "notificationConfig.event",
    role: "notificationConfig.role",
  },
  order: {
    id: "order.id",
    tableId: "order.tableId",
    status: "order.status",
    waitressId: "order.waitressId",
    createdAt: "order.createdAt",
  },
  orderItem: {
    id: "orderItem.id",
    orderId: "orderItem.orderId",
    status: "orderItem.status",
  },
  product: {
    id: "product.id",
    isAvailable: "product.isAvailable",
    categoryId: "product.categoryId",
  },
  storeTable: {
    id: "storeTable.id",
    isActive: "storeTable.isActive",
    number: "storeTable.number",
  },
  category: {
    id: "category.id",
  },
  modifierGroup: {
    id: "modifierGroup.id",
    productId: "modifierGroup.productId",
  },
  orderItemModifier: {
    id: "orderItemModifier.id",
    orderItemId: "orderItemModifier.orderItemId",
  },
  user: {
    id: "user.id",
    role: "user.role",
  },
}));

// Import after mocking
const { ordersRouter } = await import("./orders");
const { t } = await import("../index");

// ── Helpers ──────────────────────────────────────────────────────────────

const UUID = "a0000000-0000-1000-a000-000000000001";
const UUID2 = "a0000000-0000-1000-a000-000000000002";
const UUID3 = "a0000000-0000-1000-a000-000000000003";

const createCaller = (role: string) => {
  return t.createCallerFactory(t.router({ orders: ordersRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);
};

// ── Tests ────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockQueryResults = {};
  mockInsertValues = [];
  mockUpdateValues = [];
});

describe("orders.create", () => {
  it("creates an order with valid data as mesera", async () => {
    mockQueryResults.tableFirst = { id: UUID, isActive: true };
    mockQueryResults.productMany = [
      {
        id: UUID2,
        name: "Torta",
        price: 15_000,
        isAvailable: true,
        stockCount: null,
      },
    ];
    mockQueryResults.insertReturning = [
      { id: UUID3, tableId: UUID, status: "pending", waitressId: "user-1" },
    ];

    const caller = createCaller("mesera");
    const result = await caller.orders.create({
      tableId: UUID,
      items: [{ productId: UUID2, quantity: 2 }],
    });

    expect(result).toBeDefined();
  });

  it("creates an order as admin", async () => {
    mockQueryResults.tableFirst = { id: UUID, isActive: true };
    mockQueryResults.productMany = [
      {
        id: UUID2,
        name: "Torta",
        price: 15_000,
        isAvailable: true,
        stockCount: null,
      },
    ];
    mockQueryResults.insertReturning = [
      { id: UUID3, tableId: UUID, status: "pending", waitressId: "user-1" },
    ];

    const caller = createCaller("admin");
    const result = await caller.orders.create({
      tableId: UUID,
      items: [{ productId: UUID2, quantity: 1 }],
    });

    expect(result).toBeDefined();
  });

  it("rejects create order when product is unavailable", async () => {
    mockQueryResults.tableFirst = { id: UUID, isActive: true };
    mockQueryResults.productMany = [
      { id: UUID2, name: "Croissant", price: 5000, isAvailable: false },
    ];

    const caller = createCaller("mesera");
    try {
      await caller.orders.create({
        tableId: UUID,
        items: [{ productId: UUID2, quantity: 1 }],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("no está disponible");
    }
  });

  it("rejects create order with empty items via zod validation", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.orders.create({
        tableId: UUID,
        items: [],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects create order when table does not exist", async () => {
    mockQueryResults.tableFirst = null;

    const caller = createCaller("mesera");
    try {
      await caller.orders.create({
        tableId: UUID,
        items: [{ productId: UUID2, quantity: 1 }],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("mesa");
    }
  });

  it("rejects create order when product does not exist", async () => {
    mockQueryResults.tableFirst = { id: UUID, isActive: true };
    mockQueryResults.productMany = [];

    const caller = createCaller("mesera");
    try {
      await caller.orders.create({
        tableId: UUID,
        items: [{ productId: UUID2, quantity: 1 }],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("no encontrado");
    }
  });

  it("rejects cocina creating orders", async () => {
    const caller = createCaller("cocina");
    try {
      await caller.orders.create({
        tableId: UUID,
        items: [{ productId: UUID2, quantity: 1 }],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects caja creating orders", async () => {
    const caller = createCaller("caja");
    try {
      await caller.orders.create({
        tableId: UUID,
        items: [{ productId: UUID2, quantity: 1 }],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("orders.markDelivered", () => {
  it("allows mesera to mark a ready order as delivered", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
    };
    mockQueryResults.updateReturning = [{ id: UUID, status: "delivered" }];

    const caller = createCaller("mesera");
    const result = await caller.orders.markDelivered({ orderId: UUID });
    expect(result).toBeDefined();
    expect(result.status).toBe("delivered");
  });

  it("rejects marking a pending order as delivered", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "pending",
    };

    const caller = createCaller("mesera");
    try {
      await caller.orders.markDelivered({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects when order does not exist", async () => {
    mockQueryResults.orderFirst = null;

    const caller = createCaller("mesera");
    try {
      await caller.orders.markDelivered({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});

describe("orders.processPayment", () => {
  it("processes payment on a delivered order as caja", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "delivered",
      items: [
        { unitPrice: 15_000, quantity: 2 },
        { unitPrice: 5000, quantity: 1 },
      ],
    };
    mockQueryResults.updateReturning = [
      { id: UUID, status: "paid", totalAmount: 35_000 },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.processPayment({
      orderId: UUID,
      paymentMethod: "efectivo",
    });
    expect(result).toBeDefined();
    expect(result.status).toBe("paid");
  });

  it("rejects payment on non-delivered order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [],
    };

    const caller = createCaller("caja");
    try {
      await caller.orders.processPayment({
        orderId: UUID,
        paymentMethod: "tarjeta",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects payment on pending order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "pending",
      items: [],
    };

    const caller = createCaller("caja");
    try {
      await caller.orders.processPayment({
        orderId: UUID,
        paymentMethod: "efectivo",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects mesera processing payment", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.orders.processPayment({
        orderId: UUID,
        paymentMethod: "efectivo",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects when order does not exist", async () => {
    mockQueryResults.orderFirst = null;

    const caller = createCaller("caja");
    try {
      await caller.orders.processPayment({
        orderId: UUID,
        paymentMethod: "efectivo",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});

describe("orders.cancel", () => {
  it("allows mesera to cancel a pending order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "pending",
    };
    mockQueryResults.updateReturning = [{ id: UUID, status: "cancelled" }];

    const caller = createCaller("mesera");
    const result = await caller.orders.cancel({ orderId: UUID });
    expect(result).toBeDefined();
    expect(result.status).toBe("cancelled");
  });

  it("allows admin to cancel an in_progress order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "in_progress",
    };
    mockQueryResults.updateReturning = [{ id: UUID, status: "cancelled" }];

    const caller = createCaller("admin");
    const result = await caller.orders.cancel({ orderId: UUID });
    expect(result).toBeDefined();
    expect(result.status).toBe("cancelled");
  });

  it("rejects mesera cancelling in_progress order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "in_progress",
    };

    const caller = createCaller("mesera");
    try {
      await caller.orders.cancel({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects cancelling a delivered order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "delivered",
    };

    const caller = createCaller("admin");
    try {
      await caller.orders.cancel({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects cancelling a paid order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "paid",
    };

    const caller = createCaller("admin");
    try {
      await caller.orders.cancel({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects when order does not exist", async () => {
    mockQueryResults.orderFirst = null;

    const caller = createCaller("admin");
    try {
      await caller.orders.cancel({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});

describe("orders.updateItemStatus", () => {
  it("allows cocina to mark item as preparing", async () => {
    mockQueryResults.orderItemFirst = {
      id: UUID,
      status: "pending",
      orderId: UUID2,
      order: { id: UUID2, status: "pending" },
    };
    mockQueryResults.insertReturning = [{ id: UUID, status: "preparing" }];
    mockQueryResults.updateReturning = [{ id: UUID, status: "preparing" }];

    const caller = createCaller("cocina");
    const result = await caller.orders.updateItemStatus({
      itemId: UUID,
      status: "preparing",
    });
    expect(result).toBeDefined();
  });

  it("allows cocina to mark item as ready", async () => {
    mockQueryResults.orderItemFirst = {
      id: UUID,
      status: "preparing",
      orderId: UUID2,
      order: { id: UUID2, status: "in_progress" },
    };
    mockQueryResults.orderItemMany = [
      { id: UUID, status: "preparing" },
      { id: UUID3, status: "ready" },
    ];
    mockQueryResults.updateReturning = [{ id: UUID, status: "ready" }];

    const caller = createCaller("cocina");
    const result = await caller.orders.updateItemStatus({
      itemId: UUID,
      status: "ready",
    });
    expect(result).toBeDefined();
  });

  it("rejects mesera updating item status", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.orders.updateItemStatus({
        itemId: UUID,
        status: "preparing",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects when item does not exist", async () => {
    mockQueryResults.orderItemFirst = null;

    const caller = createCaller("cocina");
    try {
      await caller.orders.updateItemStatus({
        itemId: UUID,
        status: "preparing",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});

describe("orders.getActive", () => {
  it("allows any authenticated role to get active orders", async () => {
    mockQueryResults.orderMany = [{ id: UUID, status: "pending" }];

    for (const role of ["admin", "mesera", "cocina", "caja"]) {
      const caller = createCaller(role);
      const result = await caller.orders.getActive();
      expect(result).toBeArray();
    }
  });
});

describe("orders.getById", () => {
  it("returns order when found", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "pending",
      items: [],
    };

    const caller = createCaller("mesera");
    const result = await caller.orders.getById({ id: UUID });
    expect(result).toBeDefined();
    expect(result.id).toBe(UUID);
  });

  it("throws NOT_FOUND when order does not exist", async () => {
    mockQueryResults.orderFirst = null;

    const caller = createCaller("mesera");
    try {
      await caller.orders.getById({ id: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});
