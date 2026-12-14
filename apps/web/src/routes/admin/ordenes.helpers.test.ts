import { describe, expect, it, mock } from "bun:test";

import {
  filterAdminOrders,
  getOrderTableLabel,
  groupAdminOrders,
  registerAdminOrdersRealtimeSubscriptions,
} from "./ordenes.helpers";
import type { AdminLiveOrder } from "./ordenes.helpers";

const ORDERS: AdminLiveOrder[] = [
  {
    id: "order-1",
    createdAt: new Date("2026-03-28T10:00:00.000Z"),
    notes: null,
    status: "pending",
    table: { number: 12, label: "Terraza 12" },
    waitress: { name: "Ana" },
    items: [
      {
        id: "item-1",
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        notes: null,
        preparationStatus: "pending",
        product: { name: "Café" },
        quantity: 2,
        unitPrice: 450,
      },
    ],
  },
  {
    id: "order-2",
    createdAt: new Date("2026-03-28T10:05:00.000Z"),
    notes: "Sin cebolla",
    status: "ready",
    table: { number: 4, label: null },
    waitress: { name: "Laura" },
    items: [
      {
        id: "item-2",
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        notes: null,
        preparationStatus: "ready",
        product: { name: "Hamburguesa" },
        quantity: 1,
        unitPrice: 2200,
      },
    ],
  },
];

describe("admin orders helpers", () => {
  it("filters orders by table label or number", () => {
    expect(
      filterAdminOrders(ORDERS, { query: "terraza", status: "all" })
    ).toHaveLength(1);
    expect(
      filterAdminOrders(ORDERS, { query: "4", status: "all" })
    ).toHaveLength(1);
  });

  it("filters orders by waitress name", () => {
    const result = filterAdminOrders(ORDERS, {
      query: "lau",
      status: "all",
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.waitress.name).toBe("Laura");
  });

  it("returns no matches when filters do not match any order", () => {
    const result = filterAdminOrders(ORDERS, {
      query: "vip",
      status: "all",
    });

    expect(result).toHaveLength(0);
  });

  it("filters orders by status", () => {
    const result = filterAdminOrders(ORDERS, { query: "", status: "pending" });

    expect(result.map((order) => order.status)).toEqual(["pending"]);
  });

  it("groups orders by active status and keeps empty groups", () => {
    const groups = groupAdminOrders(ORDERS);

    expect(groups.map((group) => group.status)).toEqual([
      "pending",
      "in_progress",
      "partially_ready",
      "ready",
      "partially_delivered",
      "delivered",
    ]);
    expect(
      groups.find((group) => group.status === "pending")?.orders
    ).toHaveLength(1);
    expect(
      groups.find((group) => group.status === "in_progress")?.orders
    ).toHaveLength(0);
    expect(
      groups.find((group) => group.status === "ready")?.orders
    ).toHaveLength(1);
  });

  it("registers realtime subscriptions for orders and order items", () => {
    const subscribe = mock((_config, _callback) => {
      // noop for subscription mock
    });
    const onInvalidate = mock(() => {
      // noop for invalidation mock
    });

    registerAdminOrdersRealtimeSubscriptions(subscribe, onInvalidate);

    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(subscribe.mock.calls[0]?.[0]).toBe("order");
    expect(subscribe.mock.calls[1]?.[0]).toBe("order_item");

    const firstCallback = subscribe.mock.calls[0]?.[1] as
      | (() => void)
      | undefined;
    const secondCallback = subscribe.mock.calls[1]?.[1] as
      | (() => void)
      | undefined;

    firstCallback?.();
    secondCallback?.();

    expect(onInvalidate).toHaveBeenCalledTimes(2);
  });

  it("builds a fallback table label when custom label is missing", () => {
    const [, orderWithoutLabel] = ORDERS;

    expect(orderWithoutLabel).toBeDefined();
    expect(getOrderTableLabel(orderWithoutLabel)).toBe("Mesa 4");
  });
});
