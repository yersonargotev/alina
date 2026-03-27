import { relations } from "drizzle-orm";
import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { notificationEventEnum, userRoleEnum } from "./enums";
import { order } from "./orders";

export const notification = pgTable(
  "notification",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: userRoleEnum("role").notNull(),
    event: notificationEventEnum("event").notNull(),
    orderId: text("order_id").references(() => order.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    message: text("message").notNull(),
    isRead: boolean("is_read").default(false).notNull(),
    readAt: timestamp("read_at"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("notification_userId_isRead_idx").on(table.userId, table.isRead),
    index("notification_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    index("notification_orderId_idx").on(table.orderId),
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
