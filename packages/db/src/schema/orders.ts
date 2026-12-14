import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { user } from "./auth";
import { enumCheck, nowMs, timestamp } from "./columns";
import {
  deliveryStatuses,
  fulfillmentModes,
  orderStatuses,
  preparationStatuses,
} from "./enums";
import { modifier, product, storeTable } from "./pos";

export const order = sqliteTable(
  "order",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tableId: text("table_id").references(() => storeTable.id),
    kind: text("kind").$type<"table" | "encargo">().notNull().default("table"),
    status: text("status", { enum: orderStatuses })
      .default("pending")
      .notNull(),
    waitressId: text("waitress_id")
      .notNull()
      .references(() => user.id),
    cashierId: text("cashier_id").references(() => user.id),
    paymentMethod: text("payment_method"),
    paidAt: timestamp("paid_at"),
    notes: text("notes"),
    totalAmount: integer("total_amount"),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
    updatedAt: timestamp("updated_at")
      .default(nowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("order_tableId_idx").on(table.tableId),
    index("order_status_idx").on(table.status),
    index("order_kind_idx").on(table.kind),
    index("order_waitressId_idx").on(table.waitressId),
    index("order_createdAt_idx").on(table.createdAt),
    check("order_kind_check", sql`${table.kind} in ('table', 'encargo')`),
    enumCheck("order_status_check", table.status, orderStatuses),
    check(
      "order_kind_table_check",
      sql`(${table.kind} = 'table' and ${table.tableId} is not null) or (${table.kind} = 'encargo' and ${table.tableId} is null)`
    ),
  ]
);

export const orderItem = sqliteTable(
  "order_item",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderId: text("order_id")
      .notNull()
      .references(() => order.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => product.id),
    quantity: integer("quantity").notNull().default(1),
    unitPrice: integer("unit_price").notNull(),
    currency: text("currency").notNull().default("USD"),
    removedAt: timestamp("removed_at"),
    productName: text("product_name"),
    productDescription: text("product_description"),
    fulfillmentMode: text("fulfillment_mode", { enum: fulfillmentModes })
      .default("kitchen_required")
      .notNull(),
    preparationStatus: text("preparation_status", {
      enum: preparationStatuses,
    })
      .default("pending")
      .notNull(),
    deliveryStatus: text("delivery_status", { enum: deliveryStatuses })
      .default("pending")
      .notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
  },
  (table) => [
    index("orderItem_orderId_idx").on(table.orderId),
    index("orderItem_preparationStatus_idx").on(table.preparationStatus),
    enumCheck(
      "order_item_fulfillment_mode_check",
      table.fulfillmentMode,
      fulfillmentModes
    ),
    enumCheck(
      "order_item_preparation_status_check",
      table.preparationStatus,
      preparationStatuses
    ),
    enumCheck(
      "order_item_delivery_status_check",
      table.deliveryStatus,
      deliveryStatuses
    ),
  ]
);

export const orderItemModifier = sqliteTable(
  "order_item_modifier",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orderItemId: text("order_item_id")
      .notNull()
      .references(() => orderItem.id, { onDelete: "cascade" }),
    modifierId: text("modifier_id").references(() => modifier.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    priceDelta: integer("price_delta").notNull(),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
  },
  (table) => [index("orderItemModifier_orderItemId_idx").on(table.orderItemId)]
);

export const orderRelations = relations(order, ({ one, many }) => ({
  table: one(storeTable, {
    fields: [order.tableId],
    references: [storeTable.id],
  }),
  waitress: one(user, {
    fields: [order.waitressId],
    references: [user.id],
    relationName: "orderWaitress",
  }),
  cashier: one(user, {
    fields: [order.cashierId],
    references: [user.id],
    relationName: "orderCashier",
  }),
  items: many(orderItem),
}));

export const orderItemRelations = relations(orderItem, ({ one, many }) => ({
  order: one(order, {
    fields: [orderItem.orderId],
    references: [order.id],
  }),
  product: one(product, {
    fields: [orderItem.productId],
    references: [product.id],
  }),
  modifiers: many(orderItemModifier),
}));

export const orderItemModifierRelations = relations(
  orderItemModifier,
  ({ one }) => ({
    orderItem: one(orderItem, {
      fields: [orderItemModifier.orderItemId],
      references: [orderItem.id],
    }),
    modifier: one(modifier, {
      fields: [orderItemModifier.modifierId],
      references: [modifier.id],
    }),
  })
);

export const storeTableRelations = relations(storeTable, ({ many }) => ({
  orders: many(order),
}));
