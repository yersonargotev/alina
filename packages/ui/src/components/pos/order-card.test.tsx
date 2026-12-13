import { describe, expect, it, mock } from "bun:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { OrderCard } from "./order-card";
import type { OrderData, UserRole } from "./order-card";

const baseOrder: OrderData = {
  id: "order-1",
  createdAt: new Date("2026-03-28T10:00:00.000Z"),
  notes: null,
  status: "in_progress",
  table: { number: 5, label: "Terraza 5" },
  waitress: { name: "Ana" },
  items: [
    {
      id: "item-1",
      deliveryStatus: "pending",
      fulfillmentMode: "kitchen_required",
      notes: null,
      preparationStatus: "preparing",
      product: { name: "Capuccino" },
      quantity: 1,
      unitPrice: 900,
    },
    {
      id: "item-2",
      deliveryStatus: "pending",
      fulfillmentMode: "kitchen_required",
      notes: null,
      preparationStatus: "pending",
      product: { name: "Croissant" },
      quantity: 2,
      unitPrice: 500,
    },
  ],
};

const noop = mock(() => {});

const renderOrderCard = (props: {
  onAction?: (action: string, orderId: string) => void;
  onItemAction?: (action: string, itemId: string, orderId: string) => void;
  order: OrderData;
  role: UserRole;
}) => renderToStaticMarkup(createElement(OrderCard, props));

describe("OrderCard — edición de pedidos activos", () => {
  it("renders 'Agregar ítems' button for mesera on editable orders", () => {
    const html = renderOrderCard({
      onAction: noop,
      order: baseOrder,
      role: "mesera",
    });
    expect(html).toContain("Agregar ítems");
  });

  it("renders 'Agregar ítems' button for admin on editable orders", () => {
    const html = renderOrderCard({
      onAction: noop,
      order: baseOrder,
      role: "admin",
    });
    expect(html).toContain("Agregar ítems");
  });

  it("does not render 'Agregar ítems' on delivered orders", () => {
    const delivered = { ...baseOrder, status: "delivered" as const };
    const html = renderOrderCard({
      onAction: noop,
      order: delivered,
      role: "mesera",
    });
    expect(html).not.toContain("Agregar ítems");
  });

  it("does not render 'Agregar ítems' for cocina role", () => {
    const html = renderOrderCard({
      onAction: noop,
      order: baseOrder,
      role: "cocina",
    });
    expect(html).not.toContain("Agregar ítems");
  });

  it("renders remove button per item when onItemAction is provided", () => {
    const html = renderOrderCard({
      onAction: noop,
      onItemAction: noop,
      order: baseOrder,
      role: "mesera",
    });
    expect(html).toContain("Quitar Capuccino");
    expect(html).toContain("Quitar Croissant");
  });

  it("disables remove button for mesera on non-pending items", () => {
    const html = renderOrderCard({
      onAction: noop,
      onItemAction: noop,
      order: baseOrder,
      role: "mesera",
    });
    // item-1 is "preparing" — button should be disabled for mesera
    expect(html).toContain('disabled=""');
  });

  it("does not disable remove button for admin on non-pending items", () => {
    const order: OrderData = {
      ...baseOrder,
      items: [
        {
          id: "item-1",
          deliveryStatus: "pending",
          fulfillmentMode: "kitchen_required",
          notes: null,
          preparationStatus: "preparing",
          product: { name: "Capuccino" },
          quantity: 1,
          unitPrice: 900,
        },
      ],
    };
    const html = renderOrderCard({
      onAction: noop,
      onItemAction: noop,
      order,
      role: "admin",
    });
    expect(html).toContain("Quitar Capuccino");
    expect(html).not.toContain('disabled=""');
  });

  it("does not render remove buttons on non-editable orders", () => {
    const paid = { ...baseOrder, status: "paid" as const };
    const html = renderOrderCard({
      onAction: noop,
      onItemAction: noop,
      order: paid,
      role: "mesera",
    });
    expect(html).not.toContain("Quitar Capuccino");
  });
});
