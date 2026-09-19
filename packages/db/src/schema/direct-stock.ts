import {
  type AnyPgColumn,
  date,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { stockItem, stockLot } from "./inventory";
import { orderItem } from "./orders";
import { product } from "./pos";

export const productStockMapping = pgTable("product_stock_mapping", {
  productId: text("product_id")
    .primaryKey()
    .references(() => product.id),
  itemId: text("item_id")
    .notNull()
    .references(() => stockItem.id),
  quantityPerUnit: numeric("quantity_per_unit", {
    precision: 20,
    scale: 6,
  }).notNull(),
  activatedAt: timestamp("activated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  operationId: text("operation_id").notNull().unique(),
}).enableRLS();
export const stockReservation = pgTable(
  "stock_reservation",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderItemId: text("order_item_id")
      .notNull()
      .references(() => orderItem.id),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    lotId: text("lot_id").references(() => stockLot.id),
    quantity: numeric("quantity", { precision: 20, scale: 6 }).notNull(),
    status: text("status")
      .$type<"active" | "released" | "consumed" | "shortage">()
      .notNull(),
    actorId: text("actor_id").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by"),
    resolutionReason: text("resolution_reason"),
    replacesReservationId: text("replaces_reservation_id").references(
      (): AnyPgColumn => stockReservation.id
    ),
    plannedUseDate: date("planned_use_date", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("stock_reservation_item_idx").on(table.itemId),
    index("stock_reservation_order_item_idx").on(table.orderItemId),
  ]
).enableRLS();
export const orderOperation = pgTable("order_operation", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  result: jsonb("result").$type<unknown>().notNull(),
}).enableRLS();
