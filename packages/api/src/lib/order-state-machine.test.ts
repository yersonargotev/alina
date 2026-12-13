import { describe, expect, it } from "bun:test";

import { TRPCError } from "@trpc/server";

import type { DeriveInput } from "./order-state-machine";
import {
  canCancel,
  canEditOrder,
  canOrderBePaid,
  deriveOrderStatus,
  isItemReadyForDelivery,
  validateItemDeliveryTransition,
  validateItemPreparationTransition,
} from "./order-state-machine";

const kitchen = (
  prep: DeriveInput["preparationStatus"],
  delivery: DeriveInput["deliveryStatus"] = "pending"
): DeriveInput => ({
  fulfillmentMode: "kitchen_required",
  preparationStatus: prep,
  deliveryStatus: delivery,
});

const rts = (
  delivery: DeriveInput["deliveryStatus"] = "pending"
): DeriveInput => ({
  fulfillmentMode: "ready_to_serve",
  preparationStatus: "ready",
  deliveryStatus: delivery,
});

describe("deriveOrderStatus", () => {
  it("returns pending for empty items", () => {
    expect(deriveOrderStatus([])).toBe("pending");
  });

  it("returns pending when all kitchen items are pending", () => {
    expect(deriveOrderStatus([kitchen("pending"), kitchen("pending")])).toBe(
      "pending"
    );
  });

  it("returns in_progress when one kitchen item is preparing", () => {
    expect(deriveOrderStatus([kitchen("preparing"), kitchen("pending")])).toBe(
      "in_progress"
    );
  });

  it("returns ready when all kitchen items are ready", () => {
    expect(deriveOrderStatus([kitchen("ready"), kitchen("ready")])).toBe(
      "ready"
    );
  });

  it("returns ready for a single ready_to_serve item", () => {
    expect(deriveOrderStatus([rts()])).toBe("ready");
  });

  it("returns partially_ready for mixed rts ready + kitchen pending", () => {
    expect(deriveOrderStatus([rts(), kitchen("pending")])).toBe(
      "partially_ready"
    );
  });

  it("returns ready for mixed rts ready + kitchen ready", () => {
    expect(deriveOrderStatus([rts(), kitchen("ready")])).toBe("ready");
  });

  it("returns delivered when all items are delivered", () => {
    expect(
      deriveOrderStatus([kitchen("ready", "delivered"), rts("delivered")])
    ).toBe("delivered");
  });

  it("returns partially_delivered when some delivered, some pending delivery", () => {
    expect(
      deriveOrderStatus([kitchen("ready", "delivered"), kitchen("ready")])
    ).toBe("partially_delivered");
  });

  it("returns partially_ready when one kitchen preparing + one rts ready", () => {
    expect(deriveOrderStatus([kitchen("preparing"), rts()])).toBe(
      "partially_ready"
    );
  });
});

describe("isItemReadyForDelivery", () => {
  it("returns true for kitchen item with prep ready", () => {
    expect(isItemReadyForDelivery(kitchen("ready"))).toBe(true);
  });

  it("returns false for kitchen item with prep pending", () => {
    expect(isItemReadyForDelivery(kitchen("pending"))).toBe(false);
  });

  it("returns false for kitchen item with prep preparing", () => {
    expect(isItemReadyForDelivery(kitchen("preparing"))).toBe(false);
  });

  it("returns true for ready_to_serve item", () => {
    expect(isItemReadyForDelivery(rts())).toBe(true);
  });
});

describe("canOrderBePaid", () => {
  it("returns true when all items delivered", () => {
    expect(
      canOrderBePaid([kitchen("ready", "delivered"), rts("delivered")])
    ).toBe(true);
  });

  it("returns false when some items not delivered", () => {
    expect(canOrderBePaid([kitchen("ready", "delivered"), rts()])).toBe(false);
  });

  it("returns true for empty items", () => {
    expect(canOrderBePaid([])).toBe(true);
  });
});

describe("validateItemPreparationTransition", () => {
  it("allows pending → preparing for cocina (kitchen_required)", () => {
    expect(() =>
      validateItemPreparationTransition(
        "pending",
        "preparing",
        "kitchen_required",
        "cocina"
      )
    ).not.toThrow();
  });

  it("allows preparing → ready for cocina (kitchen_required)", () => {
    expect(() =>
      validateItemPreparationTransition(
        "preparing",
        "ready",
        "kitchen_required",
        "cocina"
      )
    ).not.toThrow();
  });

  it("allows pending → preparing for admin (kitchen_required)", () => {
    expect(() =>
      validateItemPreparationTransition(
        "pending",
        "preparing",
        "kitchen_required",
        "admin"
      )
    ).not.toThrow();
  });

  it("rejects pending → ready (skip) for kitchen_required", () => {
    try {
      validateItemPreparationTransition(
        "pending",
        "ready",
        "kitchen_required",
        "cocina"
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects all prep transitions for ready_to_serve", () => {
    try {
      validateItemPreparationTransition(
        "pending",
        "preparing",
        "ready_to_serve",
        "admin"
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
      expect((error as TRPCError).message).toContain("ready_to_serve");
    }
  });

  it("rejects mesera role for kitchen_required prep transitions", () => {
    try {
      validateItemPreparationTransition(
        "pending",
        "preparing",
        "kitchen_required",
        "mesera"
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects caja role for kitchen_required prep transitions", () => {
    try {
      validateItemPreparationTransition(
        "pending",
        "preparing",
        "kitchen_required",
        "caja"
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("validateItemDeliveryTransition", () => {
  it("allows pending → delivered when prep ready, mesera", () => {
    expect(() =>
      validateItemDeliveryTransition("pending", "delivered", "ready", "mesera")
    ).not.toThrow();
  });

  it("allows pending → delivered when prep ready, admin", () => {
    expect(() =>
      validateItemDeliveryTransition("pending", "delivered", "ready", "admin")
    ).not.toThrow();
  });

  it("rejects pending → delivered when prep pending", () => {
    try {
      validateItemDeliveryTransition(
        "pending",
        "delivered",
        "pending",
        "mesera"
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects pending → delivered when prep preparing", () => {
    try {
      validateItemDeliveryTransition(
        "pending",
        "delivered",
        "preparing",
        "mesera"
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("allows delivered → pending (undo) for mesera", () => {
    expect(() =>
      validateItemDeliveryTransition("delivered", "pending", "ready", "mesera")
    ).not.toThrow();
  });

  it("allows delivered → pending (undo) for admin", () => {
    expect(() =>
      validateItemDeliveryTransition("delivered", "pending", "ready", "admin")
    ).not.toThrow();
  });

  it("rejects pending → delivered for cocina", () => {
    try {
      validateItemDeliveryTransition("pending", "delivered", "ready", "cocina");
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects pending → delivered for caja", () => {
    try {
      validateItemDeliveryTransition("pending", "delivered", "ready", "caja");
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("rejects pending → delivered for caja when cajaCanManageOrders=false (explicit)", () => {
    try {
      validateItemDeliveryTransition(
        "pending",
        "delivered",
        "ready",
        "caja",
        false
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });

  it("allows pending → delivered for caja when cajaCanManageOrders=true", () => {
    expect(() =>
      validateItemDeliveryTransition(
        "pending",
        "delivered",
        "ready",
        "caja",
        true
      )
    ).not.toThrow();
  });

  it("allows delivered → pending (undo) for caja when cajaCanManageOrders=true", () => {
    expect(() =>
      validateItemDeliveryTransition(
        "delivered",
        "pending",
        "ready",
        "caja",
        true
      )
    ).not.toThrow();
  });

  it("rejects delivered → pending (undo) for caja when cajaCanManageOrders=false", () => {
    try {
      validateItemDeliveryTransition(
        "delivered",
        "pending",
        "ready",
        "caja",
        false
      );
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe("FORBIDDEN");
    }
  });
});

describe("canEditOrder", () => {
  it("returns true for pending", () => {
    expect(canEditOrder("pending")).toBe(true);
  });

  it("returns true for in_progress", () => {
    expect(canEditOrder("in_progress")).toBe(true);
  });

  it("returns true for ready", () => {
    expect(canEditOrder("ready")).toBe(true);
  });

  it("returns true for partially_ready", () => {
    expect(canEditOrder("partially_ready")).toBe(true);
  });

  it("returns true for partially_delivered", () => {
    expect(canEditOrder("partially_delivered")).toBe(true);
  });

  it("returns false for delivered", () => {
    expect(canEditOrder("delivered")).toBe(false);
  });

  it("returns false for paid", () => {
    expect(canEditOrder("paid")).toBe(false);
  });

  it("returns false for cancelled", () => {
    expect(canEditOrder("cancelled")).toBe(false);
  });
});

describe("canCancel", () => {
  it("returns true for pending, mesera", () => {
    expect(canCancel("pending", "mesera")).toBe(true);
  });

  it("returns true for pending, admin", () => {
    expect(canCancel("pending", "admin")).toBe(true);
  });

  it("returns true for in_progress, admin", () => {
    expect(canCancel("in_progress", "admin")).toBe(true);
  });

  it("returns false for in_progress, mesera", () => {
    expect(canCancel("in_progress", "mesera")).toBe(false);
  });

  it("returns true for partially_ready, admin", () => {
    expect(canCancel("partially_ready", "admin")).toBe(true);
  });

  it("returns true for partially_ready, mesera", () => {
    expect(canCancel("partially_ready", "mesera")).toBe(true);
  });

  it("returns false for delivered, admin", () => {
    expect(canCancel("delivered", "admin")).toBe(false);
  });

  it("returns false for paid, admin", () => {
    expect(canCancel("paid", "admin")).toBe(false);
  });
});
