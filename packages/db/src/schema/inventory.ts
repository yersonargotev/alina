import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

import {
  boolean,
  date,
  exactNumber,
  exactlyOneSet,
  json,
  money,
  nowMs,
  quantity,
  randomRevision,
  sequence,
  timestamp,
} from "./columns";
import { orderItem } from "./orders";

export const stockItem = sqliteTable("stock_item", {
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
  purchaseUnits: json("purchase_units")
    .$type<{ name: string; factor: string }[]>()
    .notNull(),
  archived: boolean("archived").notNull().default(false),
  physicalQuantity: quantity("physical_quantity").notNull().default("0"),
  stockValue: money("stock_value").default("0"),
  averageCost: money("average_cost").default("0"),
  revision: text("revision").notNull().default(randomRevision),
  createdAt: timestamp("created_at").notNull().default(nowMs),
});
export const stockReceipt = sqliteTable(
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
    effectiveAt: timestamp("effective_at").notNull().default(nowMs),
    source: text("source").notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("stock_receipt_sequence_uidx").on(table.sequence),
    index("stock_receipt_item_idx").on(table.itemId),
  ]
);
export const stockLot = sqliteTable(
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
);
export const stockRemoval = sqliteTable(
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
    effectiveAt: timestamp("effective_at").notNull().default(nowMs),
    correctsRemovalId: text("corrects_removal_id").references(
      (): AnySQLiteColumn => stockRemoval.id
    ),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("stock_removal_sequence_uidx").on(table.sequence),
    index("stock_removal_item_idx").on(table.itemId),
    index("stock_removal_lot_idx").on(table.lotId),
    // One audited correction per removal; NULL (ordinary removals) stays unrestricted.
    uniqueIndex("stock_removal_corrects_removal_uidx").on(
      table.correctsRemovalId
    ),
  ]
);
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

export const stockCorrection = sqliteTable(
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
    before: json("before").$type<StockCorrectionSnapshot>().notNull(),
    after: json("after").$type<StockCorrectionSnapshot>().notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("stock_correction_sequence_uidx").on(table.sequence),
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
);

export const stockReservation = sqliteTable(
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
    quantity: quantity("quantity").notNull(),
    status: text("status")
      .$type<"active" | "released" | "consumed" | "shortage">()
      .notNull(),
    actorId: text("actor_id").notNull(),
    resolvedAt: timestamp("resolved_at"),
    resolvedBy: text("resolved_by"),
    resolutionReason: text("resolution_reason"),
    replacesReservationId: text("replaces_reservation_id").references(
      (): AnySQLiteColumn => stockReservation.id
    ),
    plannedUseDate: date("planned_use_date"),
    createdAt: timestamp("created_at").notNull().default(nowMs),
  },
  (table) => [
    index("stock_reservation_item_idx").on(table.itemId),
    index("stock_reservation_order_item_idx").on(table.orderItemId),
    check(
      "stock_reservation_quantity_check",
      sql`${exactNumber(table.quantity)} > 0`
    ),
    check(
      "stock_reservation_status_check",
      sql`${table.status} in ('active', 'released', 'consumed', 'shortage')`
    ),
  ]
);

export const stockMovement = sqliteTable(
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
      (): AnySQLiteColumn => stockReservation.id
    ),
    productionId: text("production_id"),
    conversionId: text("conversion_id"),
    quantity: quantity("quantity").notNull(),
    value: money("value"),
    unitCost: money("unit_cost"),
    currency: text("currency").notNull().default("USD"),
    lotId: text("lot_id").references(() => stockLot.id),
    effectiveAt: timestamp("effective_at").notNull().default(nowMs),
    reason: text("reason").notNull().default("receipt"),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("stock_movement_sequence_uidx").on(table.sequence),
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
);
