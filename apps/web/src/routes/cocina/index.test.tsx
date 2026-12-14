import { afterEach, describe, expect, it, mock } from "bun:test";

import { installJsdom } from "@/test/jsdom";

import type { KitchenBoardItem, KitchenBoardOrder } from "./helpers";

installJsdom();

// React DOM must load after jsdom, so the board and Testing Library come in late.
const { cleanup, fireEvent, render, within } =
  await import("@testing-library/react");
const { KitchenBoard } = await import("./index");

afterEach(() => {
  cleanup();
});

const item = (
  id: string,
  preparationStatus: KitchenBoardItem["preparationStatus"]
): KitchenBoardItem => ({
  deliveryStatus: "pending",
  fulfillmentMode: "kitchen_required",
  id,
  modifiers: [{ id: `${id}-mod`, name: "Extra queso", priceDelta: 150 }],
  notes: null,
  preparationStatus,
  product: { name: "Sandwich" },
  quantity: 2,
  recipeOutput: null,
  shortages: [],
  unitPrice: 1200,
});

const ORDERS: KitchenBoardOrder[] = [
  {
    createdAt: new Date(),
    id: "order-pending",
    items: [item("item-pending", "pending")],
    notes: "Sin cebolla",
    status: "pending",
    table: { label: null, number: 4 },
    waitress: { name: "Ana" },
  },
  {
    createdAt: new Date(),
    id: "order-preparing",
    items: [item("item-preparing", "preparing")],
    notes: null,
    status: "in_progress",
    table: { label: "Barra", number: 9 },
    waitress: { name: "Laura" },
  },
];

const noop = () => {
  // noop handler
};

describe("KitchenBoard", () => {
  it("shows each ticket in its lane with its details", () => {
    const view = render(
      <KitchenBoard onPrepare={noop} onReady={noop} orders={ORDERS} />
    );

    const pending = within(view.getByRole("region", { name: /^Pendientes/ }));
    const ticket = within(pending.getByRole("article", { name: "Mesa 4" }));
    expect(ticket.getByText("Mesera: Ana")).toBeTruthy();
    expect(ticket.getByText("Nota: Sin cebolla")).toBeTruthy();
    expect(ticket.getByText("+$1.50")).toBeTruthy();

    const preparing = within(view.getByRole("region", { name: /^Preparando/ }));
    expect(preparing.getByRole("article", { name: "Barra" })).toBeTruthy();
    expect(
      within(view.getByRole("region", { name: /^Listos/ })).getByText(
        "No hay pedidos listos"
      )
    ).toBeTruthy();
  });

  it("starts and finishes items from their tickets", () => {
    const onPrepare = mock((_itemId: string) => {});
    const onReady = mock((_item: KitchenBoardItem) => {});
    const view = render(
      <KitchenBoard onPrepare={onPrepare} onReady={onReady} orders={ORDERS} />
    );

    fireEvent.click(
      within(view.getByRole("article", { name: "Mesa 4" })).getByRole(
        "button",
        { name: "Preparar" }
      )
    );
    fireEvent.click(
      within(view.getByRole("article", { name: "Barra" })).getByRole("button", {
        name: "Listo",
      })
    );

    expect(onPrepare).toHaveBeenCalledWith("item-pending");
    expect(onReady.mock.calls[0]?.[0]?.id).toBe("item-preparing");
  });

  it("counts each lane on the status pills and selects one", () => {
    const view = render(
      <KitchenBoard onPrepare={noop} onReady={noop} orders={ORDERS} />
    );
    const pill = (name: RegExp) => view.getByRole("button", { name });

    expect(pill(/^Pendientes\s*1$/).getAttribute("aria-pressed")).toBe("true");
    expect(pill(/^Preparando\s*1$/).getAttribute("aria-pressed")).toBe("false");
    expect(pill(/^Listos\s*0$/)).toBeTruthy();

    fireEvent.click(pill(/^Preparando/));
    expect(pill(/^Preparando/).getAttribute("aria-pressed")).toBe("true");
    expect(pill(/^Pendientes/).getAttribute("aria-pressed")).toBe("false");
  });
});
