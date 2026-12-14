import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

// ── Mock state ──────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};

const mockDb = {
  query: {
    storeTable: {
      findMany: mock(() => Promise.resolve(mockQueryResults.tableMany ?? [])),
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.tableFirst ?? null)
      ),
    },
  },
  insert: mock(() => ({
    values: mock(() => ({
      returning: mock(() =>
        Promise.resolve(mockQueryResults.insertReturning ?? [])
      ),
    })),
  })),
  update: mock(() => ({
    set: mock(() => ({
      where: mock(() => ({
        returning: mock(() =>
          Promise.resolve(mockQueryResults.updateReturning ?? [])
        ),
      })),
    })),
  })),
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

mock.module("@alina/db", () => ({ db: mockDb }));

mock.module("@alina/db/schema", () => ({
  storeTable: {
    id: "storeTable.id",
    number: "storeTable.number",
    isActive: "storeTable.isActive",
  },
  order: {
    status: "order.status",
    tableId: "order.tableId",
  },
  orderItem: { id: "orderItem.id" },
  product: { id: "product.id" },
  category: { id: "category.id" },
}));

const { tablesRouter } = await import("./tables");
const { t } = await import("../index");

// ── Helpers ──────────────────────────────────────────────────────────────

const UUID = "a0000000-0000-1000-a000-000000000001";
const UUID2 = "a0000000-0000-1000-a000-000000000002";

const createCaller = (role: string) =>
  t.createCallerFactory(t.router({ tables: tablesRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);

beforeEach(() => {
  mockQueryResults = {};
});

// ── Tests ────────────────────────────────────────────────────────────────

describe("tables.list", () => {
  it("returns tables for any authenticated role", async () => {
    mockQueryResults.tableMany = [
      { id: UUID, number: 1, capacity: 4, isActive: true },
      { id: UUID2, number: 2, capacity: 6, isActive: true },
    ];

    for (const role of ["admin", "mesera", "cocina", "caja"]) {
      const caller = createCaller(role);
      const result = await caller.tables.list();
      expect(result).toBeArray();
      expect(result.length).toBe(2);
    }
  });
});

describe("tables.create", () => {
  it("creates a table with valid data as admin", async () => {
    mockQueryResults.tableFirst = null; // no duplicate
    mockQueryResults.insertReturning = [
      { id: UUID, number: 5, capacity: 4, isActive: true },
    ];

    const caller = createCaller("admin");
    const result = await caller.tables.create({
      number: 5,
      capacity: 4,
    });
    expect(result).toBeDefined();
    expect(result?.number).toBe(5);
  });

  it("creates a table with label", async () => {
    mockQueryResults.tableFirst = null;
    mockQueryResults.insertReturning = [
      { id: UUID, number: 10, capacity: 8, label: "VIP", isActive: true },
    ];

    const caller = createCaller("admin");
    const result = await caller.tables.create({
      number: 10,
      label: "VIP",
      capacity: 8,
    });
    expect(result).toBeDefined();
    expect(result?.label).toBe("VIP");
  });

  it("rejects create with duplicate number", async () => {
    mockQueryResults.tableFirst = { id: UUID, number: 5 }; // duplicate exists

    const caller = createCaller("admin");
    try {
      await caller.tables.create({ number: 5 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("CONFLICT");
      expect((error as TRPCError).message).toContain("número 5");
    }
  });

  it("rejects zero or negative number via zod validation", async () => {
    const caller = createCaller("admin");
    try {
      await caller.tables.create({ number: 0 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects mesera creating tables", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.tables.create({ number: 1 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects cocina creating tables", async () => {
    const caller = createCaller("cocina");
    try {
      await caller.tables.create({ number: 1 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects caja creating tables", async () => {
    const caller = createCaller("caja");
    try {
      await caller.tables.create({ number: 1 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("tables.update", () => {
  it("updates a table as admin", async () => {
    mockQueryResults.tableFirst = { id: UUID, number: 5, capacity: 4 };
    mockQueryResults.updateReturning = [
      { id: UUID, number: 5, capacity: 8, label: "Terraza" },
    ];

    const caller = createCaller("admin");
    const result = await caller.tables.update({
      id: UUID,
      capacity: 8,
      label: "Terraza",
    });
    expect(result).toBeDefined();
    expect(result?.capacity).toBe(8);
    expect(result?.label).toBe("Terraza");
  });

  it("deactivates a table as admin", async () => {
    mockQueryResults.tableFirst = { id: UUID, number: 5, isActive: true };
    mockQueryResults.updateReturning = [
      { id: UUID, number: 5, isActive: false },
    ];

    const caller = createCaller("admin");
    const result = await caller.tables.update({
      id: UUID,
      isActive: false,
    });
    expect(result).toBeDefined();
    expect(result?.isActive).toBe(false);
  });

  it("rejects update when table not found", async () => {
    mockQueryResults.tableFirst = null;

    const caller = createCaller("admin");
    try {
      await caller.tables.update({ id: UUID, capacity: 8 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });

  it("rejects mesera updating tables", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.tables.update({ id: UUID, capacity: 8 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("tables.getWithActiveOrders", () => {
  it("returns tables with active orders for any authenticated role", async () => {
    mockQueryResults.tableMany = [
      {
        id: UUID,
        number: 1,
        isActive: true,
        orders: [{ id: UUID2, status: "pending", items: [] }],
      },
    ];

    const caller = createCaller("mesera");
    const result = await caller.tables.getWithActiveOrders();
    expect(result).toBeArray();
    expect(result.length).toBe(1);
    expect(result[0]?.orders).toBeArray();
    expect(result[0]?.orders.length).toBe(1);
  });

  it("returns empty orders array for table with no active orders", async () => {
    mockQueryResults.tableMany = [
      { id: UUID, number: 1, isActive: true, orders: [] },
    ];

    const caller = createCaller("mesera");
    const result = await caller.tables.getWithActiveOrders();
    expect(result[0]?.orders.length).toBe(0);
  });
});
