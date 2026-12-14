import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { orderItem } from "./orders";

const quantity = (name: string) => numeric(name, { precision: 20, scale: 6 });
const money = (name: string) => numeric(name, { precision: 28, scale: 10 });
// Portable form of Postgres num_nonnulls(...) = 1.
const exactlyOneSet = (...columns: AnyPgColumn[]) =>
  sql`(${sql.join(
    columns.map((column) => sql`cast(${column} is not null as integer)`),
    sql` + `
  )}) = 1`;
export const stockItem = pgTable("stock_item", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  canonicalUnit: text("canonical_unit").$type<"g" | "ml" | "unit">().notNull(),
  increment: quantity("increment").notNull(),
  lowStockThreshold: quantity("low_stock_threshold").notNull(),
  lotTracked: boolean("lot_tracked").notNull(),
  expiryTracked: boolean("expiry_tracked").notNull(),
  expiryAlertDays: integer("expiry_alert_days").notNull(),
  purchaseUnits: jsonb("purchase_units")
    .$type<{ name: string; factor: string }[]>()
    .notNull(),
  archived: boolean("archived").notNull().default(false),
  physicalQuantity: quantity("physical_quantity").notNull().default("0"),
  stockValue: money("stock_value").default("0"),
  averageCost: money("average_cost").default("0"),
  revision: text("revision")
    .notNull()
    .default(sql`cast(gen_random_uuid() as text)`),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}).enableRLS();
export const stockReceipt = pgTable(
  "stock_receipt",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    payload: text("payload").notNull(),
    enteredQuantity: quantity("entered_quantity").notNull(),
    purchaseUnit: text("purchase_unit").notNull(),
    factor: quantity("factor").notNull(),
    canonicalQuantity: quantity("canonical_quantity").notNull(),
    totalCost: money("total_cost"),
    unitCost: money("unit_cost"),
    currency: text("currency").notNull().default("USD"),
    effectiveAt: timestamp("effective_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    source: text("source").notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [index("stock_receipt_item_idx").on(table.itemId)]
).enableRLS();
export const stockLot = pgTable(
  "stock_lot",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    receiptId: text("receipt_id").references(() => stockReceipt.id),
    productionId: text("production_id"),
    conversionId: text("conversion_id"),
    label: text("label").notNull(),
    quantity: quantity("quantity").notNull(),
    remainingQuantity: quantity("remaining_quantity").notNull(),
    receivedDate: date("received_date").notNull(),
    expiryDate: date("expiry_date"),
  },
  (table) => [
    index("stock_lot_item_expiry_idx").on(table.itemId, table.expiryDate),
    index("stock_lot_receipt_idx").on(table.receiptId),
    index("stock_lot_production_idx").on(table.productionId),
    index("stock_lot_conversion_idx").on(table.conversionId),
    check(
      "stock_lot_origin_check",
      exactlyOneSet(table.receiptId, table.productionId, table.conversionId)
    ),
  ]
).enableRLS();
export const stockRemoval = pgTable(
  "stock_removal",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    lotId: text("lot_id").references(() => stockLot.id),
    payload: text("payload").notNull(),
    quantity: quantity("quantity").notNull(),
    reason: text("reason").$type<"waste" | "own_consumption">().notNull(),
    unitCost: money("unit_cost"),
    value: money("value"),
    currency: text("currency").notNull().default("USD"),
    effectiveAt: timestamp("effective_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    correctsRemovalId: text("corrects_removal_id").references(
      (): AnyPgColumn => stockRemoval.id
    ),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    index("stock_removal_item_idx").on(table.itemId),
    index("stock_removal_lot_idx").on(table.lotId),
    // One audited correction per removal; NULL (ordinary removals) stays unrestricted.
    uniqueIndex("stock_removal_corrects_removal_uidx").on(
      table.correctsRemovalId
    ),
  ]
).enableRLS();
export interface StockCorrectionSnapshot {
  availableQuantity: string;
  averageCost: string | null;
  commitments: {
    orderItemId: string;
    lotId: string | null;
    quantity: string;
    status: "active" | "shortage";
  }[];
  expiredQuantity: string;
  lots: {
    id: string;
    label: string;
    remainingQuantity: string;
    receivedDate: string;
    expiryDate: string | null;
    eligibility: "eligible" | "expired" | "unknown";
  }[];
  physicalQuantity: string;
  reservedQuantity: string;
  stockValue: string | null;
  unknownEligibilityQuantity: string;
}

export const stockCorrection = pgTable(
  "stock_correction",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    lotId: text("lot_id").references(() => stockLot.id),
    kind: text("kind").$type<"count" | "lot_dates" | "valuation">().notNull(),
    payload: text("payload").notNull(),
    reason: text("reason").notNull(),
    source: text("source").notNull(),
    before: jsonb("before").$type<StockCorrectionSnapshot>().notNull(),
    after: jsonb("after").$type<StockCorrectionSnapshot>().notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    index("stock_correction_item_idx").on(table.itemId),
    check(
      "stock_correction_kind_check",
      sql`${table.kind} in ('count', 'lot_dates', 'valuation')`
    ),
    check(
      "stock_correction_reason_check",
      sql`length(trim(${table.reason})) > 0`
    ),
    check(
      "stock_correction_source_check",
      sql`length(trim(${table.source})) > 0`
    ),
  ]
).enableRLS();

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
    check("stock_reservation_quantity_check", sql`${table.quantity} > 0`),
    check(
      "stock_reservation_status_check",
      sql`${table.status} in ('active', 'released', 'consumed', 'shortage')`
    ),
  ]
).enableRLS();

export const stockMovement = pgTable(
  "stock_movement",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    receiptId: text("receipt_id").references(() => stockReceipt.id),
    correctionId: text("correction_id").references(() => stockCorrection.id),
    removalId: text("removal_id").references(() => stockRemoval.id),
    orderItemId: text("order_item_id").references(() => orderItem.id),
    reservationId: text("reservation_id").references(
      (): AnyPgColumn => stockReservation.id
    ),
    productionId: text("production_id"),
    conversionId: text("conversion_id"),
    quantity: quantity("quantity").notNull(),
    value: money("value"),
    unitCost: money("unit_cost"),
    currency: text("currency").notNull().default("USD"),
    lotId: text("lot_id").references(() => stockLot.id),
    effectiveAt: timestamp("effective_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    reason: text("reason").notNull().default("receipt"),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    uniqueIndex("stock_movement_reservation_idx").on(table.reservationId),
    index("stock_movement_correction_idx").on(table.correctionId),
    index("stock_movement_item_idx").on(table.itemId),
    index("stock_movement_receipt_idx").on(table.receiptId),
    index("stock_movement_removal_idx").on(table.removalId),
    index("stock_movement_lot_idx").on(table.lotId),
    index("stock_movement_production_idx").on(table.productionId),
    index("stock_movement_conversion_idx").on(table.conversionId),
    check(
      "stock_movement_source_check",
      exactlyOneSet(
        table.receiptId,
        table.removalId,
        table.orderItemId,
        table.correctionId,
        table.productionId,
        table.conversionId
      )
    ),
  ]
).enableRLS();
