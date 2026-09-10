import { beforeEach, describe, expect, it, mock } from "bun:test";
import { TRPCError } from "@trpc/server";

/**
 * Report queries integration tests.
 *
 * We mock @alina/db at the module level to avoid hitting a real database.
 * The mock covers db.query.order.findMany and db.select chains used by
 * getTopProducts, getRevenueByHour, and getComparativeSummary.
 */

// ── Mock state ────────────────────────────────────────────────────────────

let mockOrderMany: unknown[] = [];
let mockSelectRows: unknown[] = [];

// Chainable select mock.
// All intermediate methods return the same chain object.
// Terminal methods (orderBy when no .limit follows, or .limit) return Promise<mockSelectRows>.
// Because some queries end with .orderBy() and others with .orderBy().limit(), we
// make BOTH .orderBy and .limit async terminals that return mockSelectRows, and
// additionally .orderBy returns an object with a .limit async terminal.
const createSelectChain = () => {
  const terminalFn = mock(async () => mockSelectRows);

  // orderBy returns both a Promise (when awaited directly) AND has a .limit on it
  const orderByResult: Record<string, unknown> = {};
  orderByResult.limit = terminalFn;
  // Make it thenable so `await chain.orderBy(...)` also works
  // biome-ignore lint/suspicious/noThenProperty: mock must be thenable to simulate Drizzle chain
  Object.defineProperty(orderByResult, "then", {
    value: (resolve: (v: unknown[]) => void) => {
      Promise.resolve(mockSelectRows).then(resolve);
      return orderByResult;
    },
    writable: true,
  });

  const orderByFn = mock(() => orderByResult);

  const chain: Record<string, unknown> = {};
  const noopChain = mock(() => chain);

  chain.from = noopChain;
  chain.innerJoin = noopChain;
  chain.where = noopChain;
  chain.groupBy = noopChain;
  chain.orderBy = orderByFn;
  // Some queries end with .where() directly (getRevenueByHour without category)
  // Make where also thenable
  const whereResult: Record<string, unknown> = {};
  whereResult.groupBy = mock(() => whereResult);
  whereResult.orderBy = orderByFn;
  // biome-ignore lint/suspicious/noThenProperty: mock must be thenable to simulate Drizzle chain
  Object.defineProperty(whereResult, "then", {
    value: (resolve: (v: unknown[]) => void) => {
      Promise.resolve(mockSelectRows).then(resolve);
      return whereResult;
    },
    writable: true,
  });
  chain.where = mock(() => whereResult);

  return chain;
};

const mockDb = {
  query: {
    order: {
      findMany: mock(async () => mockOrderMany),
    },
  },
  select: mock(
    () => createSelectChain() as unknown as ReturnType<typeof mockDb.select>
  ),
};

mock.module("@alina/db", () => ({
  db: mockDb,
}));

mock.module("@alina/db/schema", () => ({
  storeSettings: { id: "storeSettings.id" },
  order: {
    id: "order.id",
    status: "order.status",
    createdAt: "order.createdAt",
    paymentMethod: "order.paymentMethod",
    totalAmount: "order.totalAmount",
    tableId: "order.tableId",
    waitressId: "order.waitressId",
    cashierId: "order.cashierId",
  },
  orderItem: {
    id: "orderItem.id",
    orderId: "orderItem.orderId",
    productId: "orderItem.productId",
    quantity: "orderItem.quantity",
    unitPrice: "orderItem.unitPrice",
    status: "orderItem.status",
  },
  product: {
    id: "product.id",
    name: "product.name",
    categoryId: "product.categoryId",
    isAvailable: "product.isAvailable",
  },
  category: {
    id: "category.id",
    name: "category.name",
  },
  storeTable: {
    id: "storeTable.id",
    isActive: "storeTable.isActive",
    number: "storeTable.number",
  },
  user: {
    id: "user.id",
    role: "user.role",
  },
  notification: {
    id: "notification.id",
  },
  notificationConfig: {
    event: "notificationConfig.event",
    role: "notificationConfig.role",
  },
  modifier: {
    id: "modifier.id",
  },
  modifierGroup: {
    id: "modifierGroup.id",
    productId: "modifierGroup.productId",
  },
  orderItemModifier: {
    id: "orderItemModifier.id",
    orderItemId: "orderItemModifier.orderItemId",
  },
}));

// Import after mocking
const { ordersRouter } = await import("../orders");
const { t } = await import("../../index");

// ── Helpers ───────────────────────────────────────────────────────────────

const createCaller = (role: string) =>
  t.createCallerFactory(t.router({ orders: ordersRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);

beforeEach(() => {
  mockOrderMany = [];
  mockSelectRows = [];
  // Reset db.query.order.findMany to pick up new mockOrderMany
  mockDb.query.order.findMany = mock(async () => mockOrderMany);
  // Reset select chain to return fresh chain each call
  mockDb.select = mock(
    () => createSelectChain() as unknown as ReturnType<typeof mockDb.select>
  );
});

// ── getTopProducts ────────────────────────────────────────────────────────

describe("orders.getTopProducts", () => {
  it("returns top products ordered by quantity (S1)", async () => {
    mockSelectRows = [
      {
        productId: "p1",
        productName: "Tacos",
        categoryName: "Comida",
        totalQuantity: 20,
        totalRevenue: 100_000,
      },
      {
        productId: "p2",
        productName: "Agua",
        categoryName: "Bebidas",
        totalQuantity: 15,
        totalRevenue: 30_000,
      },
    ];

    const caller = createCaller("admin");
    const result = await caller.orders.getTopProducts({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
    });

    expect(result).toBeArray();
    expect(result.length).toBe(2);
    expect(result[0]?.productName).toBe("Tacos");
    expect(result[0]?.totalQuantity).toBe(20);
    expect(result[0]?.totalRevenue).toBe(100_000);
  });

  it("returns empty array when no paid orders in range", async () => {
    mockSelectRows = [];

    const caller = createCaller("caja");
    const result = await caller.orders.getTopProducts({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
    });

    expect(result).toBeArray();
    expect(result.length).toBe(0);
  });

  it("rejects range greater than 90 days (S2)", async () => {
    const caller = createCaller("admin");
    try {
      await caller.orders.getTopProducts({
        dateFrom: "2026-01-01",
        dateTo: "2026-05-01",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects access for mesera role", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.orders.getTopProducts({
        dateFrom: "2026-01-01",
        dateTo: "2026-01-07",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

// ── getRevenueByHour ──────────────────────────────────────────────────────

describe("orders.getRevenueByHour", () => {
  it("returns exactly 24 entries (S1 — distribución horaria completa)", async () => {
    // Only hour 12 has data
    mockSelectRows = [{ hour: 12, orderCount: 5, totalRevenue: 25_000 }];

    const caller = createCaller("admin");
    const result = await caller.orders.getRevenueByHour({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
    });

    expect(result).toHaveLength(24);
    expect(result[12]?.totalRevenue).toBe(25_000);
    expect(result[12]?.orderCount).toBe(5);
  });

  it("fills hours without sales with revenue=0 (S2)", async () => {
    mockSelectRows = [{ hour: 14, orderCount: 2, totalRevenue: 10_000 }];

    const caller = createCaller("caja");
    const result = await caller.orders.getRevenueByHour({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
    });

    const zeroHours = result.filter((r) => r.hour !== 14);
    expect(zeroHours.every((r) => r.totalRevenue === 0)).toBe(true);
    expect(zeroHours.every((r) => r.orderCount === 0)).toBe(true);
  });

  it("returns 24 zero entries when no data", async () => {
    mockSelectRows = [];

    const caller = createCaller("admin");
    const result = await caller.orders.getRevenueByHour({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
    });

    expect(result).toHaveLength(24);
    expect(result.every((r) => r.totalRevenue === 0)).toBe(true);
  });

  it("rejects range greater than 90 days", async () => {
    const caller = createCaller("admin");
    try {
      await caller.orders.getRevenueByHour({
        dateFrom: "2026-01-01",
        dateTo: "2026-05-01",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });
});

// ── getComparativeSummary ─────────────────────────────────────────────────

describe("orders.getComparativeSummary", () => {
  it("returns both periods with correct structure", async () => {
    const now = new Date("2026-01-10T12:00:00Z");
    mockOrderMany = [
      {
        id: "o1",
        status: "paid",
        paymentMethod: "efectivo",
        totalAmount: 50_000,
        createdAt: now,
        items: [],
      },
      {
        id: "o2",
        status: "paid",
        paymentMethod: "tarjeta",
        totalAmount: 30_000,
        createdAt: now,
        items: [],
      },
    ];
    mockSelectRows = [
      { productId: "p1", productName: "Tacos", totalQuantity: 10 },
    ];

    const caller = createCaller("admin");
    const result = await caller.orders.getComparativeSummary({
      periodA: { dateFrom: "2026-01-08", dateTo: "2026-01-14" },
      periodB: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
    });

    expect(result).toHaveProperty("periodA");
    expect(result).toHaveProperty("periodB");
    expect(result.periodA).toHaveProperty("totalRevenue");
    expect(result.periodA).toHaveProperty("orderCount");
    expect(result.periodA).toHaveProperty("avgTicket");
    expect(result.periodA).toHaveProperty("topProduct");
    expect(result.periodA).toHaveProperty("byPaymentMethod");
    expect(result.periodA.totalRevenue).toBe(80_000);
    expect(result.periodA.orderCount).toBe(2);
    expect(result.periodA.avgTicket).toBe(40_000);
  });

  it("rejects overlapping periods", async () => {
    const caller = createCaller("admin");
    try {
      await caller.orders.getComparativeSummary({
        periodA: { dateFrom: "2026-01-05", dateTo: "2026-01-14" },
        periodB: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects access for mesera role", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.orders.getComparativeSummary({
        periodA: { dateFrom: "2026-01-08", dateTo: "2026-01-14" },
        periodB: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("returns zero-revenue periods when no paid orders exist", async () => {
    mockOrderMany = [];
    mockSelectRows = [];

    const caller = createCaller("caja");
    const result = await caller.orders.getComparativeSummary({
      periodA: { dateFrom: "2026-01-08", dateTo: "2026-01-14" },
      periodB: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
    });

    expect(result.periodA.totalRevenue).toBe(0);
    expect(result.periodA.orderCount).toBe(0);
    expect(result.periodB.totalRevenue).toBe(0);
    expect(result.periodB.orderCount).toBe(0);
    expect(result.periodA.topProduct).toBe("—");
  });
});
