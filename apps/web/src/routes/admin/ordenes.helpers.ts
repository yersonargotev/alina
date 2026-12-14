import type { OrderStatus } from "@alina/ui/components/pos/status-badge";

const ADMIN_ORDER_STATUSES = [
  "pending",
  "in_progress",
  "partially_ready",
  "ready",
  "partially_delivered",
  "delivered",
] as const;

export type AdminOrderStatus = (typeof ADMIN_ORDER_STATUSES)[number];

export interface AdminLiveOrderItem {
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

export interface AdminLiveOrder {
  createdAt: Date | string;
  id: string;
  items: AdminLiveOrderItem[];
  notes: string | null;
  status: OrderStatus;
  table: {
    label: string | null;
    number: number;
  };
  totalAmount?: number | null;
  waitress: {
    name: string;
  };
}

export interface AdminOrderGroup {
  emptyMessage: string;
  label: string;
  orders: AdminLiveOrder[];
  status: AdminOrderStatus;
}

const ORDER_GROUP_LABELS: Record<AdminOrderStatus, string> = {
  pending: "Pendientes",
  in_progress: "En preparación",
  partially_ready: "Parcialmente listas",
  ready: "Listas",
  partially_delivered: "Entrega parcial",
  delivered: "Entregadas",
};

const ORDER_GROUP_EMPTY_MESSAGES: Record<AdminOrderStatus, string> = {
  pending: "No hay pedidos pendientes",
  in_progress: "No hay pedidos en preparación",
  partially_ready: "No hay pedidos parcialmente listos",
  ready: "No hay pedidos listos",
  partially_delivered: "No hay pedidos con entrega parcial",
  delivered: "No hay pedidos entregados",
};

const normalizeSearchValue = (value: string) => value.trim().toLowerCase();

export const getAdminOrderStatuses = (): AdminOrderStatus[] => [
  ...ADMIN_ORDER_STATUSES,
];

export const isAdminOrderStatus = (
  status: OrderStatus
): status is AdminOrderStatus =>
  ADMIN_ORDER_STATUSES.includes(status as AdminOrderStatus);

export const getOrderTableLabel = (order: AdminLiveOrder): string =>
  order.table.label ?? `Mesa ${order.table.number}`;

export const getOrderItemCount = (order: AdminLiveOrder): number =>
  order.items.reduce((sum, item) => sum + item.quantity, 0);

export const getOrderTotal = (order: AdminLiveOrder): number =>
  order.totalAmount ??
  order.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

export type AdminOrderFilter = "all" | AdminOrderStatus;

/** Status pill plus one search box that matches the table or the waitress */
export const filterAdminOrders = (
  orders: AdminLiveOrder[],
  filters: { query: string; status: AdminOrderFilter }
): AdminLiveOrder[] => {
  const query = normalizeSearchValue(filters.query);

  return orders.filter((order) => {
    const matchesStatus =
      filters.status === "all" || order.status === filters.status;
    const matchesQuery =
      query.length === 0 ||
      getOrderTableLabel(order).toLowerCase().includes(query) ||
      String(order.table.number).includes(query) ||
      order.waitress.name.toLowerCase().includes(query);

    return matchesStatus && matchesQuery;
  });
};

/** "2× Café, 1× Té" */
export const getOrderSummary = (order: AdminLiveOrder): string =>
  order.items
    .map((item) => `${item.quantity}× ${item.product.name}`)
    .join(", ");

export const groupAdminOrders = (
  orders: AdminLiveOrder[]
): AdminOrderGroup[] => {
  const grouped = new Map<AdminOrderStatus, AdminLiveOrder[]>(
    ADMIN_ORDER_STATUSES.map((status) => [status, []])
  );

  for (const order of orders) {
    if (!isAdminOrderStatus(order.status)) {
      continue;
    }

    grouped.get(order.status)?.push(order);
  }

  return ADMIN_ORDER_STATUSES.map((status) => ({
    status,
    label: ORDER_GROUP_LABELS[status],
    emptyMessage: ORDER_GROUP_EMPTY_MESSAGES[status],
    orders: grouped.get(status) ?? [],
  }));
};

export const registerAdminOrdersRealtimeSubscriptions = (
  subscribe: (topic: "order" | "order_item", onChange: () => void) => void,
  onInvalidate: () => void
) => {
  subscribe("order", () => {
    onInvalidate();
  });

  subscribe("order_item", () => {
    onInvalidate();
  });
};
