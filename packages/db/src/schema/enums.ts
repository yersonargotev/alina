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
  "ready",
  "delivered",
  "paid",
  "cancelled",
]);

export const orderItemStatusEnum = pgEnum("order_item_status", [
  "pending",
  "preparing",
  "ready",
]);

export const notificationEventEnum = pgEnum("notification_event", [
  "order_created",
  "items_added",
  "order_cancelled",
  "order_in_progress",
  "order_ready",
  "order_delivered",
  "order_paid",
]);
