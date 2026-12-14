import type {
  OrderEvent,
  RealtimeEvent,
  RealtimeTopic,
} from "@alina/realtime/events";

/** Collects the events a procedure announces while it runs */
export interface EventRecorder {
  /** Announces that rows of these topics changed */
  changed: (...topics: RealtimeTopic[]) => void;
  /** Records an order domain event; a status change to the same status is dropped */
  order: (event: OrderEvent) => void;
}

export const createEventRecorder = (): EventRecorder & {
  recorded: () => RealtimeEvent[];
} => {
  const topics = new Set<RealtimeTopic>();
  const orderEvents: OrderEvent[] = [];
  return {
    changed: (...changedTopics) => {
      for (const topic of changedTopics) {
        topics.add(topic);
      }
    },
    order: (event) => {
      const unchanged =
        event.type === "order.status_changed" && event.from === event.to;
      if (!unchanged) {
        orderEvents.push(event);
      }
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
