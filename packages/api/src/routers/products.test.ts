import { beforeEach, describe, expect, it, mock } from "bun:test";
import { TRPCError } from "@trpc/server";

// ── Mock state ──────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};

const mockDb = {
  query: {
    product: {
      findMany: mock(async () => mockQueryResults.productMany ?? []),
      findFirst: mock(async () => mockQueryResults.productFirst ?? null),
    },
    category: {
      findFirst: mock(async () => mockQueryResults.categoryFirst ?? null),
    },
  },
  insert: mock(() => ({
    values: mock(() => ({
      returning: mock(async () => mockQueryResults.insertReturning ?? []),
    })),
  })),
  update: mock(() => ({
    set: mock(() => ({
      where: mock(() => ({
        returning: mock(async () => mockQueryResults.updateReturning ?? []),
      })),
    })),
  })),
};

mock.module("@pan-de-yuca/db", () => ({ db: mockDb }));

mock.module("@pan-de-yuca/db/schema", () => ({
  product: {
    id: "product.id",
    categoryId: "product.categoryId",
    isAvailable: "product.isAvailable",
    sortOrder: "product.sortOrder",
  },
  category: {
    id: "category.id",
    sortOrder: "category.sortOrder",
  },
  order: { status: "order.status" },
  orderItem: { id: "orderItem.id" },
  storeTable: { id: "storeTable.id" },
}));

const { productsRouter } = await import("./products");
const { t } = await import("../index");

// ── Helpers ──────────────────────────────────────────────────────────────

const UUID = "a0000000-0000-1000-a000-000000000001";
const UUID2 = "a0000000-0000-1000-a000-000000000002";

const createCaller = (role: string) => {
  return t.createCallerFactory(t.router({ products: productsRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);
};

beforeEach(() => {
  mockQueryResults = {};
});

// ── Tests ────────────────────────────────────────────────────────────────

describe("products.list", () => {
  it("returns products for any authenticated role", async () => {
    mockQueryResults.productMany = [
      { id: UUID, name: "Torta", price: 15_000, isAvailable: true },
    ];

    for (const role of ["admin", "mesera", "cocina", "caja"]) {
      const caller = createCaller(role);
      const result = await caller.products.list();
      expect(result).toBeArray();
      expect(result.length).toBe(1);
    }
  });

  it("accepts optional categoryId filter", async () => {
    mockQueryResults.productMany = [
      { id: UUID, name: "Torta", price: 15_000, categoryId: UUID2 },
    ];

    const caller = createCaller("mesera");
    const result = await caller.products.list({ categoryId: UUID2 });
    expect(result).toBeArray();
  });

  it("accepts onlyAvailable filter", async () => {
    mockQueryResults.productMany = [
      { id: UUID, name: "Torta", price: 15_000, isAvailable: false },
    ];

    const caller = createCaller("admin");
    const result = await caller.products.list({ onlyAvailable: false });
    expect(result).toBeArray();
  });
});

describe("products.create", () => {
  it("creates a product with valid data as admin", async () => {
    mockQueryResults.categoryFirst = { id: UUID2, name: "Pasteles" };
    mockQueryResults.insertReturning = [
      {
        id: UUID,
        name: "Torta de Chocolate",
        price: 15_000,
        isAvailable: true,
      },
    ];

    const caller = createCaller("admin");
    const result = await caller.products.create({
      name: "Torta de Chocolate",
      price: 15_000,
      categoryId: UUID2,
    });
    expect(result).toBeDefined();
    expect(result.name).toBe("Torta de Chocolate");
  });

  it("rejects create with non-existent category", async () => {
    mockQueryResults.categoryFirst = null;

    const caller = createCaller("admin");
    try {
      await caller.products.create({
        name: "Torta",
        price: 15_000,
        categoryId: UUID2,
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("categoría");
    }
  });

  it("rejects create with negative price via zod validation", async () => {
    const caller = createCaller("admin");
    try {
      await caller.products.create({
        name: "Torta",
        price: -100,
        categoryId: UUID2,
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects create with zero price via zod validation", async () => {
    const caller = createCaller("admin");
    try {
      await caller.products.create({
        name: "Torta",
        price: 0,
        categoryId: UUID2,
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects create with empty name via zod validation", async () => {
    const caller = createCaller("admin");
    try {
      await caller.products.create({
        name: "",
        price: 15_000,
        categoryId: UUID2,
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects mesera creating products (admin only)", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.products.create({
        name: "Torta",
        price: 15_000,
        categoryId: UUID2,
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects cocina creating products (admin only)", async () => {
    const caller = createCaller("cocina");
    try {
      await caller.products.create({
        name: "Torta",
        price: 15_000,
        categoryId: UUID2,
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects caja creating products (admin only)", async () => {
    const caller = createCaller("caja");
    try {
      await caller.products.create({
        name: "Torta",
        price: 15_000,
        categoryId: UUID2,
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("products.toggleAvailability", () => {
  it("toggles availability as admin", async () => {
    mockQueryResults.productFirst = {
      id: UUID,
      name: "Torta",
      isAvailable: true,
    };
    mockQueryResults.updateReturning = [
      { id: UUID, name: "Torta", isAvailable: false },
    ];

    const caller = createCaller("admin");
    const result = await caller.products.toggleAvailability({ id: UUID });
    expect(result).toBeDefined();
    expect(result.isAvailable).toBe(false);
  });

  it("rejects toggle when product not found", async () => {
    mockQueryResults.productFirst = null;

    const caller = createCaller("admin");
    try {
      await caller.products.toggleAvailability({ id: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });

  it("rejects mesera toggling availability", async () => {
    const caller = createCaller("mesera");
    try {
      await caller.products.toggleAvailability({ id: UUID });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("products.update", () => {
  it("updates a product as admin", async () => {
    mockQueryResults.productFirst = {
      id: UUID,
      name: "Torta",
      price: 15_000,
    };
    mockQueryResults.updateReturning = [
      { id: UUID, name: "Torta Especial", price: 18_000 },
    ];

    const caller = createCaller("admin");
    const result = await caller.products.update({
      id: UUID,
      name: "Torta Especial",
      price: 18_000,
    });
    expect(result).toBeDefined();
    expect(result.name).toBe("Torta Especial");
  });

  it("rejects update when product not found", async () => {
    mockQueryResults.productFirst = null;

    const caller = createCaller("admin");
    try {
      await caller.products.update({ id: UUID, name: "New Name" });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });
});
