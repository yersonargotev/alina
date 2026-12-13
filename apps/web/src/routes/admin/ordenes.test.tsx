import { describe, expect, it } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AdminOrdersView } from "./ordenes";
import type { AdminLiveOrder } from "./ordenes.helpers";

const ORDERS: AdminLiveOrder[] = [
  {
    id: "order-1",
    createdAt: new Date("2026-03-28T10:00:00.000Z"),
    notes: null,
    status: "pending",
    table: { number: 7, label: "Terraza 7" },
    waitress: { name: "Ana" },
    items: [
      {
        id: "item-1",
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        notes: null,
        preparationStatus: "pending",
        product: { name: "Capuccino" },
        quantity: 1,
        unitPrice: 900,
      },
    ],
  },
  {
    id: "order-2",
    createdAt: new Date("2026-03-28T10:02:00.000Z"),
    notes: "Sin salsa",
    status: "ready",
    table: { number: 3, label: null },
    waitress: { name: "Laura" },
    items: [
      {
        id: "item-2",
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        notes: null,
        preparationStatus: "ready",
        product: { name: "Papas" },
        quantity: 2,
        unitPrice: 600,
      },
    ],
  },
];

const noop = () => {
  // noop for render-only tests
};

describe("AdminOrdersView", () => {
  it("renders loading state", () => {
    const html = renderToStaticMarkup(
      <AdminOrdersView
        isLoading
        onTableFilterChange={noop}
        onWaitressFilterChange={noop}
        orders={[]}
        showBackLink={false}
        tableFilter=""
        waitressFilter=""
      />
    );

    expect(html).toContain("animate-pulse");
  });

  it("renders explicit empty state when there are no active orders", () => {
    const html = renderToStaticMarkup(
      <AdminOrdersView
        isLoading={false}
        onTableFilterChange={noop}
        onWaitressFilterChange={noop}
        orders={[]}
        showBackLink={false}
        tableFilter=""
        waitressFilter=""
      />
    );

    expect(html).toContain("No hay órdenes activas en este momento");
  });

  it("renders grouped counts and order details", () => {
    const html = renderToStaticMarkup(
      <AdminOrdersView
        isLoading={false}
        onTableFilterChange={noop}
        onWaitressFilterChange={noop}
        orders={ORDERS}
        showBackLink={false}
        tableFilter=""
        waitressFilter=""
      />
    );

    expect(html).toContain("Pendientes (1)");
    expect(html).toContain("En preparación (0)");
    expect(html).toContain("Parcialmente listas (0)");
    expect(html).toContain("Listas (1)");
    expect(html).toContain("Entrega parcial (0)");
    expect(html).toContain("Entregadas (0)");
    expect(html).toContain("Terraza 7");
    expect(html).toContain("Mesa 3");
    expect(html).toContain("Mesera: Ana");
    expect(html).toContain("Mesera: Laura");
  });

  it("renders filtered empty state when filters exclude all orders", () => {
    const html = renderToStaticMarkup(
      <AdminOrdersView
        isLoading={false}
        onTableFilterChange={noop}
        onWaitressFilterChange={noop}
        orders={ORDERS}
        showBackLink={false}
        tableFilter="vip"
        waitressFilter="sofia"
      />
    );

    expect(html).toContain("No hay órdenes que coincidan con los filtros");
  });
});
