import { describe, expect, it } from "bun:test";

import {
  optimisticallyDeliverItems,
  optimisticallyUndeliverItems,
} from "./optimistic-delivery";
import type { CajaOrder } from "./optimistic-delivery";

const createOrder = (overrides: Partial<CajaOrder> = {}): CajaOrder => ({
  createdAt: "2026-04-04T00:00:00.000Z",
  id: "order-1",
  items: [
    {
      deliveryStatus: "pending",
      fulfillmentMode: "kitchen_required",
      id: "item-1",
      modifiers: [],
      notes: null,
      preparationStatus: "ready",
      product: { name: "Torta" },
      quantity: 1,
      unitPrice: 1000,
    },
    {
      deliveryStatus: "pending",
      fulfillmentMode: "kitchen_required",
      id: "item-2",
      modifiers: [],
      notes: null,
      preparationStatus: "ready",
      product: { name: "Café" },
      quantity: 1,
      unitPrice: 500,
    },
  ],
  notes: null,
  status: "ready",
  table: { label: "Mesa 1", number: 1 },
  waitress: { name: "Ana" },
  ...overrides,
});

describe("optimisticallyDeliverItems", () => {
  it("flips the selected item to delivered and recalculates the order as partially_delivered", () => {
    const orders = [createOrder()];

    const result = optimisticallyDeliverItems(orders, {
      orderId: "order-1",
      itemIds: ["item-1"],
    });

    expect(result[0]?.items[0]?.deliveryStatus).toBe("delivered");
    expect(result[0]?.items[1]?.deliveryStatus).toBe("pending");
    expect(result[0]?.status).toBe("partially_delivered");
  });

  it("marks a partially_ready order as partially_delivered when a ready item is delivered", () => {
    const orders = [
      createOrder({
        items: [
          {
            deliveryStatus: "pending",
            fulfillmentMode: "kitchen_required",
            id: "item-1",
            modifiers: [],
            notes: null,
            preparationStatus: "ready",
            product: { name: "Torta" },
            quantity: 1,
            unitPrice: 1000,
          },
          {
            deliveryStatus: "pending",
            fulfillmentMode: "kitchen_required",
            id: "item-2",
            modifiers: [],
            notes: null,
            preparationStatus: "pending",
            product: { name: "Café" },
            quantity: 1,
            unitPrice: 500,
          },
        ],
        status: "partially_ready",
      }),
    ];

    const result = optimisticallyDeliverItems(orders, {
      orderId: "order-1",
      itemIds: ["item-1"],
    });

    expect(result[0]?.status).toBe("partially_delivered");
  });
});

describe("optimisticallyUndeliverItems", () => {
  it("reverts a partially delivered order back to ready when all items become pending delivery", () => {
    const orders = [
      createOrder({
        items: [
          {
            deliveryStatus: "delivered",
            fulfillmentMode: "kitchen_required",
            id: "item-1",
            modifiers: [],
            notes: null,
            preparationStatus: "ready",
            product: { name: "Torta" },
            quantity: 1,
            unitPrice: 1000,
          },
          {
            deliveryStatus: "pending",
            fulfillmentMode: "kitchen_required",
            id: "item-2",
            modifiers: [],
            notes: null,
            preparationStatus: "ready",
            product: { name: "Café" },
            quantity: 1,
            unitPrice: 500,
          },
        ],
        status: "partially_delivered",
      }),
    ];

    const result = optimisticallyUndeliverItems(orders, {
      orderId: "order-1",
      itemIds: ["item-1"],
    });

    expect(result[0]?.items[0]?.deliveryStatus).toBe("pending");
    expect(result[0]?.status).toBe("ready");
  });

  it("does not modify unrelated orders", () => {
    const untouchedOrder = createOrder({ id: "order-2" });
    const targetOrder = createOrder({
      items: [
        {
          deliveryStatus: "delivered",
          fulfillmentMode: "kitchen_required",
          id: "item-1",
          modifiers: [],
          notes: null,
          preparationStatus: "ready",
          product: { name: "Torta" },
          quantity: 1,
          unitPrice: 1000,
        },
      ],
      status: "delivered",
    });

    const result = optimisticallyUndeliverItems([targetOrder, untouchedOrder], {
      orderId: "order-1",
      itemIds: ["item-1"],
    });

    expect(result[1]).toEqual(untouchedOrder);
  });
});
