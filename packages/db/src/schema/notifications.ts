import { relations } from "drizzle-orm";
import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";
import { boolean, enumCheck, nowMs, timestamp } from "./columns";
import { notificationEvents, userRoles } from "./enums";
import { order } from "./orders";

export const notification = sqliteTable(
  "notification",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: userRoles }).notNull(),
    event: text("event", { enum: notificationEvents }).notNull(),
    orderId: text("order_id").references(() => order.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    message: text("message").notNull(),
    isRead: boolean("is_read").default(false).notNull(),
    readAt: timestamp("read_at"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
  },
  (table) => [
    index("notification_userId_isRead_idx").on(table.userId, table.isRead),
    index("notification_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    index("notification_orderId_idx").on(table.orderId),
    enumCheck("notification_role_check", table.role, userRoles),
    enumCheck("notification_event_check", table.event, notificationEvents),
  ]
);

export const notificationRelations = relations(notification, ({ one }) => ({
  user: one(user, {
    fields: [notification.userId],
    references: [user.id],
  }),
  order: one(order, {
    fields: [notification.orderId],
    references: [order.id],
  }),
}));
