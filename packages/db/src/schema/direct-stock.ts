import { sql } from "drizzle-orm";
import {
  check,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

import { stockItem } from "./inventory";
import { product } from "./pos";

export const productStockMapping = pgTable(
  "product_stock_mapping",
  {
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
  },
  (table) => [
    check(
      "product_stock_mapping_quantity_per_unit_check",
      sql`${table.quantityPerUnit} > 0`
    ),
  ]
).enableRLS();
export const orderOperation = pgTable("order_operation", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  result: jsonb("result").$type<unknown>().notNull(),
}).enableRLS();
