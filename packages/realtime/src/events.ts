/**
 * The realtime event contract: what a mutation announces after it committed.
 * Events carry only ids and statuses, never amounts or order contents;
 * clients refetch through tRPC, which enforces role permissions.
 */

import { orderStatuses } from "@alina/db/schema/enums";
import { z } from "zod";

export type { OrderStatus } from "@alina/db/schema/enums";

export const realtimeTopics = [
  "order",
  "order_item",
  "product",
  "store_settings",
  "cash_shift",
  "notification_config",
] as const;

export type RealtimeTopic = (typeof realtimeTopics)[number];

const orderStatus = z.enum(orderStatuses);

/** Rows of a topic may have changed; subscribers refetch what they show */
const topicChangedEvent = z.object({
  topic: z.enum(realtimeTopics),
  type: z.literal("topic.changed"),
});

const orderCreatedEvent = z.object({
  orderId: z.string(),
  type: z.literal("order.created"),
  waitressId: z.string(),
});

const orderItemsAddedEvent = z.object({
  orderId: z.string(),
  type: z.literal("order.items_added"),
  waitressId: z.string(),
});

const orderStatusChangedEvent = z.object({
  from: orderStatus,
  orderId: z.string(),
  to: orderStatus,
  type: z.literal("order.status_changed"),
  waitressId: z.string(),
});

/** One event as it travels from the hub to clients, checked on arrival */
export const realtimeEventSchema = z.discriminatedUnion("type", [
  topicChangedEvent,
  orderCreatedEvent,
  orderItemsAddedEvent,
  orderStatusChangedEvent,
]);

export type TopicChangedEvent = z.infer<typeof topicChangedEvent>;
export type OrderCreatedEvent = z.infer<typeof orderCreatedEvent>;
export type OrderItemsAddedEvent = z.infer<typeof orderItemsAddedEvent>;
export type OrderStatusChangedEvent = z.infer<typeof orderStatusChangedEvent>;

/** Domain events emitted where the order state machine changes an order */
export type OrderEvent =
  | OrderCreatedEvent
  | OrderItemsAddedEvent
  | OrderStatusChangedEvent;

export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;

/** Delivers committed events to connected clients */
export interface RealtimePublisher {
  publish: (events: RealtimeEvent[]) => Promise<void>;
}
