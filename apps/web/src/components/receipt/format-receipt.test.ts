import { describe, expect, it } from "bun:test";

import {
  formatReceiptDateTime,
  itemLineTotal,
  paymentMethodLabel,
  shortOrderId,
} from "./format-receipt";

describe("shortOrderId", () => {
  it("returns the first 8 characters of a UUID", () => {
    expect(shortOrderId("550e8400-e29b-41d4-a716-446655440000")).toBe(
      "550E8400"
    );
  });

  it("uppercases the result for visibility", () => {
    expect(shortOrderId("abcdef12-3456-7890-abcd-ef1234567890")).toBe(
      "ABCDEF12"
    );
  });

  it("returns the full id when it is shorter than 8 chars", () => {
    expect(shortOrderId("abc")).toBe("ABC");
  });
});

describe("formatReceiptDateTime", () => {
  it("formats a Date as dd/mm/yyyy HH:MM", () => {
    const date = new Date(2026, 4, 14, 14, 32);
    expect(formatReceiptDateTime(date)).toBe("14/05/2026 14:32");
  });

  it("pads single digit components with zeros", () => {
    const date = new Date(2026, 0, 3, 9, 5);
    expect(formatReceiptDateTime(date)).toBe("03/01/2026 09:05");
  });

  it("accepts ISO string input", () => {
    expect(formatReceiptDateTime("2026-05-14T14:32:00")).toBe(
      "14/05/2026 14:32"
    );
  });
});

describe("paymentMethodLabel", () => {
  it("maps efectivo to Efectivo", () => {
    expect(paymentMethodLabel("efectivo")).toBe("Efectivo");
  });

  it("maps tarjeta to Tarjeta", () => {
    expect(paymentMethodLabel("tarjeta")).toBe("Tarjeta");
  });

  it("maps transferencia to Transferencia", () => {
    expect(paymentMethodLabel("transferencia")).toBe("Transferencia");
  });

  it("falls back to a generic label for unknown methods", () => {
    expect(paymentMethodLabel(null)).toBe("—");
    expect(paymentMethodLabel("other")).toBe("Other");
  });
});

describe("itemLineTotal", () => {
  it("returns quantity * unitPrice when there are no modifiers", () => {
    expect(itemLineTotal({ quantity: 2, unitPrice: 500, modifiers: [] })).toBe(
      1000
    );
  });

  it("uses the agreed unit price with multiple included options", () => {
    expect(
      itemLineTotal({
        quantity: 2,
        unitPrice: 500,
        modifiers: [{ priceDelta: 100 }, { priceDelta: 50 }],
      })
    ).toBe(1000);
  });

  it("does not subtract an included discount again", () => {
    expect(
      itemLineTotal({
        quantity: 1,
        unitPrice: 1000,
        modifiers: [{ priceDelta: -200 }],
      })
    ).toBe(1000);
  });
});

it("keeps a zero agreed unit price with included free options", () => {
  expect(
    itemLineTotal({
      quantity: 3,
      unitPrice: 0,
      modifiers: [{ priceDelta: 0 }],
    })
  ).toBe(0);
});
