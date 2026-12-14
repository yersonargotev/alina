import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { nowMs, sequence, timestamp } from "./columns";
import { product } from "./pos";

export const priceHistory = sqliteTable(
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
    effectiveAt: timestamp("effective_at").notNull().default(nowMs),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("price_history_sequence_uidx").on(table.sequence),
    index("price_history_product_recorded_idx").on(
      table.productId,
      table.recordedAt
    ),
  ]
);
