import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { AdminOrdersView } from "./ordenes";
import type { AdminLiveOrder } from "./ordenes.helpers";

const ORDERS: AdminLiveOrder[] = [
  {
    createdAt: new Date("2026-03-28T10:00:00.000Z"),
    id: "order-1",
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
    notes: "Sin azúcar",
    status: "pending",
    table: { label: "Terraza 7", number: 7 },
    waitress: { name: "Ana" },
  },
];

const noop = () => {
  // noop for render-only tests
};

describe("AdminOrdersView read-only mode", () => {
  it("does not render mutating action buttons for admin supervision", () => {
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

    expect(html).not.toContain("Marcar entregada");
    expect(html).not.toContain("Cancelar");
    expect(html).not.toContain("Cobrar");
    expect(html).not.toContain("<button");
    expect(html).toContain("Mesera: Ana");
    expect(html).toContain("Nota: Sin azúcar");
  });
});
