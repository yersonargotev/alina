import { describe, expect, it } from "bun:test";
import {
  canCancel,
  validateItemTransition,
  validateOrderTransition,
} from "./order-state-machine";

describe("validateOrderTransition", () => {
  it("allows pending → in_progress for cocina", () => {
    expect(() =>
      validateOrderTransition("pending", "in_progress", "cocina")
    ).not.toThrow();
  });

  it("allows ready → delivered for mesera", () => {
    expect(() =>
      validateOrderTransition("ready", "delivered", "mesera")
    ).not.toThrow();
  });

  it("allows delivered → paid for caja", () => {
    expect(() =>
      validateOrderTransition("delivered", "paid", "caja")
    ).not.toThrow();
  });

  it("throws on invalid transition pending → delivered", () => {
    expect(() =>
      validateOrderTransition("pending", "delivered", "admin")
    ).toThrow("Transición inválida");
  });

  it("throws when role is not authorized", () => {
    expect(() =>
      validateOrderTransition("ready", "delivered", "cocina")
    ).toThrow("no puede realizar la transición");
  });
});

describe("validateItemTransition", () => {
  it("allows pending → preparing for cocina", () => {
    expect(() =>
      validateItemTransition("pending", "preparing", "cocina")
    ).not.toThrow();
  });

  it("allows preparing → ready for admin", () => {
    expect(() =>
      validateItemTransition("preparing", "ready", "admin")
    ).not.toThrow();
  });

  it("throws on invalid transition pending → ready", () => {
    expect(() => validateItemTransition("pending", "ready", "cocina")).toThrow(
      "Transición de ítem inválida"
    );
  });
});

describe("canCancel", () => {
  it("returns true for pending order as mesera", () => {
    expect(canCancel("pending", "mesera")).toBe(true);
  });

  it("returns true for in_progress order as admin", () => {
    expect(canCancel("in_progress", "admin")).toBe(true);
  });

  it("returns false for in_progress order as mesera", () => {
    expect(canCancel("in_progress", "mesera")).toBe(false);
  });

  it("returns false for delivered order", () => {
    expect(canCancel("delivered", "admin")).toBe(false);
  });
});
