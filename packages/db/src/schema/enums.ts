import { pgEnum } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", [
  "admin",
  "mesera",
  "cocina",
  "caja",
]);

export const orderStatusEnum = pgEnum("order_status", [
  "pending",
  "in_progress",
  "partially_ready",
  "ready",
  "partially_delivered",
  "delivered",
  "paid",
  "cancelled",
]);

export const orderItemStatusEnum = pgEnum("order_item_status", [
  "pending",
  "preparing",
  "ready",
]);

export const fulfillmentModeEnum = pgEnum("fulfillment_mode", [
  "kitchen_required",
  "ready_to_serve",
]);

export const preparationStatusEnum = pgEnum("preparation_status", [
  "pending",
  "preparing",
  "ready",
]);

export const deliveryStatusEnum = pgEnum("delivery_status", [
  "pending",
  "delivered",
]);

export const cashShiftStatusEnum = pgEnum("cash_shift_status", [
  "open",
  "closed",
]);

export const notificationEventEnum = pgEnum("notification_event", [
  "order_created",
  "items_added",
  "order_cancelled",
  "order_in_progress",
  "order_ready",
  "order_partially_delivered",
  "order_delivered",
  "order_paid",
]);
