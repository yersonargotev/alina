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
