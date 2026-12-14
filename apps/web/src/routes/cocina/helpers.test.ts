import { describe, expect, it } from "bun:test";

import {
  filterKitchenOrders,
  getElapsedTone,
  getKitchenTableLabel,
  groupKitchenOrders,
  withKitchenBoardDefaults,
} from "./helpers";
import type { KitchenBoardOrder } from "./helpers";

const ORDERS: KitchenBoardOrder[] = [
  {
    id: "order-mixed",
    createdAt: new Date("2026-03-29T10:00:00.000Z"),
    notes: null,
    status: "partially_ready",
    table: { number: 1, label: null },
    waitress: { name: "Ana" },
    items: [
      {
        id: "kitchen-1",
        deliveryStatus: "pending",
        fulfillmentMode: "kitchen_required",
        modifiers: [],
        notes: null,
        preparationStatus: "pending",
        product: { name: "Sandwich" },
        quantity: 1,
        recipeOutput: null,
        shortages: [],
        unitPrice: 1200,
      },
      {
        id: "rts-1",
        deliveryStatus: "pending",
        fulfillmentMode: "ready_to_serve",
        modifiers: [],
        notes: null,
        preparationStatus: "ready",
        product: { name: "Jugo" },
        quantity: 1,
        recipeOutput: null,
        shortages: [],
        unitPrice: 600,
      },
    ],
  },
  {
    id: "order-rts-only",
    createdAt: new Date("2026-03-29T10:05:00.000Z"),
    notes: null,
    status: "ready",
    table: { number: 2, label: "Barra" },
    waitress: { name: "Laura" },
    items: [
      {
        id: "rts-2",
        deliveryStatus: "pending",
        fulfillmentMode: "ready_to_serve",
        modifiers: [],
        notes: null,
        preparationStatus: "ready",
        product: { name: "Galleta" },
        quantity: 1,
        recipeOutput: null,
        shortages: [],
        unitPrice: 400,
      },
    ],
  },
];

describe("filterKitchenOrders", () => {
  it("keeps only kitchen_required items for mixed orders", () => {
    const result = filterKitchenOrders(ORDERS);

    expect(result).toHaveLength(1);
    expect(result[0]?.items).toHaveLength(1);
    expect(result[0]?.items[0]?.id).toBe("kitchen-1");
  });

  it("removes orders that have no kitchen items", () => {
    const result = filterKitchenOrders(ORDERS);

    expect(result.some((order) => order.id === "order-rts-only")).toBe(false);
  });
});

describe("withKitchenBoardDefaults", () => {
  it("fills missing recipe output and shortages", () => {
    const [mixed] = ORDERS;
    if (!mixed) {
      throw new Error("expected kitchen fixture");
    }
    const result = withKitchenBoardDefaults([
      {
        ...mixed,
        items: mixed.items.map((item) => ({
          deliveryStatus: item.deliveryStatus,
          fulfillmentMode: item.fulfillmentMode,
          id: item.id,
          modifiers: item.modifiers,
          notes: item.notes,
          preparationStatus: item.preparationStatus,
          product: item.product,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        })),
      },
    ]);

    expect(result[0]?.items[0]?.recipeOutput).toBeNull();
    expect(result[0]?.items[0]?.shortages).toEqual([]);
  });
});

describe("groupKitchenOrders", () => {
  it("puts each order in the lane of its status", () => {
    const [base] = ORDERS;
    if (!base) {
      throw new Error("expected kitchen fixture");
    }
    const orders = (
      [
        "pending",
        "in_progress",
        "partially_ready",
        "ready",
        "delivered",
      ] as const
    ).map((status) => ({ ...base, id: status, status }));

    const lanes = groupKitchenOrders(orders);

    expect(lanes.pending.map((order) => order.id)).toEqual(["pending"]);
    expect(lanes.preparing.map((order) => order.id)).toEqual(["in_progress"]);
    expect(lanes.ready.map((order) => order.id)).toEqual([
      "partially_ready",
      "ready",
    ]);
  });
});

describe("getKitchenTableLabel", () => {
  it("prefers the table label, then its number", () => {
    const [numbered, labelled] = ORDERS;
    if (!(numbered && labelled)) {
      throw new Error("expected kitchen fixtures");
    }

    expect(getKitchenTableLabel(numbered)).toBe("Mesa 1");
    expect(getKitchenTableLabel(labelled)).toBe("Barra");
    expect(getKitchenTableLabel({ ...numbered, table: null })).toBe("Mesa");
  });
});

describe("getElapsedTone", () => {
  const createdAt = new Date("2026-03-29T10:00:00.000Z");
  const minutesLater = (minutes: number) =>
    createdAt.getTime() + minutes * 60_000;

  it("turns warning at 15 minutes and destructive at 30", () => {
    expect(getElapsedTone(createdAt, minutesLater(14))).toBe("muted");
    expect(getElapsedTone(createdAt, minutesLater(15))).toBe("warning");
    expect(getElapsedTone(createdAt.toISOString(), minutesLater(30))).toBe(
      "destructive"
    );
  });
});
