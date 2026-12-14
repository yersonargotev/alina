import type {
  NotificationEvent,
  OrderStatus,
  UserRole,
} from "@alina/db/schema/enums";
import type { OrderEvent } from "@alina/realtime/events";

/** Partial deliveries are stored notifications only; they never toast or ring */
type LiveNotificationEvent = Exclude<
  NotificationEvent,
  "order_partially_delivered"
>;

export type NotificationSound = "playNewOrder" | "playItemReady" | "playAlert";

/** The part of a notification_config row the browser acts on */
export interface NotificationConfigRow {
  ephemeral: boolean;
  event: NotificationEvent;
  role: UserRole;
  sound: boolean;
}

export interface NotificationViewer {
  role: UserRole;
  userId: string;
}

/** What to show and play for one order event; each part is optional */
export interface OrderNotification {
  sound?: NotificationSound;
  toast?: string;
}

const SOUNDS: Record<LiveNotificationEvent, NotificationSound> = {
  order_created: "playNewOrder",
  items_added: "playNewOrder",
  order_cancelled: "playAlert",
  order_in_progress: "playItemReady",
  order_ready: "playItemReady",
  order_delivered: "playItemReady",
  order_paid: "playItemReady",
};

const TOASTS: Record<LiveNotificationEvent, string> = {
  order_created: "Nuevo pedido",
  items_added: "Ítems agregados al pedido",
  order_cancelled: "Pedido cancelado",
  order_in_progress: "Tu pedido está en preparación",
  order_ready: "Pedido listo",
  order_delivered: "Pedido entregado",
  order_paid: "Pedido pagado",
};

/** The statuses an order reaches ready from while the kitchen works on it */
const PREPARING_STATUSES = new Set<OrderStatus>([
  "pending",
  "in_progress",
  "partially_ready",
]);

const statusNotification = (
  from: OrderStatus,
  to: OrderStatus
): LiveNotificationEvent | undefined => {
  if (from === "pending" && to === "in_progress") {
    return "order_in_progress";
  }
  if (PREPARING_STATUSES.has(from) && to === "ready") {
    return "order_ready";
  }
  if (to === "delivered") {
    return "order_delivered";
  }
  if (to === "paid") {
    return "order_paid";
  }
  if (to === "cancelled") {
    return "order_cancelled";
  }
  return undefined;
};

const notificationEventFor = (
  event: OrderEvent,
  viewer: NotificationViewer
): LiveNotificationEvent | undefined => {
  if (event.type === "order.created") {
    return event.waitressId === viewer.userId ? undefined : "order_created";
  }
  if (event.type === "order.items_added") {
    return "items_added";
  }
  // A mesera hears only about her own orders' progress
  if (viewer.role === "mesera" && event.waitressId !== viewer.userId) {
    return undefined;
  }
  return statusNotification(event.from, event.to);
};

/**
 * Decides the toast and sound an order domain event gets for this viewer:
 * the event must concern them, and their role's notification config decides
 * whether a toast shows (ephemeral) and whether a sound plays.
 */
export const planOrderNotification = (
  event: OrderEvent,
  viewer: NotificationViewer,
  config: readonly NotificationConfigRow[] | undefined
): OrderNotification | undefined => {
  const notification = notificationEventFor(event, viewer);
  const row = config?.find((candidate) => candidate.event === notification);
  if (!(notification && row && (row.ephemeral || row.sound))) {
    return undefined;
  }
  return {
    ...(row.ephemeral && { toast: TOASTS[notification] }),
    ...(row.sound && { sound: SOUNDS[notification] }),
  };
};
