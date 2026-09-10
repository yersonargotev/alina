import { beforeEach, describe, expect, it, mock } from "bun:test";
import { TRPCError } from "@trpc/server";

/**
 * Integration tests for addItems and removeItem mutations.
 *
 * Mocks @alina/db and @alina/db/schema to avoid a real database.
 * Tests cover: status guards, role checks, ready→in_progress transition,
 * stock revert, and last-item protection.
 */

// ── Mock state ─────────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};
let mockUpdateValues: unknown[] = [];
let mockDeleteCalled = false;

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
    values: mock(() => ({
      returning: mock(async () => mockQueryResults.insertReturning ?? []),
    })),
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
    where: mock(() => {
      mockDeleteCalled = true;
    }),
  })),
});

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
    values: mock(() => ({
      returning: mock(async () => mockQueryResults.insertReturning ?? []),
    })),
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
    where: mock(() => {
      mockDeleteCalled = true;
    }),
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

mock.module("@alina/db", () => ({ db: mockDb }));

mock.module("@alina/db/schema", () => ({
  storeSettings: { id: "storeSettings.id" },
  notification: { id: "notification.id" },
  notificationConfig: {
    event: "notificationConfig.event",
    role: "notificationConfig.role",
  },
  order: {
    id: "order.id",
    tableId: "order.tableId",
    status: "order.status",
    waitressId: "order.waitressId",
    cashierId: "order.cashierId",
    paymentMethod: "order.paymentMethod",
    createdAt: "order.createdAt",
  },
  orderItem: {
    id: "orderItem.id",
    orderId: "orderItem.orderId",
    fulfillmentMode: "orderItem.fulfillmentMode",
    preparationStatus: "orderItem.preparationStatus",
    deliveryStatus: "orderItem.deliveryStatus",
  },
  product: {
    id: "product.id",
    isAvailable: "product.isAvailable",
    categoryId: "product.categoryId",
    stockCount: "product.stockCount",
  },
  storeTable: {
    id: "storeTable.id",
    isActive: "storeTable.isActive",
    number: "storeTable.number",
  },
  category: { id: "category.id" },
  modifierGroup: {
    id: "modifierGroup.id",
    productId: "modifierGroup.productId",
  },
  orderItemModifier: {
    id: "orderItemModifier.id",
    orderItemId: "orderItemModifier.orderItemId",
  },
  user: { id: "user.id", role: "user.role" },
}));

// ── Import after mocks ─────────────────────────────────────────────────────

const { ordersRouter } = await import("../orders");
const { t } = await import("../../index");

// ── Helpers ────────────────────────────────────────────────────────────────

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

// ── beforeEach ─────────────────────────────────────────────────────────────

beforeEach(() => {
  mockQueryResults = {};
  mockUpdateValues = [];
  mockDeleteCalled = false;
});

// ── Task 5.3 & 5.4: addItems ───────────────────────────────────────────────

describe("orders.addItems", () => {
  // Task 5.3: accepts pending, in_progress, ready; rejects terminal statuses
  describe("status guards", () => {
    it("accepts an order in in_progress status", async () => {
      mockQueryResults.orderFirst = {
        id: UUID,
        status: "in_progress",
        waitressId: "user-1",
        table: { number: 1, label: null },
      };
      mockQueryResults.productMany = [
        {
          id: UUID2,
          name: "Café",
          price: 5000,
          isAvailable: true,
          stockCount: null,
        },
      ];
      mockQueryResults.insertReturning = [
        {
          id: UUID3,
          orderId: UUID,
          productId: UUID2,
          quantity: 1,
          unitPrice: 5000,
        },
      ];
      mockQueryResults.modifierGroupMany = [];

      const caller = createCaller("mesera");
      const result = await caller.orders.addItems({
        orderId: UUID,
        items: [{ productId: UUID2, quantity: 1 }],
      });

      expect(result).toBeDefined();
    });

    it("accepts an order in ready status and transitions it to in_progress", async () => {
      mockQueryResults.orderFirst = {
        id: UUID,
        status: "ready",
        waitressId: "user-1",
        table: { number: 1, label: null },
      };
      mockQueryResults.productMany = [
        {
          id: UUID2,
          name: "Café",
          price: 5000,
          isAvailable: true,
          stockCount: null,
          fulfillmentMode: "kitchen_required",
        },
      ];
      mockQueryResults.insertReturning = [
        {
          id: UUID3,
          orderId: UUID,
          productId: UUID2,
          quantity: 1,
          unitPrice: 5000,
        },
      ];
      mockQueryResults.modifierGroupMany = [];
      mockQueryResults.orderItemMany = [
        {
          id: "existing-1",
          fulfillmentMode: "kitchen_required",
          preparationStatus: "preparing",
          deliveryStatus: "pending",
        },
        {
          id: UUID3,
          fulfillmentMode: "kitchen_required",
          preparationStatus: "pending",
          deliveryStatus: "pending",
        },
      ];

      const caller = createCaller("mesera");
      await caller.orders.addItems({
        orderId: UUID,
        items: [{ productId: UUID2, quantity: 1 }],
      });

      const statusUpdate = mockUpdateValues.find(
        (v) => (v as Record<string, unknown>).status === "in_progress"
      );
      expect(statusUpdate).toBeDefined();
    });

    it("rejects adding items to a delivered order", async () => {
      mockQueryResults.orderFirst = { id: UUID, status: "delivered" };
      mockQueryResults.productMany = [
        {
          id: UUID2,
          name: "Café",
          price: 5000,
          isAvailable: true,
          stockCount: null,
        },
      ];

      const caller = createCaller("mesera");
      try {
        await caller.orders.addItems({
          orderId: UUID,
          items: [{ productId: UUID2, quantity: 1 }],
        });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
      }
    });

    it("rejects adding items to a paid order", async () => {
      mockQueryResults.orderFirst = { id: UUID, status: "paid" };
      mockQueryResults.productMany = [
        {
          id: UUID2,
          name: "Café",
          price: 5000,
          isAvailable: true,
          stockCount: null,
        },
      ];

      const caller = createCaller("admin");
      try {
        await caller.orders.addItems({
          orderId: UUID,
          items: [{ productId: UUID2, quantity: 1 }],
        });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
      }
    });

    it("rejects adding items to a cancelled order", async () => {
      mockQueryResults.orderFirst = { id: UUID, status: "cancelled" };
      mockQueryResults.productMany = [
        {
          id: UUID2,
          name: "Café",
          price: 5000,
          isAvailable: true,
          stockCount: null,
        },
      ];

      const caller = createCaller("admin");
      try {
        await caller.orders.addItems({
          orderId: UUID,
          items: [{ productId: UUID2, quantity: 1 }],
        });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
      }
    });
  });

  describe("role guards", () => {
    it("rejects cocina adding items", async () => {
      mockQueryResults.orderFirst = { id: UUID, status: "in_progress" };

      const caller = createCaller("cocina");
      try {
        await caller.orders.addItems({
          orderId: UUID,
          items: [{ productId: UUID2, quantity: 1 }],
        });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("rejects caja adding items", async () => {
      mockQueryResults.orderFirst = { id: UUID, status: "in_progress" };

      const caller = createCaller("caja");
      try {
        await caller.orders.addItems({
          orderId: UUID,
          items: [{ productId: UUID2, quantity: 1 }],
        });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });
  });
});

// ── Tasks 5.5, 5.6, 5.7: removeItem ───────────────────────────────────────

describe("orders.removeItem", () => {
  // Task 5.5: mesera role restrictions by item status
  describe("mesera item status restrictions", () => {
    it("allows mesera to remove a pending item", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "pending",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 1,
        order: { id: UUID2, status: "in_progress" },
      };
      mockQueryResults.selectCount = [{ count: 2 }];
      mockQueryResults.orderItemMany = [
        {
          id: "other",
          fulfillmentMode: "kitchen_required",
          preparationStatus: "pending",
          deliveryStatus: "pending",
        },
      ];

      const caller = createCaller("mesera");
      await caller.orders.removeItem({ orderItemId: UUID });
      expect(mockDeleteCalled).toBe(true);
    });

    it("rejects mesera removing a preparing item", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "preparing",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 1,
        order: { id: UUID2, status: "in_progress" },
      };
      mockQueryResults.selectCount = [{ count: 2 }];

      const caller = createCaller("mesera");
      try {
        await caller.orders.removeItem({ orderItemId: UUID });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("rejects mesera removing a ready item", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "ready",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 1,
        order: { id: UUID2, status: "ready" },
      };
      mockQueryResults.selectCount = [{ count: 2 }];

      const caller = createCaller("mesera");
      try {
        await caller.orders.removeItem({ orderItemId: UUID });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });
  });

  // Task 5.6: admin can remove preparing/ready items; stock is reverted
  describe("admin removes preparing/ready items with stock revert", () => {
    it("allows admin to remove a preparing item", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "preparing",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 2,
        order: { id: UUID2, status: "in_progress" },
      };
      mockQueryResults.selectCount = [{ count: 3 }];
      mockQueryResults.orderItemMany = [
        {
          id: "other",
          fulfillmentMode: "kitchen_required",
          preparationStatus: "pending",
          deliveryStatus: "pending",
        },
      ];

      const caller = createCaller("admin");
      await caller.orders.removeItem({ orderItemId: UUID });

      expect(mockDeleteCalled).toBe(true);

      // A stock revert update should have been issued inside the transaction
      // The update call sets stockCount = stockCount + quantity
      // We check that at least one update was issued (the stock revert)
      expect(mockUpdateValues.length).toBeGreaterThan(0);
    });

    it("allows admin to remove a ready item", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "ready",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 1,
        order: { id: UUID2, status: "ready" },
      };
      mockQueryResults.selectCount = [{ count: 2 }];
      mockQueryResults.orderItemMany = [
        {
          id: "other",
          fulfillmentMode: "kitchen_required",
          preparationStatus: "pending",
          deliveryStatus: "pending",
        },
      ];

      const caller = createCaller("admin");
      await caller.orders.removeItem({ orderItemId: UUID });

      expect(mockDeleteCalled).toBe(true);
      // Stock revert update must have been issued
      expect(mockUpdateValues.length).toBeGreaterThan(0);
    });

    it("does not revert stock for a pending item", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "pending",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 3,
        order: { id: UUID2, status: "pending" },
      };
      mockQueryResults.selectCount = [{ count: 2 }];
      mockQueryResults.orderItemMany = [
        {
          id: "other",
          fulfillmentMode: "kitchen_required",
          preparationStatus: "pending",
          deliveryStatus: "pending",
        },
      ];

      const caller = createCaller("admin");
      await caller.orders.removeItem({ orderItemId: UUID });

      expect(mockDeleteCalled).toBe(true);
      const hasStockUpdate = mockUpdateValues.some(
        (v) => (v as Record<string, unknown>).stockCount !== undefined
      );
      expect(hasStockUpdate).toBe(false);
    });
  });

  // Task 5.7: last item protection
  describe("last item protection", () => {
    it("rejects removing the last item with BAD_REQUEST", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "pending",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 1,
        order: { id: UUID2, status: "pending" },
      };
      // Only 1 item left
      mockQueryResults.selectCount = [{ count: 1 }];

      const caller = createCaller("admin");
      try {
        await caller.orders.removeItem({ orderItemId: UUID });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
        expect((error as TRPCError).message).toContain("último ítem");
      }
    });

    it("rejects removing the last item even as mesera", async () => {
      mockQueryResults.orderItemFirst = {
        id: UUID,
        orderId: UUID2,
        productId: UUID3,
        preparationStatus: "pending",
        fulfillmentMode: "kitchen_required",
        deliveryStatus: "pending",
        quantity: 1,
        order: { id: UUID2, status: "pending" },
      };
      mockQueryResults.selectCount = [{ count: 1 }];

      const caller = createCaller("mesera");
      try {
        await caller.orders.removeItem({ orderItemId: UUID });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
      }
    });
  });

  describe("role guards", () => {
    it("rejects cocina removing items", async () => {
      const caller = createCaller("cocina");
      try {
        await caller.orders.removeItem({ orderItemId: UUID });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("rejects caja removing items", async () => {
      const caller = createCaller("caja");
      try {
        await caller.orders.removeItem({ orderItemId: UUID });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("rejects when item does not exist", async () => {
      mockQueryResults.orderItemFirst = null;

      const caller = createCaller("admin");
      try {
        await caller.orders.removeItem({ orderItemId: UUID });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("NOT_FOUND");
      }
    });
  });
});
