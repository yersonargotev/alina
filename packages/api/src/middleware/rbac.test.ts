import { describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

const { t } = await import("../index");
const { createRoleProcedure } = await import("./rbac");

/**
 * Helper to create a caller for a router that uses createRoleProcedure,
 * with a given user role in the session context.
 */
const createTestRouter = (
  allowedRoles: ("admin" | "mesera" | "cocina" | "caja")[]
) => {
  const procedure = createRoleProcedure(allowedRoles);
  const testRouter = t.router({
    testAction: procedure.query(() => "ok"),
  });
  return testRouter;
};

const createCaller = (
  routerInstance: ReturnType<typeof createTestRouter>,
  role: string | undefined
) =>
  t.createCallerFactory(routerInstance)({
    session: role
      ? {
          user: { id: "user-1", role },
          session: { id: "sess-1" } as never,
        }
      : null,
  } as never);

describe("createRoleProcedure", () => {
  describe("admin-only procedure", () => {
    const router = createTestRouter(["admin"]);

    it("allows admin access", async () => {
      const caller = createCaller(router, "admin");
      const result = await caller.testAction();
      expect(result).toBe("ok");
    });

    it("rejects mesera access", async () => {
      const caller = createCaller(router, "mesera");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("rejects cocina access", async () => {
      const caller = createCaller(router, "cocina");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("rejects caja access", async () => {
      const caller = createCaller(router, "caja");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });
  });

  describe("mesera procedure (admin + mesera)", () => {
    const router = createTestRouter(["admin", "mesera"]);

    it("allows admin access", async () => {
      const caller = createCaller(router, "admin");
      const result = await caller.testAction();
      expect(result).toBe("ok");
    });

    it("allows mesera access", async () => {
      const caller = createCaller(router, "mesera");
      const result = await caller.testAction();
      expect(result).toBe("ok");
    });

    it("rejects cocina access", async () => {
      const caller = createCaller(router, "cocina");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("rejects caja access", async () => {
      const caller = createCaller(router, "caja");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });
  });

  describe("cocina procedure (admin + cocina)", () => {
    const router = createTestRouter(["admin", "cocina"]);

    it("allows admin access", async () => {
      const caller = createCaller(router, "admin");
      expect(await caller.testAction()).toBe("ok");
    });

    it("allows cocina access", async () => {
      const caller = createCaller(router, "cocina");
      expect(await caller.testAction()).toBe("ok");
    });

    it("rejects mesera access", async () => {
      const caller = createCaller(router, "mesera");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });
  });

  describe("caja procedure (admin + caja)", () => {
    const router = createTestRouter(["admin", "caja"]);

    it("allows admin access", async () => {
      const caller = createCaller(router, "admin");
      expect(await caller.testAction()).toBe("ok");
    });

    it("allows caja access", async () => {
      const caller = createCaller(router, "caja");
      expect(await caller.testAction()).toBe("ok");
    });

    it("rejects cocina access", async () => {
      const caller = createCaller(router, "cocina");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });
  });

  describe("anyRole procedure (all roles)", () => {
    const router = createTestRouter(["admin", "mesera", "cocina", "caja"]);

    it("allows admin access", async () => {
      expect(await createCaller(router, "admin").testAction()).toBe("ok");
    });

    it("allows mesera access", async () => {
      expect(await createCaller(router, "mesera").testAction()).toBe("ok");
    });

    it("allows cocina access", async () => {
      expect(await createCaller(router, "cocina").testAction()).toBe("ok");
    });

    it("allows caja access", async () => {
      expect(await createCaller(router, "caja").testAction()).toBe("ok");
    });
  });

  describe("unauthenticated access", () => {
    const router = createTestRouter(["admin"]);

    it("rejects unauthenticated users (no session)", async () => {
      const caller = createCaller(router, undefined);
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("UNAUTHORIZED");
      }
    });
  });

  describe("error messages", () => {
    const router = createTestRouter(["admin"]);

    it("includes required roles in error message", async () => {
      const caller = createCaller(router, "mesera");
      try {
        await caller.testAction();
        expect(true).toBe(false);
      } catch (error) {
        expect((error as TRPCError).message).toContain("admin");
        expect((error as TRPCError).message).toContain("Requiere");
      }
    });
  });
});
