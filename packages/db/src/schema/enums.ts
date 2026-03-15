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
