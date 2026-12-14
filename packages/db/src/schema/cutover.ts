import { sql } from "drizzle-orm";
import { check, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { user } from "./auth";
import { json, nowMs, sequence, timestamp } from "./columns";

export type InventoryCutoverKind = "finalize" | "rollback";

export interface InventoryCutoverResult {
  classifiedUntrackedProductIds: string[];
  productCount: number;
}

export const inventoryCutoverEvent = sqliteTable(
  "inventory_cutover_event",
  {
    id: text("id").primaryKey(),
    kind: text("kind").$type<InventoryCutoverKind>().notNull(),
    payload: text("payload").notNull(),
    result: json("result").$type<InventoryCutoverResult>().notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("inventory_cutover_event_sequence_uidx").on(table.sequence),
    check(
      "inventory_cutover_event_kind_check",
      sql`${table.kind} in ('finalize', 'rollback')`
    ),
  ]
);
