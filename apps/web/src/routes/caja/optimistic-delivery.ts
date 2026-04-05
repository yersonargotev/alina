import type { OrderStatus } from "@alina/ui/components/pos/status-badge";

export interface CajaOrderItem {
  deliveryStatus: string;
  fulfillmentMode: string;
  id: string;
  notes: string | null;
  preparationStatus: string;
  product: {
    name: string;
  };
  quantity: number;
  unitPrice: number;
}

export interface CajaOrder {
  createdAt: Date | string;
  id: string;
  items: CajaOrderItem[];
  notes: string | null;
  status: OrderStatus;
  table: {
    label: string | null;
    number: number;
  };
  waitress: {
    name: string;
  };
}

interface DeliveryMutationVariables {
  itemIds: string[];
  orderId: string;
}

const isItemReadyForDelivery = (item: CajaOrderItem): boolean =>
  item.fulfillmentMode === "ready_to_serve" ||
  item.preparationStatus === "ready";

const deriveOrderStatus = (items: CajaOrderItem[]): OrderStatus => {
  if (items.length === 0) {
    return "pending";
  }

  const allDelivered = items.every(
    (item) => item.deliveryStatus === "delivered"
  );
  if (allDelivered) {
    return "delivered";
  }

  const someDelivered = items.some(
    (item) => item.deliveryStatus === "delivered"
  );
  if (someDelivered) {
    return "partially_delivered";
  }

  const allReady = items.every((item) => isItemReadyForDelivery(item));
  if (allReady) {
    return "ready";
  }

  const someReady = items.some((item) => isItemReadyForDelivery(item));
  if (someReady) {
    return "partially_ready";
  }

  const anyPreparing = items.some(
    (item) => item.preparationStatus === "preparing"
  );
  if (anyPreparing) {
    return "in_progress";
  }

  return "pending";
};

const applyDeliveryStatus = (
  orders: CajaOrder[],
  variables: DeliveryMutationVariables,
  nextDeliveryStatus: "delivered" | "pending"
): CajaOrder[] =>
  orders.map((order) => {
    if (order.id !== variables.orderId) {
      return order;
    }

    const items = order.items.map((item) =>
      variables.itemIds.includes(item.id)
        ? { ...item, deliveryStatus: nextDeliveryStatus }
        : item
    );

    return {
      ...order,
      items,
      status: deriveOrderStatus(items),
    };
  });

export const optimisticallyDeliverItems = (
  orders: CajaOrder[],
  variables: DeliveryMutationVariables
): CajaOrder[] => applyDeliveryStatus(orders, variables, "delivered");

export const optimisticallyUndeliverItems = (
  orders: CajaOrder[],
  variables: DeliveryMutationVariables
): CajaOrder[] => applyDeliveryStatus(orders, variables, "pending");
