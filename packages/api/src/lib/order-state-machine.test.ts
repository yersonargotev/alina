import { describe, expect, it } from "bun:test";
import { TRPCError } from "@trpc/server";

import {
  canCancel,
  canEditOrder,
  ORDER_TRANSITIONS,
  validateItemTransition,
  validateOrderTransition,
} from "./order-state-machine";

describe("validateOrderTransition", () => {
  describe("valid transitions", () => {
    it("allows pending -> in_progress for cocina", () => {
      expect(() =>
        validateOrderTransition("pending", "in_progress", "cocina")
      ).not.toThrow();
    });

    it("allows pending -> in_progress for admin", () => {
      expect(() =>
        validateOrderTransition("pending", "in_progress", "admin")
      ).not.toThrow();
    });

    it("allows in_progress -> ready for cocina", () => {
      expect(() =>
        validateOrderTransition("in_progress", "ready", "cocina")
      ).not.toThrow();
    });

    it("allows in_progress -> ready for admin", () => {
      expect(() =>
        validateOrderTransition("in_progress", "ready", "admin")
      ).not.toThrow();
    });

    it("allows ready -> delivered for mesera", () => {
      expect(() =>
        validateOrderTransition("ready", "delivered", "mesera")
      ).not.toThrow();
    });

    it("allows ready -> delivered for admin", () => {
      expect(() =>
        validateOrderTransition("ready", "delivered", "admin")
      ).not.toThrow();
    });

    it("allows delivered -> paid for caja", () => {
      expect(() =>
        validateOrderTransition("delivered", "paid", "caja")
      ).not.toThrow();
    });

    it("allows delivered -> paid for admin", () => {
      expect(() =>
        validateOrderTransition("delivered", "paid", "admin")
      ).not.toThrow();
    });

    it("allows pending -> cancelled for mesera", () => {
      expect(() =>
        validateOrderTransition("pending", "cancelled", "mesera")
      ).not.toThrow();
    });

    it("allows pending -> cancelled for admin", () => {
      expect(() =>
        validateOrderTransition("pending", "cancelled", "admin")
      ).not.toThrow();
    });

    it("allows in_progress -> cancelled for admin only", () => {
      expect(() =>
        validateOrderTransition("in_progress", "cancelled", "admin")
      ).not.toThrow();
    });
  });

  describe("invalid transitions (BAD_REQUEST)", () => {
    it("rejects pending -> ready (skipping in_progress)", () => {
      try {
        validateOrderTransition("pending", "ready", "admin");
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
      }
    });

    it("rejects pending -> delivered", () => {
      expect(() =>
        validateOrderTransition("pending", "delivered", "admin")
      ).toThrow("Transición inválida");
    });

    it("rejects pending -> paid", () => {
      expect(() => validateOrderTransition("pending", "paid", "admin")).toThrow(
        "Transición inválida"
      );
    });

    it("rejects paid -> any state", () => {
      for (const target of [
        "pending",
        "in_progress",
        "ready",
        "delivered",
        "cancelled",
      ] as const) {
        expect(() => validateOrderTransition("paid", target, "admin")).toThrow(
          "Transición inválida"
        );
      }
    });

    it("rejects cancelled -> any state", () => {
      for (const target of [
        "pending",
        "in_progress",
        "ready",
        "delivered",
        "paid",
      ] as const) {
        expect(() =>
          validateOrderTransition("cancelled", target, "admin")
        ).toThrow("Transición inválida");
      }
    });

    it("allows ready -> in_progress (edit order)", () => {
      expect(() =>
        validateOrderTransition("ready", "in_progress", "admin")
      ).not.toThrow();
      expect(() =>
        validateOrderTransition("ready", "in_progress", "mesera")
      ).not.toThrow();
    });

    it("rejects ready -> in_progress for unauthorized roles", () => {
      expect(() =>
        validateOrderTransition("ready", "in_progress", "cocina")
      ).toThrow();
      expect(() =>
        validateOrderTransition("ready", "in_progress", "caja")
      ).toThrow();
    });

    it("rejects delivered -> ready (backwards)", () => {
      expect(() =>
        validateOrderTransition("delivered", "ready", "admin")
      ).toThrow("Transición inválida");
    });

    it("rejects in_progress -> pending (backwards)", () => {
      expect(() =>
        validateOrderTransition("in_progress", "pending", "admin")
      ).toThrow("Transición inválida");
    });
  });

  describe("role-based cancellation rules", () => {
    it("allows mesera to cancel pending orders", () => {
      expect(() =>
        validateOrderTransition("pending", "cancelled", "mesera")
      ).not.toThrow();
    });

    it("rejects mesera cancelling in_progress orders (FORBIDDEN)", () => {
      try {
        validateOrderTransition("in_progress", "cancelled", "mesera");
        expect(true).toBe(false);
      } catch (error) {
        expect(error).toBeInstanceOf(TRPCError);
        expect((error as TRPCError).code).toBe("FORBIDDEN");
      }
    });

    it("allows admin to cancel in_progress orders", () => {
      expect(() =>
        validateOrderTransition("in_progress", "cancelled", "admin")
      ).not.toThrow();
    });

    it("rejects cocina cancelling any orders", () => {
      expect(() =>
        validateOrderTransition("pending", "cancelled", "cocina")
      ).toThrow("no puede realizar la transición");

      expect(() =>
        validateOrderTransition("in_progress", "cancelled", "cocina")
      ).toThrow("no puede realizar la transición");
    });

    it("rejects caja cancelling any orders", () => {
      expect(() =>
        validateOrderTransition("pending", "cancelled", "caja")
      ).toThrow("no puede realizar la transición");
    });
  });

  describe("role-based transition restrictions", () => {
    it("rejects mesera transitioning pending -> in_progress", () => {
      expect(() =>
        validateOrderTransition("pending", "in_progress", "mesera")
      ).toThrow("no puede realizar la transición");
    });

    it("rejects caja marking as delivered", () => {
      expect(() =>
        validateOrderTransition("ready", "delivered", "caja")
      ).toThrow("no puede realizar la transición");
    });

    it("rejects mesera processing payment", () => {
      expect(() =>
        validateOrderTransition("delivered", "paid", "mesera")
      ).toThrow("no puede realizar la transición");
    });

    it("rejects cocina marking as delivered", () => {
      expect(() =>
        validateOrderTransition("ready", "delivered", "cocina")
      ).toThrow("no puede realizar la transición");
    });
  });
});

describe("validateItemTransition", () => {
  describe("valid transitions", () => {
    it("allows pending -> preparing for cocina", () => {
      expect(() =>
        validateItemTransition("pending", "preparing", "cocina")
      ).not.toThrow();
    });

    it("allows pending -> preparing for admin", () => {
      expect(() =>
        validateItemTransition("pending", "preparing", "admin")
      ).not.toThrow();
    });

    it("allows preparing -> ready for cocina", () => {
      expect(() =>
        validateItemTransition("preparing", "ready", "cocina")
      ).not.toThrow();
    });

    it("allows preparing -> ready for admin", () => {
      expect(() =>
        validateItemTransition("preparing", "ready", "admin")
      ).not.toThrow();
    });
  });

  describe("invalid transitions", () => {
    it("rejects pending -> ready (skipping preparing)", () => {
      expect(() =>
        validateItemTransition("pending", "ready", "cocina")
      ).toThrow("Transición de ítem inválida");
    });

    it("rejects ready -> pending (backwards)", () => {
      expect(() => validateItemTransition("ready", "pending", "admin")).toThrow(
        "Transición de ítem inválida"
      );
    });

    it("rejects ready -> preparing (backwards)", () => {
      expect(() =>
        validateItemTransition("ready", "preparing", "admin")
      ).toThrow("Transición de ítem inválida");
    });

    it("rejects preparing -> pending (backwards)", () => {
      expect(() =>
        validateItemTransition("preparing", "pending", "admin")
      ).toThrow("Transición de ítem inválida");
    });
  });

  describe("role restrictions", () => {
    it("rejects mesera changing item status", () => {
      expect(() =>
        validateItemTransition("pending", "preparing", "mesera")
      ).toThrow("no puede realizar la transición de ítem");
    });

    it("rejects caja changing item status", () => {
      expect(() =>
        validateItemTransition("pending", "preparing", "caja")
      ).toThrow("no puede realizar la transición de ítem");
    });
  });
});

describe("canCancel", () => {
  it("returns true for mesera cancelling pending order", () => {
    expect(canCancel("pending", "mesera")).toBe(true);
  });

  it("returns true for admin cancelling pending order", () => {
    expect(canCancel("pending", "admin")).toBe(true);
  });

  it("returns true for admin cancelling in_progress order", () => {
    expect(canCancel("in_progress", "admin")).toBe(true);
  });

  it("returns false for mesera cancelling in_progress order", () => {
    expect(canCancel("in_progress", "mesera")).toBe(false);
  });

  it("returns false for cocina cancelling any order", () => {
    expect(canCancel("pending", "cocina")).toBe(false);
    expect(canCancel("in_progress", "cocina")).toBe(false);
  });

  it("returns false for caja cancelling any order", () => {
    expect(canCancel("pending", "caja")).toBe(false);
    expect(canCancel("in_progress", "caja")).toBe(false);
  });

  it("returns false for cancelling delivered orders", () => {
    expect(canCancel("delivered", "admin")).toBe(false);
  });

  it("returns false for cancelling paid orders", () => {
    expect(canCancel("paid", "admin")).toBe(false);
  });

  it("returns false for cancelling already-cancelled orders", () => {
    expect(canCancel("cancelled", "admin")).toBe(false);
  });

  it("returns false for ready orders (no cancel transition)", () => {
    expect(canCancel("ready", "admin")).toBe(false);
  });
});

// ── Task 5.1: canEditOrder ────────────────────────────────────────────────

describe("canEditOrder", () => {
  it("returns true for pending orders", () => {
    expect(canEditOrder("pending")).toBe(true);
  });

  it("returns true for in_progress orders", () => {
    expect(canEditOrder("in_progress")).toBe(true);
  });

  it("returns true for ready orders", () => {
    expect(canEditOrder("ready")).toBe(true);
  });

  it("returns false for delivered orders", () => {
    expect(canEditOrder("delivered")).toBe(false);
  });

  it("returns false for paid orders", () => {
    expect(canEditOrder("paid")).toBe(false);
  });

  it("returns false for cancelled orders", () => {
    expect(canEditOrder("cancelled")).toBe(false);
  });
});

// ── Task 5.2: ORDER_TRANSITIONS — ready → in_progress ────────────────────

describe("ORDER_TRANSITIONS ready → in_progress", () => {
  it("contains ready → in_progress transition", () => {
    expect(ORDER_TRANSITIONS.ready).toBeDefined();
    expect(ORDER_TRANSITIONS.ready.in_progress).toBeDefined();
  });

  it("allows admin to perform ready → in_progress", () => {
    const roles = ORDER_TRANSITIONS.ready.in_progress ?? [];
    expect(roles).toContain("admin");
  });

  it("allows mesera to perform ready → in_progress", () => {
    const roles = ORDER_TRANSITIONS.ready.in_progress ?? [];
    expect(roles).toContain("mesera");
  });

  it("does not allow cocina to perform ready → in_progress", () => {
    const roles = ORDER_TRANSITIONS.ready.in_progress ?? [];
    expect(roles).not.toContain("cocina");
  });

  it("does not allow caja to perform ready → in_progress", () => {
    const roles = ORDER_TRANSITIONS.ready.in_progress ?? [];
    expect(roles).not.toContain("caja");
  });
});
