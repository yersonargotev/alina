import type {
  OrderEvent,
  OrderStatus,
  RealtimeEvent,
  RealtimeTopic,
} from "@alina/realtime/events";

/** Collects the events a procedure announces while it runs */
export interface EventRecorder {
  /** Announces that rows of these topics changed */
  changed: (...topics: RealtimeTopic[]) => void;
  /** Records an order domain event; a status change to the same status is dropped */
  order: (event: OrderEvent) => void;
  /**
   * Announces that the order topic changed and records the order's status
   * change from its status before the write; a change to the same status
   * records only the topic
   */
  orderStatusChanged: (
    orderId: string,
    before: { status: OrderStatus; waitressId: string },
    to: OrderStatus
  ) => void;
}

export const createEventRecorder = (): EventRecorder & {
  recorded: () => RealtimeEvent[];
} => {
  const topics = new Set<RealtimeTopic>();
  const orderEvents: OrderEvent[] = [];
  const recordOrder = (event: OrderEvent) => {
    const unchanged =
      event.type === "order.status_changed" && event.from === event.to;
    if (!unchanged) {
      orderEvents.push(event);
    }
  };
  return {
    changed: (...changedTopics) => {
      for (const topic of changedTopics) {
        topics.add(topic);
      }
    },
    order: recordOrder,
    orderStatusChanged: (orderId, before, to) => {
      topics.add("order");
      recordOrder({
        type: "order.status_changed",
        orderId,
        from: before.status,
        to,
        waitressId: before.waitressId,
      });
    },
    // Topics first, in the order first recorded, then the domain events
    recorded: () => [
      ...[...topics].map((topic) => ({
        type: "topic.changed" as const,
        topic,
      })),
      ...orderEvents,
    ],
  };
};
