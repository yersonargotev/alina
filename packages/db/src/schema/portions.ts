import { sql } from "drizzle-orm";
import {
  check,
  index,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import {
  exactNumber,
  json,
  money,
  nowMs,
  quantity,
  sequence,
  timestamp,
} from "./columns";
import { stockItem, stockLot } from "./inventory";
import { product } from "./pos";

export type ConversionValuationStatus = "complete" | "incomplete";

export const portionConversionPolicy = sqliteTable(
  "portion_conversion_policy",
  {
    sourceItemId: text("source_item_id")
      .primaryKey()
      .references(() => stockItem.id),
    outputItemId: text("output_item_id")
      .notNull()
      .references(() => stockItem.id),
    configuredYield: quantity("configured_yield").notNull(),
    sourceProductId: text("source_product_id").references(() => product.id),
    outputProductId: text("output_product_id").references(() => product.id),
    payload: text("payload").notNull(),
    operationId: text("operation_id").notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
  },
  (table) => [
    uniqueIndex("portion_conversion_policy_operation_uidx").on(
      table.operationId
    ),
    index("portion_conversion_policy_output_idx").on(table.outputItemId),
    check(
      "portion_conversion_policy_configured_yield_check",
      sql`${exactNumber(table.configuredYield)} > 0`
    ),
  ]
);

export const portionConversion = sqliteTable(
  "portion_conversion",
  {
    id: text("id").primaryKey(),
    sourceItemId: text("source_item_id")
      .notNull()
      .references(() => stockItem.id),
    sourceLotId: text("source_lot_id").references(() => stockLot.id),
    outputItemId: text("output_item_id")
      .notNull()
      .references(() => stockItem.id),
    sourceProductId: text("source_product_id").references(() => product.id),
    outputProductId: text("output_product_id").references(() => product.id),
    compatibilityIdentity: text("compatibility_identity").notNull(),
    modifierIds: json("modifier_ids").$type<string[]>().notNull(),
    sourceQuantity: quantity("source_quantity").notNull(),
    configuredYield: quantity("configured_yield"),
    actualYield: quantity("actual_yield").notNull(),
    lossQuantity: quantity("loss_quantity").notNull(),
    payload: text("payload").notNull(),
    consumedValue: money("consumed_value"),
    outputValue: money("output_value"),
    lossValue: money("loss_value"),
    valuationStatus: text("valuation_status")
      .$type<ConversionValuationStatus>()
      .notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("portion_conversion_sequence_uidx").on(table.sequence),
    index("portion_conversion_source_idx").on(table.sourceItemId),
    index("portion_conversion_output_idx").on(table.outputItemId),
    check(
      "portion_conversion_source_quantity_check",
      sql`${exactNumber(table.sourceQuantity)} > 0`
    ),
    check(
      "portion_conversion_actual_yield_check",
      sql`${exactNumber(table.actualYield)} >= 0`
    ),
    check(
      "portion_conversion_loss_quantity_check",
      sql`${exactNumber(table.lossQuantity)} >= 0`
    ),
    check(
      "portion_conversion_valuation_status_check",
      sql`${table.valuationStatus} in ('complete', 'incomplete')`
    ),
  ]
);

export const portionConversionOutput = sqliteTable(
  "portion_conversion_output",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    conversionId: text("conversion_id")
      .notNull()
      .references(() => portionConversion.id),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    lotId: text("lot_id").references(() => stockLot.id),
    quantity: quantity("quantity").notNull(),
    unitCost: money("unit_cost"),
    value: money("value"),
    compatibilityIdentity: text("compatibility_identity").notNull(),
    sourceLotIds: json("source_lot_ids").$type<string[]>().notNull(),
  },
  (table) => [
    index("portion_conversion_output_conversion_idx").on(table.conversionId),
    index("portion_conversion_output_item_idx").on(table.itemId),
    check(
      "portion_conversion_output_quantity_check",
      sql`${exactNumber(table.quantity)} > 0`
    ),
  ]
);
