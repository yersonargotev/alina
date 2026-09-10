import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { product } from "./pos";

export const priceHistory = pgTable(
  "price_history",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    productId: text("product_id")
      .notNull()
      .references(() => product.id),
    modifierId: text("modifier_id"),
    subjectName: text("subject_name").notNull(),
    previousAmount: integer("previous_amount"),
    newAmount: integer("new_amount").notNull(),
    currency: text("currency").notNull().default("USD"),
    actorId: text("actor_id"),
    reason: text("reason"),
    effectiveAt: timestamp("effective_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    index("price_history_product_recorded_idx").on(
      table.productId,
      table.recordedAt
    ),
  ]
).enableRLS();
