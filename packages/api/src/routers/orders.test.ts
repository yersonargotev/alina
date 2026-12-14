import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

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
  select: (fields?: { count?: unknown }) => ({
    from: (table: SQLiteTable) => {
      const name = getTableName(table);
      let rows: unknown[] = [];
      const firstItem = mockQueryResults.orderItemFirst as
        | { order?: unknown }
        | undefined;
      const firstOrder = mockQueryResults.orderFirst as
        | { items?: unknown[] }
        | undefined;
      if (name === "order") {
        const parentOrder = firstOrder ?? firstItem?.order;
        rows = parentOrder ? [parentOrder] : [];
      }
      if (name === "product") {
        rows = (mockQueryResults.productMany ?? []) as unknown[];
      }
      if (name === "order_item") {
        rows = firstOrder?.items ?? [
          ...(firstItem ? [firstItem] : []),
          ...((mockQueryResults.orderItemMany ?? []) as unknown[]),
        ];
        rows = [
          ...new Map(
            rows.map((row) => [(row as { id: string }).id, row])
          ).values(),
        ];
      }
      if (fields?.count) {
        rows = (mockQueryResults.selectCount ?? [{ count: 2 }]) as unknown[];
      }
      const result = Promise.resolve(rows);
      return Object.assign(result, {
        where: (condition: SQL) => {
          const query = new SQLiteSyncDialect().sqlToQuery(condition);
          const selected =
            name === "order_item" && query.sql.includes('"order_item"."id" in')
              ? rows.filter((row) =>
                  query.params.includes((row as { id: string }).id)
                )
              : rows;
          const filtered = Promise.resolve(selected);
          return Object.assign(filtered, {
            orderBy: () => filtered,
            limit: (count: number) => Promise.resolve(selected.slice(0, count)),
          });
        },
        orderBy: () => result,
      });
    },
  }),
  query: {
    product: {
      findMany: mock(() => Promise.resolve(mockQueryResults.productMany ?? [])),
    },
    modifierGroup: {
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.modifierGroupMany ?? [])
      ),
    },
    storeTable: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.tableFirst ?? null)
      ),
    },
    orderItem: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.orderItemFirst ?? null)
      ),
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.orderItemMany ?? [])
      ),
    },
    order: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.orderFirst ?? null)
      ),
    },
    storeSettings: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.storeSettingsFirst ?? null)
      ),
    },
    encargoPayment: {
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.encargoPaymentMany ?? [])
      ),
    },
  },
  insert: mock(() => ({
    values: mock((vals: unknown) => {
      mockInsertValues.push(vals);
      return {
        returning: mock(() =>
          Promise.resolve(mockQueryResults.insertReturning ?? [])
        ),
      };
    }),
  })),
  update: mock(() => ({
    set: mock((vals: unknown) => {
      mockUpdateValues.push(vals);
      return {
        where: mock(() => ({
          returning: mock(() =>
            Promise.resolve(mockQueryResults.updateReturning ?? [])
          ),
        })),
      };
    }),
  })),
  delete: mock(() => ({
    where: mock(() => {}),
  })),
});

// We need to mock the db module before importing the router
const mockDb = {
  batch: (queries: unknown[]) => Promise.all(queries),
  query: {
    order: {
      findMany: mock(() => Promise.resolve(mockQueryResults.orderMany ?? [])),
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.orderFirst ?? null)
      ),
    },
    storeTable: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.tableFirst ?? null)
      ),
    },
    product: {
      findMany: mock(() => Promise.resolve(mockQueryResults.productMany ?? [])),
    },
    modifierGroup: {
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.modifierGroupMany ?? [])
      ),
    },
    orderItem: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.orderItemFirst ?? null)
      ),
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.orderItemMany ?? [])
      ),
    },
    storeSettings: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.storeSettingsFirst ?? null)
      ),
    },
    encargoPayment: {
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.encargoPaymentMany ?? [])
      ),
    },
  },
  insert: mock(() => ({
    values: mock((vals: unknown) => {
      mockInsertValues.push(vals);
      return {
        returning: mock(() =>
          Promise.resolve(mockQueryResults.insertReturning ?? [])
        ),
      };
    }),
  })),
  update: mock(() => ({
    set: mock((vals: unknown) => {
      mockUpdateValues.push(vals);
      return {
        where: mock(() => ({
          returning: mock(() =>
            Promise.resolve(mockQueryResults.updateReturning ?? [])
          ),
        })),
      };
    }),
  })),
  delete: mock(() => ({
    where: mock(() => {}),
  })),
  select: mock(() => ({
    from: mock(() => ({
      where: mock(() =>
        Promise.resolve(mockQueryResults.selectCount ?? [{ count: 2 }])
      ),
    })),
  })),
  transaction: mock(async (fn: (tx: unknown) => Promise<unknown>) => {
    const tx = createMockTx();
    return await fn(tx);
  }),
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

// Mock the db module
mock.module("@alina/db", () => ({
  db: mockDb,
}));

// Mock the schema module (need table references for eq/notInArray etc.)

// Import after mocking
const { ordersRouter } = await import("./orders");
const { t } = await import("../index");

// ── Helpers ──────────────────────────────────────────────────────────────

const UUID = "a0000000-0000-1000-a000-000000000001";
const UUID2 = "a0000000-0000-1000-a000-000000000002";
const UUID3 = "a0000000-0000-1000-a000-000000000003";

const createCaller = (role: string) =>
  t.createCallerFactory(t.router({ orders: ordersRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);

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
    expect(mockInsertValues[1]).toMatchObject([
      {
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        preparationStatus: "pending",
        productId: UUID2,
        quantity: 2,
      },
    ]);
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

  it("snapshots ready_to_serve items as ready for delivery on create", async () => {
    mockQueryResults.tableFirst = { id: UUID, isActive: true };
    mockQueryResults.productMany = [
      {
        id: UUID2,
        name: "Jugo",
        price: 7000,
        isAvailable: true,
        stockCount: null,
        fulfillmentMode: "ready_to_serve",
      },
    ];
    mockQueryResults.insertReturning = [
      { id: UUID3, tableId: UUID, status: "pending", waitressId: "user-1" },
    ];

    const caller = createCaller("mesera");
    await caller.orders.create({
      tableId: UUID,
      items: [{ productId: UUID2, quantity: 1 }],
    });

    expect(mockInsertValues[1]).toMatchObject([
      {
        deliveryStatus: "pending",
        fulfillmentMode: "ready_to_serve",
        preparationStatus: "ready",
        productId: UUID2,
        quantity: 1,
      },
    ]);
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
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
      table: { number: 1, label: null },
      waitressId: "user-1",
    };
    mockQueryResults.updateReturning = [{ id: UUID, status: "delivered" }];

    const caller = createCaller("mesera");
    const result = await caller.orders.markDelivered({ orderId: UUID });
    expect(result).toBeDefined();
    expect(result?.status).toBe("delivered");
  });

  it("rejects marking a pending order as delivered", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "pending",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "pending",
          deliveryStatus: "pending",
        },
      ],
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
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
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

  it("rejects caja even when the setting is enabled", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: true,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
    };

    const caller = createCaller("caja");

    await expect(
      caller.orders.markDelivered({ orderId: UUID })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("orders.markItemsDelivered", () => {
  it("allows mesera to deliver a subset and keeps derived partial delivery state", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
        {
          id: UUID3,
          fulfillmentMode: "ready_to_serve",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
      table: { number: 1, label: null },
      waitressId: "user-1",
    };
    mockQueryResults.orderItemMany = [
      {
        id: UUID2,
        fulfillmentMode: "kitchen_required",
        preparationStatus: "ready",
        deliveryStatus: "delivered",
      },
      {
        id: UUID3,
        fulfillmentMode: "ready_to_serve",
        preparationStatus: "ready",
        deliveryStatus: "pending",
      },
    ];

    const caller = createCaller("mesera");
    const result = await caller.orders.markItemsDelivered({
      orderId: UUID,
      itemIds: [UUID2],
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.deliveryStatus).toBe("delivered");
  });

  it("rejects delivering an item that does not belong to the order", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
    };

    const caller = createCaller("mesera");
    try {
      await caller.orders.markItemsDelivered({
        orderId: UUID,
        itemIds: [UUID3],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("allows caja to deliver items when the setting is enabled", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: true,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
    };
    mockQueryResults.orderItemMany = [
      {
        id: UUID2,
        fulfillmentMode: "kitchen_required",
        preparationStatus: "ready",
        deliveryStatus: "delivered",
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.markItemsDelivered({
      orderId: UUID,
      itemIds: [UUID2],
    });

    expect(result[0]?.deliveryStatus).toBe("delivered");
  });

  it("rejects caja delivery when the setting is disabled", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
    };

    const caller = createCaller("caja");

    await expect(
      caller.orders.markItemsDelivered({
        orderId: UUID,
        itemIds: [UUID2],
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("orders.unmarkItemsDelivered", () => {
  it("allows mesera to undo a delivered item", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "partially_delivered",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "delivered",
        },
        {
          id: UUID3,
          fulfillmentMode: "ready_to_serve",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
    };
    mockQueryResults.orderItemMany = [
      {
        id: UUID2,
        fulfillmentMode: "kitchen_required",
        preparationStatus: "ready",
        deliveryStatus: "pending",
      },
      {
        id: UUID3,
        fulfillmentMode: "ready_to_serve",
        preparationStatus: "ready",
        deliveryStatus: "pending",
      },
    ];

    const caller = createCaller("mesera");
    const result = await caller.orders.unmarkItemsDelivered({
      orderId: UUID,
      itemIds: [UUID2],
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.deliveryStatus).toBe("pending");
  });

  it("rejects undo when the item is not delivered", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: false,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
    };

    const caller = createCaller("mesera");
    try {
      await caller.orders.unmarkItemsDelivered({
        orderId: UUID,
        itemIds: [UUID2],
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("allows caja to undo delivery when the setting is enabled", async () => {
    mockQueryResults.storeSettingsFirst = {
      key: "caja_can_manage_orders",
      value: true,
    };
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "partially_delivered",
      items: [
        {
          id: UUID2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "delivered",
        },
      ],
    };
    mockQueryResults.orderItemMany = [
      {
        id: UUID2,
        fulfillmentMode: "kitchen_required",
        preparationStatus: "ready",
        deliveryStatus: "pending",
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.unmarkItemsDelivered({
      orderId: UUID,
      itemIds: [UUID2],
    });

    expect(result[0]?.deliveryStatus).toBe("pending");
  });
});

describe("orders.processPayment", () => {
  it("processes payment on a delivered order as caja (S1 — efectivo)", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "delivered",
      items: [
        {
          id: "i1",
          unitPrice: 15_000,
          quantity: 2,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "delivered",
        },
        {
          id: "i2",
          unitPrice: 5000,
          quantity: 1,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "delivered",
        },
      ],
    };
    mockQueryResults.updateReturning = [
      {
        id: UUID,
        status: "paid",
        totalAmount: 35_000,
        paymentMethod: "efectivo",
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.processPayment({
      orderId: UUID,
      paymentMethod: "efectivo",
    });
    expect(result).toBeDefined();
    expect(result?.status).toBe("paid");
    // S1: verify paymentMethod is included in the update set
    const setValues = mockUpdateValues[0] as Record<string, unknown>;
    expect(setValues.paymentMethod).toBe("efectivo");
  });

  it("persists tarjeta payment method (S2)", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "delivered",
      items: [
        {
          id: "i1",
          unitPrice: 10_000,
          quantity: 1,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "delivered",
        },
      ],
    };
    mockQueryResults.updateReturning = [
      {
        id: UUID,
        status: "paid",
        totalAmount: 10_000,
        paymentMethod: "tarjeta",
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.processPayment({
      orderId: UUID,
      paymentMethod: "tarjeta",
    });
    expect(result).toBeDefined();
    const setValues = mockUpdateValues[0] as Record<string, unknown>;
    expect(setValues.paymentMethod).toBe("tarjeta");
  });

  it("rejects payment on non-delivered order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "ready",
      items: [
        {
          id: "i1",
          fulfillmentMode: "kitchen_required",
          preparationStatus: "ready",
          deliveryStatus: "pending",
        },
      ],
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
      items: [
        {
          id: "i1",
          fulfillmentMode: "kitchen_required",
          preparationStatus: "pending",
          deliveryStatus: "pending",
        },
      ],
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

  it("rejects invalid payment method (S5)", async () => {
    const caller = createCaller("caja");
    try {
      await caller.orders.processPayment({
        orderId: UUID,
        // @ts-expect-error — intentionally invalid enum value for S5
        paymentMethod: "bitcoin",
      });
      expect(true).toBe(false);
    } catch (error) {
      // Zod validation rejects invalid enum before reaching the handler
      expect(error).toBeDefined();
    }
  });
});

describe("orders.getDailySummary", () => {
  it("counts by payment method from real data (S3)", async () => {
    const now = new Date();
    mockQueryResults.orderMany = [
      {
        id: "o1",
        status: "paid",
        paymentMethod: "efectivo",
        totalAmount: 10_000,
        createdAt: now,
        items: [],
      },
      {
        id: "o2",
        status: "paid",
        paymentMethod: "efectivo",
        totalAmount: 15_000,
        createdAt: now,
        items: [],
      },
      {
        id: "o3",
        status: "paid",
        paymentMethod: "tarjeta",
        totalAmount: 20_000,
        createdAt: now,
        items: [],
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.getDailySummary({});
    expect(result.byPaymentMethod.efectivo).toBe(2);
    expect(result.byPaymentMethod.tarjeta).toBe(1);
    expect(result.byPaymentMethod.transferencia).toBe(0);
    expect(result.orderCount).toBe(3);
    expect(result.totalSales).toBe(45_000);
  });

  it("handles null payment_method for historical orders (S4)", async () => {
    const now = new Date();
    mockQueryResults.orderMany = [
      {
        id: "o1",
        status: "paid",
        paymentMethod: null,
        totalAmount: 10_000,
        createdAt: now,
        items: [],
      },
      {
        id: "o2",
        status: "paid",
        paymentMethod: "efectivo",
        totalAmount: 5000,
        createdAt: now,
        items: [],
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.getDailySummary({});
    // Historical order included in count but not in payment method
    expect(result.orderCount).toBe(2);
    expect(result.byPaymentMethod.efectivo).toBe(1);
    expect(result.byPaymentMethod.tarjeta).toBe(0);
    expect(result.byPaymentMethod.transferencia).toBe(0);
    expect(result.totalSales).toBe(15_000);
  });

  it("calculates total from items when totalAmount is missing", async () => {
    const now = new Date();
    mockQueryResults.orderMany = [
      {
        id: "o1",
        status: "paid",
        paymentMethod: "tarjeta",
        totalAmount: null,
        createdAt: now,
        items: [
          { unitPrice: 5000, quantity: 2 },
          { unitPrice: 3000, quantity: 1 },
        ],
      },
    ];

    const caller = createCaller("caja");
    const result = await caller.orders.getDailySummary({});
    expect(result.totalSales).toBe(13_000);
    expect(result.byPaymentMethod.tarjeta).toBe(1);
  });
});

describe("orders.cancel", () => {
  it("allows mesera to cancel a pending order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "pending",
      table: { number: 1, label: null },
      waitressId: "user-1",
    };
    mockQueryResults.updateReturning = [{ id: UUID, status: "cancelled" }];

    const caller = createCaller("mesera");
    const result = await caller.orders.cancel({ orderId: UUID });
    expect(result).toBeDefined();
    expect(result?.status).toBe("cancelled");
  });

  it("allows admin to cancel an in_progress order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "in_progress",
      table: { number: 1, label: null },
      waitressId: "user-1",
    };
    mockQueryResults.updateReturning = [{ id: UUID, status: "cancelled" }];

    const caller = createCaller("admin");
    const result = await caller.orders.cancel({ orderId: UUID });
    expect(result).toBeDefined();
    expect(result?.status).toBe("cancelled");
  });

  it("rejects mesera cancelling in_progress order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "in_progress",
      table: { number: 1, label: null },
      waitressId: "user-1",
    };

    const caller = createCaller("mesera");
    try {
      await caller.orders.cancel({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("CONFLICT");
    }
  });

  it("rejects cancelling a delivered order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "delivered",
      table: { number: 1, label: null },
      waitressId: "user-1",
    };

    const caller = createCaller("admin");
    try {
      await caller.orders.cancel({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("CONFLICT");
    }
  });

  it("rejects cancelling a paid order", async () => {
    mockQueryResults.orderFirst = {
      id: UUID,
      status: "paid",
      table: { number: 1, label: null },
      waitressId: "user-1",
    };

    const caller = createCaller("admin");
    try {
      await caller.orders.cancel({ orderId: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("CONFLICT");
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
      preparationStatus: "pending",
      fulfillmentMode: "kitchen_required",
      deliveryStatus: "pending",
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
      preparationStatus: "preparing",
      fulfillmentMode: "kitchen_required",
      deliveryStatus: "pending",
      orderId: UUID2,
      order: { id: UUID2, status: "in_progress" },
    };
    mockQueryResults.orderItemMany = [
      {
        id: UUID,
        preparationStatus: "preparing",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
      },
      {
        id: UUID3,
        preparationStatus: "ready",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
      },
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
    mockQueryResults.orderMany = [{ id: UUID, status: "pending", items: [] }];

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
