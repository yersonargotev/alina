import { sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

import { boolean, enumCheck, nowMs, timestamp } from "./columns";
import { notificationEvents, userRoles } from "./enums";

export const notificationConfig = sqliteTable(
  "notification_config",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    role: text("role", { enum: userRoles }).notNull(),
    event: text("event", { enum: notificationEvents }).notNull(),
    ephemeral: boolean("ephemeral").default(false).notNull(),
    persisted: boolean("persisted").default(false).notNull(),
    sound: boolean("sound").default(false).notNull(),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
    updatedAt: timestamp("updated_at")
      .default(nowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("notification_config_role_event_key").on(table.role, table.event),
    enumCheck("notification_config_role_check", table.role, userRoles),
    enumCheck(
      "notification_config_event_check",
      table.event,
      notificationEvents
    ),
  ]
);
