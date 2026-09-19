import { describe, expect, it } from "bun:test";

import {
  describeDifference,
  orderTotal,
  summarizeShiftPayments,
} from "./cash-shift";

const order = (overrides: Partial<Parameters<typeof orderTotal>[0]> = {}) => ({
  paymentMethod: "efectivo",
  totalAmount: 10_000,
  items: [],
  ...overrides,
});

describe("orderTotal", () => {
  it("prefiere totalAmount cuando existe", () => {
    expect(
      orderTotal(
        order({ totalAmount: 12_345, items: [{ unitPrice: 100, quantity: 1 }] })
      )
    ).toBe(12_345);
  });

  it("suma ítems cuando totalAmount es nulo", () => {
    expect(
      orderTotal(
        order({
          totalAmount: null,
          items: [
            { unitPrice: 1500, quantity: 2 },
            { unitPrice: 500, quantity: 1 },
          ],
        })
      )
    ).toBe(3500);
  });
});

describe("summarizeShiftPayments", () => {
  it("agrupa ventas por método de pago en centavos", () => {
    const summary = summarizeShiftPayments(
      [
        order({ paymentMethod: "efectivo", totalAmount: 5000 }),
        order({ paymentMethod: "tarjeta", totalAmount: 8000 }),
        order({ paymentMethod: "transferencia", totalAmount: 3000 }),
        order({ paymentMethod: "efectivo", totalAmount: 2000 }),
      ],
      10_000
    );

    expect(summary.orderCount).toBe(4);
    expect(summary.cashSales).toBe(7000);
    expect(summary.cardSales).toBe(8000);
    expect(summary.transferSales).toBe(3000);
    expect(summary.otherSales).toBe(0);
    expect(summary.totalSales).toBe(18_000);
    expect(summary.expectedCash).toBe(17_000);
  });

  it("manda métodos desconocidos a otherSales sin afectar el esperado", () => {
    const summary = summarizeShiftPayments(
      [order({ paymentMethod: "vales", totalAmount: 4000 })],
      0
    );

    expect(summary.otherSales).toBe(4000);
    expect(summary.cashSales).toBe(0);
    expect(summary.expectedCash).toBe(0);
    expect(summary.totalSales).toBe(4000);
  });

  it("suma cobros de encargo al efectivo sin contarlos como órdenes de mesa", () => {
    const summary = summarizeShiftPayments(
      [order({ paymentMethod: "efectivo", totalAmount: 5000 })],
      10_000,
      [
        { paymentMethod: "efectivo", amount: 3000 },
        { paymentMethod: "tarjeta", amount: 1500 },
      ]
    );

    expect(summary.orderCount).toBe(1);
    expect(summary.cashSales).toBe(8000);
    expect(summary.cardSales).toBe(1500);
    expect(summary.expectedCash).toBe(18_000);
    expect(summary.totalSales).toBe(9500);
  });

  it("resta devoluciones de encargo del efectivo del turno", () => {
    const summary = summarizeShiftPayments(
      [order({ paymentMethod: "efectivo", totalAmount: 5000 })],
      10_000,
      [
        { paymentMethod: "efectivo", amount: 4000, kind: "payment" },
        { paymentMethod: "efectivo", amount: 1500, kind: "refund" },
      ]
    );

    expect(summary.orderCount).toBe(1);
    expect(summary.cashSales).toBe(7500);
    expect(summary.expectedCash).toBe(17_500);
    expect(summary.totalSales).toBe(7500);
  });
});

describe("describeDifference", () => {
  it("detecta exacto, sobrante y faltante", () => {
    expect(describeDifference(17_000, 17_000)).toEqual({
      difference: 0,
      kind: "exact",
    });
    expect(describeDifference(18_000, 17_000)).toEqual({
      difference: 1000,
      kind: "surplus",
    });
    expect(describeDifference(15_500, 17_000)).toEqual({
      difference: -1500,
      kind: "shortage",
    });
  });
});
