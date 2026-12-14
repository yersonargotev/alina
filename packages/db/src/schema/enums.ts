// Text enums: each column is `text(name, { enum })` plus an `enumCheck`
// built from the same array, so TypeScript and SQLite agree on the values.

export const userRoles = ["admin", "mesera", "cocina", "caja"] as const;

export type UserRole = (typeof userRoles)[number];

export const orderStatuses = [
  "pending",
  "in_progress",
  "partially_ready",
  "ready",
  "partially_delivered",
  "delivered",
  "paid",
  "cancelled",
] as const;

export type OrderStatus = (typeof orderStatuses)[number];

export const fulfillmentModes = ["kitchen_required", "ready_to_serve"] as const;

export const preparationStatuses = ["pending", "preparing", "ready"] as const;

export const deliveryStatuses = ["pending", "delivered"] as const;

export const cashShiftStatuses = ["open", "closed"] as const;

export const notificationEvents = [
  "order_created",
  "items_added",
  "order_cancelled",
  "order_in_progress",
  "order_ready",
  "order_partially_delivered",
  "order_delivered",
  "order_paid",
] as const;

export type NotificationEvent = (typeof notificationEvents)[number];
