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

export const getAdminOrderStatuses = (): AdminOrderStatus[] => {
  return [...ADMIN_ORDER_STATUSES];
};

export const isAdminOrderStatus = (
  status: OrderStatus
): status is AdminOrderStatus => {
  return ADMIN_ORDER_STATUSES.includes(status as AdminOrderStatus);
};

export const getOrderTableLabel = (order: AdminLiveOrder): string => {
  return order.table.label ?? `Mesa ${order.table.number}`;
};

export const getOrderItemCount = (order: AdminLiveOrder): number => {
  return order.items.reduce((sum, item) => sum + item.quantity, 0);
};

export const getOrderTotal = (order: AdminLiveOrder): number => {
  return (
    order.totalAmount ??
    order.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  );
};

export const filterAdminOrders = (
  orders: AdminLiveOrder[],
  filters: { table: string; waitress: string }
): AdminLiveOrder[] => {
  const tableQuery = normalizeSearchValue(filters.table);
  const waitressQuery = normalizeSearchValue(filters.waitress);

  return orders.filter((order) => {
    const matchesTable =
      tableQuery.length === 0 ||
      getOrderTableLabel(order).toLowerCase().includes(tableQuery) ||
      String(order.table.number).includes(tableQuery);

    const matchesWaitress =
      waitressQuery.length === 0 ||
      order.waitress.name.toLowerCase().includes(waitressQuery);

    return matchesTable && matchesWaitress;
  });
};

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
  subscribe: (
    config: { table: "order" | "order_item" },
    callback: (payload: unknown) => void
  ) => void,
  onInvalidate: () => void
) => {
  subscribe({ table: "order" }, () => {
    onInvalidate();
  });

  subscribe({ table: "order_item" }, () => {
    onInvalidate();
  });
};
