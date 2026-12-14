import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

// ── Mock state ──────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};

const mockDb = {
  query: {
    category: {
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.categoryMany ?? [])
      ),
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.categoryFirst ?? null)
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
  transaction: mock(async (fn: (tx: unknown) => Promise<unknown>) => {
    const tx = {
      update: mock(() => ({
        set: mock(() => ({
          where: mock(async () => {}),
        })),
      })),
    };
    return await fn(tx);
  }),
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

mock.module("@alina/db", () => ({ db: mockDb }));

mock.module("@alina/db/schema", () => ({
  category: {
    id: "category.id",
    sortOrder: "category.sortOrder",
  },
  product: { id: "product.id" },
  order: { status: "order.status" },
  orderItem: { id: "orderItem.id" },
  storeTable: { id: "storeTable.id" },
}));

const { categoriesRouter } = await import("./categories");
const { t } = await import("../index");

// ── Helpers ──────────────────────────────────────────────────────────────

const UUID = "a0000000-0000-1000-a000-000000000001";
const UUID2 = "a0000000-0000-1000-a000-000000000002";
const UUID3 = "a0000000-0000-1000-a000-000000000003";

const createCaller = (role: string) =>
  t.createCallerFactory(t.router({ categories: categoriesRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);

beforeEach(() => {
  mockQueryResults = {};
});

// ── Tests ────────────────────────────────────────────────────────────────

describe("categories.list", () => {
  it("returns categories for any authenticated role", async () => {
    mockQueryResults.categoryMany = [
      { id: UUID, name: "Pasteles", sortOrder: 0 },
      { id: UUID2, name: "Bebidas", sortOrder: 1 },
    ];

    for (const role of ["admin", "mesera", "cocina", "caja"]) {
      const caller = createCaller(role);
      const result = await caller.categories.list();
      expect(result).toBeArray();
      expect(result.length).toBe(2);
    }
  });
});

describe("categories.create", () => {
  it("creates a category with valid data as admin", async () => {
    mockQueryResults.insertReturning = [
      { id: UUID, name: "Bebidas", color: "#3498DB", sortOrder: 0 },
    ];

    const caller = createCaller("admin");
    const result = await caller.categories.create({
      name: "Bebidas",
      color: "#3498DB",
    });
    expect(result).toBeDefined();
    expect(result?.name).toBe("Bebidas");
    expect(result?.color).toBe("#3498DB");
  });

  it("creates a category without optional color", async () => {
    mockQueryResults.insertReturning = [
      { id: UUID, name: "Snacks", sortOrder: 0 },
    ];

    const caller = createCaller("admin");
    const result = await caller.categories.create({ name: "Snacks" });
    expect(result).toBeDefined();
    expect(result?.name).toBe("Snacks");
  });

  it("rejects empty name via zod validation", async () => {
    const caller = createCaller("admin");
    try {
      await caller.categories.create({ name: "" });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects invalid color format", async () => {
    const caller = createCaller("admin");
    try {
      await caller.categories.create({ name: "Test", color: "red" });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects mesera creating categories", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.categories.create({ name: "Test" });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects cocina creating categories", async () => {
    const caller = createCaller("cocina");
    try {
      await caller.categories.create({ name: "Test" });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("categories.update", () => {
  it("updates a category as admin", async () => {
    mockQueryResults.categoryFirst = { id: UUID, name: "Pasteles" };
    mockQueryResults.updateReturning = [
      { id: UUID, name: "Pasteles y Tortas" },
    ];

    const caller = createCaller("admin");
    const result = await caller.categories.update({
      id: UUID,
      name: "Pasteles y Tortas",
    });
    expect(result).toBeDefined();
    expect(result?.name).toBe("Pasteles y Tortas");
  });

  it("rejects update when category not found", async () => {
    mockQueryResults.categoryFirst = null;

    const caller = createCaller("admin");
    try {
      await caller.categories.update({ id: UUID, name: "New" });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});

describe("categories.reorder", () => {
  it("reorders categories as admin", async () => {
    const caller = createCaller("admin");
    // reorder should succeed without throwing
    await caller.categories.reorder([
      { id: UUID, sortOrder: 2 },
      { id: UUID2, sortOrder: 0 },
      { id: UUID3, sortOrder: 1 },
    ]);
  });

  it("rejects mesera reordering categories", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.categories.reorder([{ id: UUID, sortOrder: 0 }]);
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});
