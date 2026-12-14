import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "./auth";

export type InventoryCutoverKind = "finalize" | "rollback";

export interface InventoryCutoverResult {
  classifiedUntrackedProductIds: string[];
  productCount: number;
}

export const inventoryCutoverEvent = pgTable(
  "inventory_cutover_event",
  {
    id: text("id").primaryKey(),
    kind: text("kind").$type<InventoryCutoverKind>().notNull(),
    payload: text("payload").notNull(),
    result: jsonb("result").$type<InventoryCutoverResult>().notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    check(
      "inventory_cutover_event_kind_check",
      sql`${table.kind} in ('finalize', 'rollback')`
    ),
  ]
).enableRLS();
