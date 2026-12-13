import { deriveOrderStatus } from "@alina/api/lib/order-state-machine";
import type { DeriveInput } from "@alina/api/lib/order-state-machine";
import type { OrderStatus } from "@alina/ui/components/pos/status-badge";

export interface CajaOrderItem {
  deliveryStatus: string;
  fulfillmentMode: string;
  id: string;
  modifiers: { name: string; priceDelta: number }[];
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

/**
 * Narrows CajaOrderItem (which uses plain `string` types for DB enum fields)
 * to DeriveInput (which uses literal union types from order-state-machine.ts).
 *
 * This cast is safe because CajaOrderItem data originates from the tRPC layer,
 * which validates DB enums at the network boundary. The literal unions in
 * DeriveInput map 1:1 to the corresponding DB enum values.
 */
const toDeriveInput = (item: CajaOrderItem): DeriveInput =>
  item as unknown as DeriveInput;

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
      status: deriveOrderStatus(items.map(toDeriveInput)),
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
