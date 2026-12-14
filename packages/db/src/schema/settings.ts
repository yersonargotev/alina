import { sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";
import { json, nowMs, timestamp } from "./columns";

export const storeSettings = sqliteTable("store_settings", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  key: text("key").notNull().unique(),
  value: json("value").notNull(),
  createdAt: timestamp("created_at").default(nowMs).notNull(),
  updatedAt: timestamp("updated_at")
    .default(nowMs)
    .$onUpdate(() => new Date())
    .notNull(),
  updatedById: text("updated_by_id").references(() => user.id),
});
