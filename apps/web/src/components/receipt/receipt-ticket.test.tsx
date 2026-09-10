import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { JSDOM } from "jsdom";

import type { ReceiptOrder, ReceiptSettings } from "./receipt-ticket";
import { ReceiptTicket } from "./receipt-ticket";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Node = dom.window.Node;
g.navigator = dom.window.navigator;

afterEach(() => {
  cleanup();
});

const baseOrder: ReceiptOrder = {
  cashier: { name: "María" },
  createdAt: new Date(2026, 4, 14, 14, 32),
  id: "550e8400-e29b-41d4-a716-446655440000",
  items: [
    {
      id: "i1",
      modifiers: [],
      product: { name: "Empanadas" },
      quantity: 2,
      unitPrice: 1000,
    },
  ],
  paymentMethod: "efectivo",
  table: { label: null, number: 5 },
  totalAmount: null,
  waitress: { name: "Juan" },
};

const fullSettings: ReceiptSettings = {
  address: "Av. Siempre Viva 742",
  businessName: "Restaurante Alina",
  footer: "¡Gracias por su compra!",
  phone: "11-1234-5678",
};

describe("ReceiptTicket", () => {
  it("renders business info from settings", () => {
    const { getByText } = render(
      <ReceiptTicket order={baseOrder} settings={fullSettings} />
    );

    expect(getByText("Restaurante Alina")).toBeTruthy();
    expect(getByText("Av. Siempre Viva 742")).toBeTruthy();
    expect(getByText("Tel: 11-1234-5678")).toBeTruthy();
    expect(getByText("¡Gracias por su compra!")).toBeTruthy();
  });

  it("falls back to a generic title when settings is null", () => {
    const { getByText } = render(
      <ReceiptTicket order={baseOrder} settings={null} />
    );

    expect(getByText("Comprobante interno")).toBeTruthy();
  });

  it("shows table label, waitress, cashier and short order id", () => {
    const { getByText } = render(
      <ReceiptTicket order={baseOrder} settings={fullSettings} />
    );

    expect(getByText("Mesa 5")).toBeTruthy();
    expect(getByText("Mesera: Juan")).toBeTruthy();
    expect(getByText("Cajero: María")).toBeTruthy();
    expect(getByText("Ticket: 550E8400")).toBeTruthy();
  });

  it("prefers the table label when present", () => {
    const order: ReceiptOrder = {
      ...baseOrder,
      table: { label: "Barra 1", number: 99 },
    };
    const { getByText } = render(
      <ReceiptTicket order={order} settings={null} />
    );
    expect(getByText("Barra 1")).toBeTruthy();
  });

  it("renders each item with quantity, product and line total", () => {
    const { getAllByText, getByText } = render(
      <ReceiptTicket order={baseOrder} settings={null} />
    );

    expect(getByText("2x Empanadas")).toBeTruthy();
    // $20.00 appears both as the item line total and as the order TOTAL
    expect(getAllByText("$20.00").length).toBeGreaterThanOrEqual(1);
  });

  it("shows option deltas as an included breakdown of the agreed line total", () => {
    const order: ReceiptOrder = {
      ...baseOrder,
      items: [
        {
          id: "i1",
          modifiers: [
            { name: "Queso extra", priceDelta: 200 },
            { name: "Descuento", priceDelta: -100 },
            { name: "Sin salsa", priceDelta: 0 },
          ],
          product: { name: "Empanadas" },
          quantity: 2,
          unitPrice: 1000,
        },
      ],
    };
    const { getByText } = render(
      <ReceiptTicket order={order} settings={null} />
    );

    expect(getByText("Queso extra")).toBeTruthy();
    expect(getByText("+$4.00 (incluido)")).toBeTruthy();
    expect(getByText("-$2.00 (incluido)")).toBeTruthy();
    expect(getByText("+$0.00 (incluido)")).toBeTruthy();
    expect(getByText("2x Empanadas").parentElement?.textContent).toBe(
      "2x Empanadas$20.00"
    );
    expect(getByText("TOTAL").parentElement?.textContent).toBe("TOTAL$20.00");
  });

  it("computes the order total from items when totalAmount is null", () => {
    const order: ReceiptOrder = {
      ...baseOrder,
      items: [
        {
          id: "i1",
          modifiers: [],
          product: { name: "A" },
          quantity: 2,
          unitPrice: 500,
        },
        {
          id: "i2",
          modifiers: [{ name: "extra", priceDelta: 100 }],
          product: { name: "B" },
          quantity: 1,
          unitPrice: 200,
        },
      ],
    };
    const { getByText } = render(
      <ReceiptTicket order={order} settings={null} />
    );
    // Agreed unit prices already include the selected options.
    expect(getByText("$12.00")).toBeTruthy();
  });

  it("uses totalAmount from the order when available", () => {
    const order: ReceiptOrder = { ...baseOrder, totalAmount: 9999 };
    const { getByText } = render(
      <ReceiptTicket order={order} settings={null} />
    );
    expect(getByText("$99.99")).toBeTruthy();
  });

  it("renders the payment method when present", () => {
    const { getByText } = render(
      <ReceiptTicket order={baseOrder} settings={null} />
    );
    expect(getByText("Pago: Efectivo")).toBeTruthy();
  });
});
