import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { stockItem, stockLot, stockReservation } from "./inventory";
import { orderItem } from "./orders";
import { product } from "./pos";
import { recipeRevision } from "./recipes";
import type { RecipeUnitFactor } from "./recipes";

const quantity = (name: string) => numeric(name, { precision: 20, scale: 6 });
const money = (name: string) => numeric(name, { precision: 28, scale: 10 });

export type ProductionStatus = "in_progress" | "completed";
export type ProductionValuationStatus = "complete" | "incomplete";

export const production = pgTable(
  "production",
  {
    id: text("id").primaryKey(),
    recipeRevisionId: text("recipe_revision_id")
      .notNull()
      .references(() => recipeRevision.id),
    productId: text("product_id")
      .notNull()
      .references(() => product.id),
    outputItemId: text("output_item_id")
      .notNull()
      .references(() => stockItem.id),
    compatibilityIdentity: text("compatibility_identity").notNull(),
    modifierIds: jsonb("modifier_ids").$type<string[]>().notNull(),
    quantity: quantity("quantity").notNull(),
    theoreticalOutput: quantity("theoretical_output").notNull(),
    status: text("status").$type<ProductionStatus>().notNull(),
    startPayload: text("start_payload").notNull(),
    completePayload: text("complete_payload"),
    completeOperationId: text("complete_operation_id"),
    consumedValue: money("consumed_value"),
    outputQuantity: quantity("output_quantity"),
    outputValue: money("output_value"),
    lossValue: money("loss_value"),
    valuationStatus: text("valuation_status")
      .$type<ProductionValuationStatus>()
      .notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: text("completed_by"),
    assignedOrderItemId: text("assigned_order_item_id").references(
      () => orderItem.id
    ),
  },
  (table) => [
    index("production_product_idx").on(table.productId),
    index("production_status_idx").on(table.status),
    index("production_assigned_order_item_idx").on(table.assignedOrderItemId),
    uniqueIndex("production_complete_operation_uidx").on(
      table.completeOperationId
    ),
    uniqueIndex("production_assigned_order_item_uidx")
      .on(table.assignedOrderItemId)
      .where(sql`${table.assignedOrderItemId} is not null`),
    check("production_quantity_check", sql`${table.quantity} > 0`),
    check(
      "production_theoretical_output_check",
      sql`${table.theoreticalOutput} > 0`
    ),
    check(
      "production_status_check",
      sql`${table.status} in ('in_progress', 'completed')`
    ),
    check(
      "production_valuation_status_check",
      sql`${table.valuationStatus} in ('complete', 'incomplete')`
    ),
  ]
).enableRLS();

export const orderItemRecipe = pgTable("order_item_recipe", {
  orderItemId: text("order_item_id")
    .primaryKey()
    .references(() => orderItem.id),
  recipeRevisionId: text("recipe_revision_id")
    .notNull()
    .references(() => recipeRevision.id),
  compatibilityIdentity: text("compatibility_identity").notNull(),
}).enableRLS();

export const productionInput = pgTable(
  "production_input",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    productionId: text("production_id")
      .notNull()
      .references(() => production.id),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    lotId: text("lot_id").references(() => stockLot.id),
    quantity: quantity("quantity").notNull(),
    role: text("role").notNull(),
    unitCost: money("unit_cost"),
    value: money("value"),
    unitFactor: jsonb("unit_factor").$type<RecipeUnitFactor | null>(),
    reservationId: text("reservation_id").references(() => stockReservation.id),
  },
  (table) => [
    index("production_input_production_idx").on(table.productionId),
    index("production_input_item_idx").on(table.itemId),
    check("production_input_quantity_check", sql`${table.quantity} > 0`),
  ]
).enableRLS();

export const productionOutput = pgTable(
  "production_output",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    productionId: text("production_id")
      .notNull()
      .references(() => production.id),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    lotId: text("lot_id").references(() => stockLot.id),
    quantity: quantity("quantity").notNull(),
    unitCost: money("unit_cost"),
    value: money("value"),
    compatibilityIdentity: text("compatibility_identity").notNull(),
    sourceLotIds: jsonb("source_lot_ids").$type<string[]>().notNull(),
  },
  (table) => [
    index("production_output_production_idx").on(table.productionId),
    index("production_output_item_idx").on(table.itemId),
    check("production_output_quantity_check", sql`${table.quantity} > 0`),
  ]
).enableRLS();
