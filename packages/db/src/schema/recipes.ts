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
  nowMs,
  quantity,
  sequence,
  timestamp,
} from "./columns";
import { stockItem } from "./inventory";
import { product } from "./pos";

export type RecipeRole = "ingredient" | "packaging" | "prepared_component";
export type RecipeOptionKind = "extra" | "remove" | "substitute";

export interface RecipeUnitFactor {
  canonicalUnit: "g" | "ml" | "unit";
  increment: string;
  purchaseUnits: { name: string; factor: string }[];
}

export const recipeRevision = sqliteTable(
  "recipe_revision",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => product.id),
    payload: text("payload").notNull(),
    yieldQuantity: quantity("yield_quantity").notNull(),
    outputItemId: text("output_item_id")
      .notNull()
      .references(() => stockItem.id),
    compatibilityIdentity: text("compatibility_identity").notNull(),
    unitFactors: json("unit_factors")
      .$type<Record<string, RecipeUnitFactor>>()
      .notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull().default(nowMs),
    sequence: sequence(),
  },
  (table) => [
    uniqueIndex("recipe_revision_sequence_uidx").on(table.sequence),
    index("recipe_revision_product_idx").on(table.productId),
    index("recipe_revision_output_idx").on(table.outputItemId),
    check(
      "recipe_revision_yield_quantity_check",
      sql`${exactNumber(table.yieldQuantity)} > 0`
    ),
  ]
);

export const recipe = sqliteTable("recipe", {
  productId: text("product_id")
    .primaryKey()
    .references(() => product.id),
  currentRevisionId: text("current_revision_id")
    .notNull()
    .references(() => recipeRevision.id),
});

export const recipeRevisionComponent = sqliteTable(
  "recipe_revision_component",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    revisionId: text("revision_id")
      .notNull()
      .references(() => recipeRevision.id),
    itemId: text("item_id")
      .notNull()
      .references(() => stockItem.id),
    quantity: quantity("quantity").notNull(),
    role: text("role").$type<RecipeRole>().notNull(),
  },
  (table) => [
    index("recipe_revision_component_revision_idx").on(table.revisionId),
    index("recipe_revision_component_item_idx").on(table.itemId),
    check(
      "recipe_revision_component_quantity_check",
      sql`${exactNumber(table.quantity)} > 0`
    ),
    check(
      "recipe_revision_component_role_check",
      sql`${table.role} in ('ingredient', 'packaging', 'prepared_component')`
    ),
  ]
);

export const recipeRevisionOptionEffect = sqliteTable(
  "recipe_revision_option_effect",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    revisionId: text("revision_id")
      .notNull()
      .references(() => recipeRevision.id),
    modifierId: text("modifier_id").notNull(),
    modifierName: text("modifier_name").notNull(),
    kind: text("kind").$type<RecipeOptionKind>().notNull(),
    targetItemId: text("target_item_id").references(() => stockItem.id),
    itemId: text("item_id").references(() => stockItem.id),
    quantity: quantity("quantity"),
    role: text("role").$type<RecipeRole>(),
  },
  (table) => [
    index("recipe_revision_option_revision_idx").on(table.revisionId),
    check(
      "recipe_revision_option_effect_kind_check",
      sql`${table.kind} in ('extra', 'remove', 'substitute')`
    ),
    check(
      "recipe_revision_option_effect_quantity_check",
      sql`${table.quantity} is null or ${exactNumber(table.quantity)} > 0`
    ),
    check(
      "recipe_revision_option_effect_role_check",
      sql`${table.role} is null or ${table.role} in ('ingredient', 'packaging', 'prepared_component')`
    ),
  ]
);
