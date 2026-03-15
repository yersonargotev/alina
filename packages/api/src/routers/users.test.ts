import { beforeEach, describe, expect, it, mock } from "bun:test";
import { TRPCError } from "@trpc/server";

// ── Mock state ──────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};

const mockDb = {
  query: {
    user: {
      findMany: mock(async () => mockQueryResults.userMany ?? []),
      findFirst: mock(async () => mockQueryResults.userFirst ?? null),
    },
  },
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
  user: {
    id: "user.id",
    name: "user.name",
    email: "user.email",
    role: "user.role",
    createdAt: "user.createdAt",
  },
  storeTable: { id: "storeTable.id" },
  order: { id: "order.id" },
  orderItem: { id: "orderItem.id" },
  product: { id: "product.id" },
  category: { id: "category.id" },
}));

const { usersRouter } = await import("./users");
const { t } = await import("../index");

// ── Helpers ──────────────────────────────────────────────────────────────

const createCaller = (role: string, userId = "user-1") => {
  return t.createCallerFactory(t.router({ users: usersRouter }))({
    session: {
      user: { id: userId, role },
      session: { id: "sess-1" } as never,
    },
  } as never);
};

beforeEach(() => {
  mockQueryResults = {};
});

// ── Tests ────────────────────────────────────────────────────────────────

describe("users.list", () => {
  it("returns users with correct fields as admin", async () => {
    mockQueryResults.userMany = [
      {
        id: "u1",
        name: "Ana",
        email: "ana@test.com",
        role: "admin",
        createdAt: new Date(),
      },
      {
        id: "u2",
        name: "Carlos",
        email: "carlos@test.com",
        role: "mesera",
        createdAt: new Date(),
      },
    ];

    const caller = createCaller("admin");
    const result = await caller.users.list();
    expect(result).toBeArray();
    expect(result.length).toBe(2);
    expect(result[0]).toHaveProperty("id");
    expect(result[0]).toHaveProperty("name");
    expect(result[0]).toHaveProperty("email");
    expect(result[0]).toHaveProperty("role");
    expect(result[0]).toHaveProperty("createdAt");
  });

  it("rejects non-admin listing users", async () => {
    for (const role of ["mesera", "cocina", "caja"]) {
      const caller = createCaller(role);
      try {
        await caller.users.list();
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    }
  });
});

describe("users.updateRole", () => {
  it("updates role with valid role as admin", async () => {
    mockQueryResults.userFirst = {
      id: "u2",
      name: "Carlos",
      role: "mesera",
    };
    mockQueryResults.updateReturning = [
      { id: "u2", name: "Carlos", role: "cocina" },
    ];

    const caller = createCaller("admin", "user-1");
    const result = await caller.users.updateRole({
      userId: "u2",
      role: "cocina",
    });
    expect(result).toBeDefined();
    expect(result.role).toBe("cocina");
  });

  it("rejects invalid role", async () => {
    const caller = createCaller("admin");
    try {
      await caller.users.updateRole({
        userId: "u2",
        role: "invalid-role" as "admin",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects changing own role", async () => {
    const caller = createCaller("admin", "user-1");
    try {
      await caller.users.updateRole({ userId: "user-1", role: "mesera" });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("propio rol");
    }
  });

  it("rejects when user not found", async () => {
    mockQueryResults.userFirst = null;

    const caller = createCaller("admin", "user-1");
    try {
      await caller.users.updateRole({
        userId: "nonexistent",
        role: "cocina",
      });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("NOT_FOUND");
    }
  });

  it("rejects non-admin updating roles", async () => {
    for (const role of ["mesera", "cocina", "caja"]) {
      const caller = createCaller(role);
      try {
        await caller.users.updateRole({ userId: "u2", role: "admin" });
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    }
  });
});
