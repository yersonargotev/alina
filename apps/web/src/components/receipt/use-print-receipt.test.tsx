import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { JSDOM } from "jsdom";

import type { ReceiptOrder, ReceiptSettings } from "./receipt-ticket";
import { ReceiptPrintProvider, usePrintReceipt } from "./use-print-receipt";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Node = dom.window.Node;
g.navigator = dom.window.navigator;
g.requestAnimationFrame = (cb: FrameRequestCallback) => {
  cb(0);
  return 0;
};
g.cancelAnimationFrame = () => undefined;

afterEach(() => {
  cleanup();
});

const order: ReceiptOrder = {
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
  totalAmount: 2000,
  waitress: { name: "Juan" },
};

const settings: ReceiptSettings = {
  address: "Av. Siempre Viva 742",
  businessName: "Restaurante Alina",
  footer: "¡Gracias!",
  phone: "11-1234-5678",
};

function PrintTrigger() {
  const print = usePrintReceipt();
  return (
    <button onClick={() => print({ order, settings })} type="button">
      Imprimir
    </button>
  );
}

describe("ReceiptPrintProvider + usePrintReceipt", () => {
  it("calls window.print after print() is invoked", () => {
    const printSpy = mock(() => undefined);
    dom.window.print = printSpy as unknown as typeof window.print;

    const { getByText, queryByTestId } = render(
      <ReceiptPrintProvider>
        <PrintTrigger />
      </ReceiptPrintProvider>
    );

    expect(queryByTestId("receipt-ticket")).toBeNull();

    act(() => {
      getByText("Imprimir").click();
    });

    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("mounts the receipt into the DOM at print time", () => {
    let mountedDuringPrint = false;
    dom.window.print = (() => {
      mountedDuringPrint =
        dom.window.document.querySelector('[data-testid="receipt-ticket"]') !==
        null;
    }) as unknown as typeof window.print;

    const { getByText } = render(
      <ReceiptPrintProvider>
        <PrintTrigger />
      </ReceiptPrintProvider>
    );

    act(() => {
      getByText("Imprimir").click();
    });

    expect(mountedDuringPrint).toBe(true);
  });
});
