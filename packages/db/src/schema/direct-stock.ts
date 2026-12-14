import { sql } from "drizzle-orm";
import { check, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { exactNumber, json, nowMs, quantity, timestamp } from "./columns";
import { stockItem } from "./inventory";
import { product } from "./pos";

export const productStockMapping = sqliteTable(
  "product_stock_mapping",
  {
    productId: text("product_id")
      .primaryKey()
      .references(() => product.id),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    quantityPerUnit: quantity("quantity_per_unit").notNull(),
    activatedAt: timestamp("activated_at").notNull().default(nowMs),
    operationId: text("operation_id").notNull().unique(),
  },
  (table) => [
    check(
      "product_stock_mapping_quantity_per_unit_check",
      sql`${exactNumber(table.quantityPerUnit)} > 0`
    ),
  ]
);
export const orderOperation = sqliteTable("order_operation", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  result: json("result").$type<unknown>().notNull(),
});
