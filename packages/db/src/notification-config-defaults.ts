type Role = "admin" | "mesera" | "cocina" | "caja";
type NotificationEvent =
  | "order_created"
  | "items_added"
  | "order_cancelled"
  | "order_in_progress"
  | "order_ready"
  | "order_partially_delivered"
  | "order_delivered"
  | "order_paid";

interface NotificationConfigDefault {
  ephemeral: boolean;
  event: NotificationEvent;
  persisted: boolean;
  role: Role;
  sound: boolean;
}

const ALL_EVENTS: NotificationEvent[] = [
  "order_created",
  "items_added",
  "order_cancelled",
  "order_in_progress",
  "order_ready",
  "order_partially_delivered",
  "order_delivered",
  "order_paid",
];

export const NOTIFICATION_CONFIG_DEFAULTS: NotificationConfigDefault[] = [
  // Cocina: ephemeral + persisted + sound for order_created, items_added, order_cancelled
  ...["order_created", "items_added", "order_cancelled"].map(
    (event) =>
      ({
        role: "cocina",
        event: event as NotificationEvent,
        ephemeral: true,
        persisted: true,
        sound: true,
      }) satisfies NotificationConfigDefault
  ),
  // Cocina: all false for remaining events
  ...[
    "order_in_progress",
    "order_ready",
    "order_partially_delivered",
    "order_delivered",
    "order_paid",
  ].map(
    (event) =>
      ({
        role: "cocina",
        event: event as NotificationEvent,
        ephemeral: false,
        persisted: false,
        sound: false,
      }) satisfies NotificationConfigDefault
  ),

  // Mesera: ephemeral only for order_in_progress, order_ready, order_paid
  ...["order_in_progress", "order_ready", "order_paid"].map(
    (event) =>
      ({
        role: "mesera",
        event: event as NotificationEvent,
        ephemeral: true,
        persisted: false,
        sound: false,
      }) satisfies NotificationConfigDefault
  ),
  // Mesera: all false for remaining events
  ...[
    "order_created",
    "items_added",
    "order_cancelled",
    "order_partially_delivered",
    "order_delivered",
  ].map(
    (event) =>
      ({
        role: "mesera",
        event: event as NotificationEvent,
        ephemeral: false,
        persisted: false,
        sound: false,
      }) satisfies NotificationConfigDefault
  ),

  // Caja: ephemeral only for order_ready, order_delivered
  ...["order_ready", "order_delivered"].map(
    (event) =>
      ({
        role: "caja",
        event: event as NotificationEvent,
        ephemeral: true,
        persisted: false,
        sound: false,
      }) satisfies NotificationConfigDefault
  ),
  // Caja: all false for remaining events
  ...[
    "order_created",
    "items_added",
    "order_cancelled",
    "order_in_progress",
    "order_partially_delivered",
    "order_paid",
  ].map(
    (event) =>
      ({
        role: "caja",
        event: event as NotificationEvent,
        ephemeral: false,
        persisted: false,
        sound: false,
      }) satisfies NotificationConfigDefault
  ),

  // Admin: all false for all events
  ...ALL_EVENTS.map(
    (event) =>
      ({
        role: "admin",
        event,
        ephemeral: false,
        persisted: false,
        sound: false,
      }) satisfies NotificationConfigDefault
  ),
];
