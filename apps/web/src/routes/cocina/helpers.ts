import type { Tone } from "@alina/ui/lib/tone";

export interface KitchenBoardItemModifier {
  id: string;
  name: string;
  priceDelta: number;
}

export interface KitchenBoardItem {
  deliveryStatus: "pending" | "delivered";
  fulfillmentMode: "kitchen_required" | "ready_to_serve";
  id: string;
  modifiers: KitchenBoardItemModifier[];
  notes: string | null;
  preparationStatus: "pending" | "preparing" | "ready";
  product: {
    name: string;
  };
  quantity: number;
  recipeOutput: {
    expiryTracked: boolean;
    lotTracked: boolean;
  } | null;
  shortages: {
    name: string;
    quantity: string;
  }[];
  unitPrice: number;
}

export interface KitchenBoardOrder {
  createdAt: Date | string;
  id: string;
  items: KitchenBoardItem[];
  notes: string | null;
  status: string;
  table: {
    label: string | null;
    number: number;
  } | null;
  waitress: {
    name: string;
  };
}

export const withKitchenBoardDefaults = (
  orders: (Omit<KitchenBoardOrder, "items"> & {
    items: (Omit<KitchenBoardItem, "recipeOutput" | "shortages"> & {
      recipeOutput?: KitchenBoardItem["recipeOutput"];
      shortages?: KitchenBoardItem["shortages"];
    })[];
  })[]
): KitchenBoardOrder[] =>
  orders.map((order) => ({
    ...order,
    items: order.items.map((item) => ({
      ...item,
      recipeOutput: item.recipeOutput ?? null,
      shortages: item.shortages ?? [],
    })),
  }));

export const filterKitchenOrders = (
  orders: KitchenBoardOrder[]
): KitchenBoardOrder[] =>
  orders
    .map((order) => ({
      ...order,
      items: order.items.filter(
        (item) => item.fulfillmentMode === "kitchen_required"
      ),
    }))
    .filter((order) => order.items.length > 0);

export type KitchenLane = "pending" | "preparing" | "ready";

export const KITCHEN_LANES: {
  empty: string;
  label: string;
  tone: Tone;
  value: KitchenLane;
}[] = [
  {
    empty: "No hay pedidos pendientes",
    label: "Pendientes",
    tone: "warning",
    value: "pending",
  },
  {
    empty: "No hay pedidos en preparación",
    label: "Preparando",
    tone: "info",
    value: "preparing",
  },
  {
    empty: "No hay pedidos listos",
    label: "Listos",
    tone: "success",
    value: "ready",
  },
];

const LANE_BY_STATUS: Record<string, KitchenLane> = {
  in_progress: "preparing",
  partially_ready: "ready",
  pending: "pending",
  ready: "ready",
};

/** Splits the board's orders into its three lanes; other statuses drop out */
export const groupKitchenOrders = (
  orders: KitchenBoardOrder[]
): Record<KitchenLane, KitchenBoardOrder[]> => {
  const lanes: Record<KitchenLane, KitchenBoardOrder[]> = {
    pending: [],
    preparing: [],
    ready: [],
  };
  for (const order of orders) {
    const lane = LANE_BY_STATUS[order.status];
    if (lane) {
      lanes[lane].push(order);
    }
  }
  return lanes;
};

export const getKitchenTableLabel = (order: KitchenBoardOrder): string => {
  if (order.table?.label) {
    return order.table.label;
  }
  return order.table ? `Mesa ${order.table.number}` : "Mesa";
};

/** How urgent a ticket looks by its age: late at 15 min, overdue at 30 */
export const getElapsedTone = (
  createdAt: Date | string,
  now: number = Date.now()
): Tone => {
  const created =
    typeof createdAt === "string" ? new Date(createdAt) : createdAt;
  const diffMin = Math.floor((now - created.getTime()) / 60_000);

  if (diffMin >= 30) {
    return "destructive";
  }
  if (diffMin >= 15) {
    return "warning";
  }
  return "muted";
};
