import { boolean, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

import { notificationEventEnum, userRoleEnum } from "./enums";

export const notificationConfig = pgTable(
  "notification_config",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    role: userRoleEnum("role").notNull(),
    event: notificationEventEnum("event").notNull(),
    ephemeral: boolean("ephemeral").default(false).notNull(),
    persisted: boolean("persisted").default(false).notNull(),
    sound: boolean("sound").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("notification_config_role_event_key").on(table.role, table.event),
  ]
);
