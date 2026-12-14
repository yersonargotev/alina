/**
 * The realtime event contract: what a mutation announces after it committed.
 * Events carry only ids and statuses, never amounts or order contents;
 * clients refetch through tRPC, which enforces role permissions.
 */

export const realtimeTopics = [
  "order",
  "order_item",
  "product",
  "store_settings",
  "cash_shift",
  "notification_config",
] as const;

export type RealtimeTopic = (typeof realtimeTopics)[number];

export type OrderStatus =
  | "pending"
  | "in_progress"
  | "partially_ready"
  | "ready"
  | "partially_delivered"
  | "delivered"
  | "paid"
  | "cancelled";

/** Rows of a topic may have changed; subscribers refetch what they show */
export interface TopicChangedEvent {
  topic: RealtimeTopic;
  type: "topic.changed";
}

export interface OrderCreatedEvent {
  orderId: string;
  type: "order.created";
  waitressId: string;
}

export interface OrderItemsAddedEvent {
  orderId: string;
  type: "order.items_added";
  waitressId: string;
}

export interface OrderStatusChangedEvent {
  from: OrderStatus;
  orderId: string;
  to: OrderStatus;
  type: "order.status_changed";
  waitressId: string;
}

/** Domain events emitted where the order state machine changes an order */
export type OrderEvent =
  | OrderCreatedEvent
  | OrderItemsAddedEvent
  | OrderStatusChangedEvent;

export type RealtimeEvent = TopicChangedEvent | OrderEvent;

/** Delivers committed events to connected clients */
export interface RealtimePublisher {
  publish: (events: RealtimeEvent[]) => Promise<void>;
}

/** Publishes nowhere; used until a realtime transport is wired in */
export const noopPublisher: RealtimePublisher = {
  publish: () => Promise.resolve(),
};
