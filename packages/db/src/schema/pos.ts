import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { boolean, enumCheck, nowMs, timestamp } from "./columns";
import { fulfillmentModes } from "./enums";

export const category = sqliteTable("category", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  color: text("color"),
  sortOrder: integer("sort_order").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").default(nowMs).notNull(),
  updatedAt: timestamp("updated_at")
    .default(nowMs)
    .$onUpdate(() => new Date())
    .notNull(),
});

export const product = sqliteTable(
  "product",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text("name").notNull(),
    description: text("description"),
    price: integer("price").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => category.id),
    image: text("image"),
    isAvailable: boolean("is_available").default(true).notNull(),
    fulfillmentMode: text("fulfillment_mode", { enum: fulfillmentModes })
      .default("kitchen_required")
      .notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
    stockCount: integer("stock_count"),
    lowStockThreshold: integer("low_stock_threshold"),
    inventoryPolicy: text("inventory_policy").$type<
      "untracked" | "direct_stock" | "recipe"
    >(),
    updatedAt: timestamp("updated_at")
      .default(nowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("product_categoryId_idx").on(table.categoryId),
    enumCheck(
      "product_fulfillment_mode_check",
      table.fulfillmentMode,
      fulfillmentModes
    ),
    check(
      "product_inventory_policy_check",
      sql`${table.inventoryPolicy} is null or ${table.inventoryPolicy} in ('untracked', 'direct_stock', 'recipe')`
    ),
  ]
);

export const storeTable = sqliteTable("store_table", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  number: integer("number").notNull().unique(),
  label: text("label"),
  capacity: integer("capacity"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").default(nowMs).notNull(),
});

export const modifierGroup = sqliteTable(
  "modifier_group",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    productId: text("product_id")
      .notNull()
      .references(() => product.id),
    name: text("name").notNull(),
    minSelect: integer("min_select").default(0).notNull(),
    maxSelect: integer("max_select").default(1).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
    updatedAt: timestamp("updated_at")
      .default(nowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("modifierGroup_productId_idx").on(table.productId)]
);

export const modifier = sqliteTable(
  "modifier",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    groupId: text("group_id")
      .notNull()
      .references(() => modifierGroup.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    priceDelta: integer("price_delta").default(0).notNull(),
    isAvailable: boolean("is_available").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at").default(nowMs).notNull(),
  },
  (table) => [index("modifier_groupId_idx").on(table.groupId)]
);

export const categoryRelations = relations(category, ({ many }) => ({
  products: many(product),
}));

export const productRelations = relations(product, ({ one, many }) => ({
  category: one(category, {
    fields: [product.categoryId],
    references: [category.id],
  }),
  modifierGroups: many(modifierGroup),
}));

export const modifierGroupRelations = relations(
  modifierGroup,
  ({ one, many }) => ({
    product: one(product, {
      fields: [modifierGroup.productId],
      references: [product.id],
    }),
    modifiers: many(modifier),
  })
);

export const modifierRelations = relations(modifier, ({ one }) => ({
  group: one(modifierGroup, {
    fields: [modifier.groupId],
    references: [modifierGroup.id],
  }),
}));

// storeTableRelations is defined in orders.ts to avoid circular imports
