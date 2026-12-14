import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

// ── Mock state ──────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};

const mockDb = {
  query: {
    user: {
      findMany: mock(() => Promise.resolve(mockQueryResults.userMany ?? [])),
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.userFirst ?? null)
      ),
    },
  },
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

mock.module("@alina/db", () => ({ db: mockDb }));

mock.module("@alina/db/schema", () => ({
  user: {
    id: "user.id",
    name: "user.name",
    email: "user.email",
    role: "user.role",
    createdAt: "user.createdAt",
    banned: "user.banned",
    banReason: "user.banReason",
    banExpires: "user.banExpires",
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

const createCaller = (role: string, userId = "user-1") =>
  t.createCallerFactory(t.router({ users: usersRouter }))({
    session: {
      user: { id: userId, role },
      session: { id: "sess-1" } as never,
    },
  } as never);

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
        banned: false,
        banReason: null,
        banExpires: null,
      },
      {
        id: "u2",
        name: "Carlos",
        email: "carlos@test.com",
        role: "mesera",
        createdAt: new Date(),
        banned: false,
        banReason: null,
        banExpires: null,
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
    expect(result[0]).toHaveProperty("banned");
    expect(result[0]).toHaveProperty("banReason");
    expect(result[0]).toHaveProperty("banExpires");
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
