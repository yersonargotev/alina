import { fulfillmentModes } from "@alina/db/schema/enums";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { Exact } from "../lib/inventory/decimal";
import { encargoStageOf } from "../lib/inventory/encargos";
import type { EncargoSnapshot } from "../lib/inventory/encargos";
import {
  encargoPaymentStatus,
  encargoPreparationStatus,
  encargoStages,
  fulfillmentChannel,
  paymentMethod,
} from "../lib/inventory/validation";
import type { appRouter } from "../routers";
import { camelCaseKeys, snakeCaseKeys } from "./field-names";
import type { CamelCased } from "./field-names";
import { amountToCents, centsToAmount, moneyAmount } from "./money";

/** The API as the delegating person: every tool goes through its procedures */
export type AgentCaller = ReturnType<typeof appRouter.createCaller>;

/**
 * Hints an MCP client uses to decide what it may run without asking the
 * person. Every tool states all of them.
 */
export interface AgentToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: false;
}

interface AgentToolSpec<Input extends z.ZodObject, Output extends z.ZodObject> {
  /** English snake_case in the glossary's terms, e.g. `confirm_encargo` */
  name: string;
  title: string;
  description: string;
  /** snake_case fields, like the tool names */
  input: Input;
  /**
   * snake_case fields. Always carries ids; money and quantities as exact
   * decimal strings.
   */
  output: Output;
  annotations: AgentToolAnnotations;
  /**
   * Orchestrates existing procedures and holds no business rules. It speaks
   * the API's camelCase: it gets the input with camelCase keys, and the keys
   * of what it returns become snake_case before `output` parses it.
   */
  run: (
    caller: AgentCaller,
    input: CamelCased<z.output<Input>>
  ) => Promise<CamelCased<z.input<Output>>>;
  /** Short text shown next to the structured content */
  summarize: (output: z.output<Output>) => string;
}

/** A catalog entry as the MCP server registers it */
export interface AgentTool {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  output: z.ZodObject;
  annotations: AgentToolAnnotations;
  call: (
    caller: AgentCaller,
    args: unknown
  ) => Promise<{ structuredContent: Record<string, unknown>; text: string }>;
}

/**
 * Declares a tool. Its result is parsed with `output`, so `run` can return
 * procedure rows as they are and only the declared fields reach the agent.
 */
export const defineTool = <
  Input extends z.ZodObject,
  Output extends z.ZodObject,
>(
  spec: AgentToolSpec<Input, Output>
): AgentTool => ({
  name: spec.name,
  title: spec.title,
  description: spec.description,
  input: spec.input,
  output: spec.output,
  annotations: spec.annotations,
  call: async (caller, args) => {
    const input = camelCaseKeys(spec.input.parse(args));
    const output = spec.output.parse(
      snakeCaseKeys(await spec.run(caller, input))
    );
    return { structuredContent: output, text: spec.summarize(output) };
  },
});

/** A read that changes nothing and can be repeated freely */
export const readOnly: AgentToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** A write that adds a record: repeating it adds another one */
export const creating: AgentToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

/** A write that sets values: repeating it with the same input changes nothing more */
export const updating: AgentToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** A row a procedure returns after a successful write */
const written = <Row>(row: Row | undefined) => {
  if (row === undefined) {
    throw new Error("The API returned no row for a successful write");
  }
  return row;
};

const id = (what: string) => z.string().describe(`The ${what}'s id`);

/** "1 category", "3 categories" */
const pluralize = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

/** An agent's optional amount as API cents */
const optionalCents = (amount: string | undefined) =>
  amount === undefined ? undefined : amountToCents(amount);

/** Optional API cents as an exact amount */
const optionalAmount = (cents: number | null) =>
  cents === null ? null : centsToAmount(cents);

/** A whole-unit quantity from the API as an exact decimal string */
const optionalQuantity = (quantity: number | null) =>
  quantity === null ? null : String(quantity);

const categorySchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  sort_order: z.number().int(),
  is_active: z.boolean(),
});

export const listCategories = defineTool({
  name: "list_categories",
  title: "List categories",
  description:
    "List the catalog's product categories in menu order, inactive ones included. Use a category's id to find or assign its products.",
  input: z.object({}),
  output: z.object({ categories: z.array(categorySchema) }),
  annotations: readOnly,
  run: async (caller) => ({ categories: await caller.categories.list() }),
  summarize: ({ categories }) => {
    if (categories.length === 0) {
      return "No categories.";
    }
    const names = categories.map((category) =>
      category.is_active ? category.name : `${category.name} (inactive)`
    );
    return `${pluralize(categories.length, "category", "categories")}: ${names.join(", ")}.`;
  },
});

const categoryColor = z
  .string()
  .describe('Color shown for the category, as a hex code such as "#E07A5F"');

export const createCategory = defineTool({
  name: "create_category",
  title: "Create category",
  description:
    "Create a product category in the catalog. New categories are active and appear at the start of the menu unless sort_order says otherwise.",
  input: z.object({
    name: z.string().describe("Category name, up to 50 characters"),
    color: categoryColor.optional(),
    sort_order: z
      .number()
      .int()
      .optional()
      .describe("Position in the menu, from 0"),
  }),
  output: z.object({ category: categorySchema }),
  annotations: creating,
  run: async (caller, input) => ({
    category: written(await caller.categories.create(input)),
  }),
  summarize: ({ category }) =>
    `Created category ${category.name} (${category.id}).`,
});

export const updateCategory = defineTool({
  name: "update_category",
  title: "Update category",
  description:
    "Rename a product category, change its color, or activate or deactivate it. Only the fields you send change.",
  input: z.object({
    id: id("category"),
    name: z.string().optional().describe("New name, up to 50 characters"),
    color: categoryColor.optional(),
    is_active: z
      .boolean()
      .optional()
      .describe("false hides the category from the menu"),
  }),
  output: z.object({ category: categorySchema }),
  annotations: updating,
  run: async (caller, input) => ({
    category: written(await caller.categories.update(input)),
  }),
  summarize: ({ category }) =>
    `Updated category ${category.name}${category.is_active ? "" : " (inactive)"}.`,
});

const sellingPrice = z
  .string()
  .describe(
    'Selling price in US dollars as an exact decimal string, e.g. "12.50"'
  );
const priceEffect = z
  .string()
  .describe(
    'Amount the option adds to the selling price, in US dollars as an exact decimal string; "0.00" for none, negative to discount'
  );
const fulfillmentMode = z
  .enum(fulfillmentModes)
  .describe(
    "kitchen_required if the kitchen prepares the product; ready_to_serve if it is handed over as is"
  );

const productSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  selling_price: sellingPrice,
  category_id: z.string(),
  is_available: z
    .boolean()
    .describe("Whether the product is offered for sale right now"),
  fulfillment_mode: fulfillmentMode,
});

const optionSchema = z.object({
  id: z.string(),
  option_group_id: z.string(),
  name: z.string(),
  price_effect: priceEffect,
  is_available: z.boolean(),
});

const optionGroupSchema = z.object({
  id: z.string(),
  product_id: z.string(),
  name: z.string(),
  min_select: z
    .number()
    .int()
    .describe("Fewest options a customer must choose from the group"),
  max_select: z
    .number()
    .int()
    .describe("Most options a customer may choose from the group"),
  is_active: z.boolean(),
});

/** A product row from the API, with its selling price as an exact amount */
const toProduct = <Row extends { price: number }>(row: Row) => ({
  ...row,
  sellingPrice: centsToAmount(row.price),
});

/** A product option row from the API (the API calls it a modifier) */
const toOption = <Row extends { groupId: string; priceDelta: number }>(
  row: Row
) => ({
  ...row,
  optionGroupId: row.groupId,
  priceEffect: centsToAmount(row.priceDelta),
});

const productLine = (product: { name: string; selling_price: string }) =>
  `${product.name} at ${product.selling_price}`;

export const searchProducts = defineTool({
  name: "search_products",
  title: "Search products",
  description:
    "Find products in the catalog by part of their name, by category, or both, with their selling price, product options and available units. Only products available for sale are returned unless only_available is false.",
  input: z.object({
    name: z
      .string()
      .optional()
      .describe("Part of the product name, in any letter case"),
    category_id: id("category").optional(),
    only_available: z
      .boolean()
      .default(true)
      .describe("false also returns products that are not offered for sale"),
  }),
  output: z.object({
    products: z.array(
      productSchema.extend({
        category: z.object({ id: z.string(), name: z.string() }),
        option_groups: z.array(
          optionGroupSchema.extend({ options: z.array(optionSchema) })
        ),
        available_units: z
          .string()
          .nullable()
          .describe(
            "Units that available stock covers, or null when stock does not limit the product"
          ),
      })
    ),
  }),
  annotations: readOnly,
  run: async (caller, input) => ({
    products: (await caller.products.list(input)).map((row) => ({
      ...toProduct(row),
      optionGroups: row.modifierGroups.map((group) => ({
        ...group,
        options: group.modifiers.map(toOption),
      })),
    })),
  }),
  summarize: ({ products }) => {
    if (products.length === 0) {
      return "No products match.";
    }
    return `${pluralize(products.length, "product")}: ${products.map(productLine).join(", ")}.`;
  },
});

export const createProduct = defineTool({
  name: "create_product",
  title: "Create product",
  description:
    "Add a product to the catalog with its selling price and category. It starts available for sale, and its initial selling price is recorded in the price history.",
  input: z.object({
    name: z.string().describe("Product name, up to 100 characters"),
    description: z.string().optional(),
    selling_price: moneyAmount,
    category_id: id("category"),
    fulfillment_mode: fulfillmentMode
      .optional()
      .describe(
        "kitchen_required (the default) if the kitchen prepares it; ready_to_serve if it is handed over as is"
      ),
  }),
  output: z.object({ product: productSchema }),
  annotations: creating,
  run: async (caller, { sellingPrice: amount, ...input }) => ({
    product: toProduct(
      await caller.products.create({ ...input, price: amountToCents(amount) })
    ),
  }),
  summarize: ({ product }) =>
    `Created product ${productLine(product)} (${product.id}).`,
});

export const updateProduct = defineTool({
  name: "update_product",
  title: "Update product",
  description:
    "Change a product's name, description, selling price or category. Only the fields you send change. A new selling price is recorded in the price history with the reason you give. Use set_product_availability to offer or withdraw it.",
  input: z.object({
    id: id("product"),
    name: z.string().optional().describe("New name, up to 100 characters"),
    description: z.string().optional(),
    selling_price: moneyAmount.optional(),
    reason: z
      .string()
      .optional()
      .describe("Why the selling price changes, kept in the price history"),
    category_id: id("new category").optional(),
  }),
  output: z.object({ product: productSchema }),
  annotations: updating,
  run: async (caller, { sellingPrice: amount, ...input }) => ({
    product: toProduct(
      written(
        await caller.products.update({
          ...input,
          price: optionalCents(amount),
        })
      )
    ),
  }),
  summarize: ({ product }) => `Updated product ${productLine(product)}.`,
});

export const setProductAvailability = defineTool({
  name: "set_product_availability",
  title: "Set product availability",
  description:
    "Offer a product for sale again or stop offering it, without deleting it. Setting the availability it already has changes nothing.",
  input: z.object({
    id: id("product"),
    is_available: z
      .boolean()
      .describe("true offers the product for sale; false withdraws it"),
  }),
  output: z.object({ product: productSchema }),
  annotations: updating,
  run: async (caller, input) => {
    const current = (await caller.products.list({ onlyAvailable: false })).find(
      (row) => row.id === input.id
    );
    if (!current) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Producto no encontrado",
      });
    }
    // The API only toggles: toggle when the product is not already there.
    // Otherwise rewrite its name as it is, so the admin-only role check of a
    // catalog write still applies; no price changes, so no price history.
    const product = written(
      current.isAvailable === input.isAvailable
        ? await caller.products.update({ id: input.id, name: current.name })
        : await caller.products.toggleAvailability({ id: input.id })
    );
    return { product: toProduct(product) };
  },
  summarize: ({ product }) =>
    `${product.name} is ${product.is_available ? "available" : "not available"} for sale.`,
});

const selectionLimits = {
  min_select: z
    .number()
    .int()
    .optional()
    .describe(
      "Fewest options a customer must choose; 0 makes the group optional"
    ),
  max_select: z
    .number()
    .int()
    .optional()
    .describe("Most options a customer may choose, at least 1"),
};

export const createOptionGroup = defineTool({
  name: "create_option_group",
  title: "Create option group",
  description:
    "Add a group of product options to a product, such as sizes or fillings, with how many options a customer chooses from it (by default up to one, optional). Add its options with create_option.",
  input: z.object({
    product_id: id("product"),
    name: z.string().describe("Group name, up to 100 characters"),
    ...selectionLimits,
  }),
  output: z.object({ option_group: optionGroupSchema }),
  annotations: creating,
  run: async (caller, input) => ({
    optionGroup: await caller.products.createModifierGroup(input),
  }),
  summarize: ({ option_group: group }) =>
    `Created option group ${group.name} (${group.id}).`,
});

export const updateOptionGroup = defineTool({
  name: "update_option_group",
  title: "Update option group",
  description:
    "Rename a group of product options, change how many options a customer chooses from it, or activate or deactivate it. Only the fields you send change.",
  input: z.object({
    id: id("option group"),
    name: z.string().optional().describe("New name, up to 100 characters"),
    ...selectionLimits,
    is_active: z
      .boolean()
      .optional()
      .describe("false stops offering the group's options"),
  }),
  output: z.object({ option_group: optionGroupSchema }),
  annotations: updating,
  run: async (caller, input) => ({
    optionGroup: written(await caller.products.updateModifierGroup(input)),
  }),
  summarize: ({ option_group: group }) =>
    `Updated option group ${group.name}${group.is_active ? "" : " (inactive)"}.`,
});

const optionLine = (option: { name: string; price_effect: string }) =>
  `${option.name} (price effect ${option.price_effect})`;

export const createOption = defineTool({
  name: "create_option",
  title: "Create option",
  description:
    "Add a product option to an option group, with the amount it adds to the product's selling price. Its initial price effect is recorded in the price history.",
  input: z.object({
    option_group_id: id("option group"),
    name: z.string().describe("Option name, up to 100 characters"),
    price_effect: moneyAmount
      .optional()
      .describe(
        'Amount added to the selling price in US dollars as an exact decimal string, e.g. "3.00"; omit for none'
      ),
  }),
  output: z.object({ option: optionSchema }),
  annotations: creating,
  run: async (caller, { optionGroupId, priceEffect: amount, ...input }) => ({
    option: toOption(
      await caller.products.createModifier({
        ...input,
        groupId: optionGroupId,
        priceDelta: optionalCents(amount),
      })
    ),
  }),
  summarize: ({ option }) =>
    `Created option ${optionLine(option)} (${option.id}).`,
});

export const updateOption = defineTool({
  name: "update_option",
  title: "Update option",
  description:
    "Rename a product option, change its price effect, or make it available or unavailable. Only the fields you send change. A new price effect is recorded in the price history with the reason you give.",
  input: z.object({
    id: id("option"),
    name: z.string().optional().describe("New name, up to 100 characters"),
    price_effect: moneyAmount
      .optional()
      .describe(
        'New amount added to the selling price in US dollars as an exact decimal string, e.g. "3.00"'
      ),
    reason: z
      .string()
      .optional()
      .describe("Why the price effect changes, kept in the price history"),
    is_available: z
      .boolean()
      .optional()
      .describe("false stops offering the option"),
  }),
  output: z.object({ option: optionSchema }),
  annotations: updating,
  run: async (caller, { priceEffect: amount, ...input }) => ({
    option: toOption(
      written(
        await caller.products.updateModifier({
          ...input,
          priceDelta: optionalCents(amount),
        })
      )
    ),
  }),
  summarize: ({ option }) => `Updated option ${optionLine(option)}.`,
});

export const getPriceHistory = defineTool({
  name: "get_price_history",
  title: "Get price history",
  description:
    "Read how a product's selling price and its options' price effects changed over time, newest first, with who changed them and why.",
  input: z.object({ product_id: id("product") }),
  output: z.object({
    entries: z.array(
      z.object({
        id: z.string(),
        product_id: z.string(),
        option_id: z
          .string()
          .nullable()
          .describe(
            "The option whose price effect changed; null for the product"
          ),
        subject_name: z
          .string()
          .describe("Product or option name when the change was made"),
        previous_amount: z
          .string()
          .nullable()
          .describe("Amount before the change; null for the initial amount"),
        new_amount: z.string(),
        currency: z.string(),
        reason: z.string().nullable(),
        actor_id: z
          .string()
          .nullable()
          .describe("The staff member who made the change"),
        recorded_at: z
          .string()
          .describe("When the change was recorded (ISO 8601)"),
      })
    ),
  }),
  annotations: readOnly,
  run: async (caller, input) => ({
    entries: (await caller.products.priceHistory(input)).map((row) => ({
      ...row,
      optionId: row.modifierId,
      previousAmount: optionalAmount(row.previousAmount),
      newAmount: centsToAmount(row.newAmount),
      recordedAt: row.recordedAt.toISOString(),
    })),
  }),
  summarize: ({ entries }) => {
    if (entries.length === 0) {
      return "No price changes recorded.";
    }
    const lines = entries.map(
      (entry) =>
        `${entry.subject_name}: ${entry.previous_amount ?? "new"} -> ${entry.new_amount}`
    );
    return `${pluralize(entries.length, "price change")}, newest first: ${lines.join("; ")}.`;
  },
});

/** A stock quantity without trailing zeros, for summaries: "1500.500000" -> "1500.5" */
const displayQuantity = (quantity: string) => new Exact(quantity).toString();

const stockUnit = z
  .enum(["g", "ml", "unit"])
  .describe("Canonical unit every quantity of the item is expressed in");

const stockItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  unit: stockUnit,
  available_quantity: z
    .string()
    .describe(
      "Usable now: unexpired stock minus what is reserved for scheduled encargos"
    ),
  reserved_quantity: z.string(),
  expired_quantity: z.string(),
  unknown_expiry_quantity: z
    .string()
    .describe("In lots whose expiry date was not recorded; not usable"),
  low_stock_threshold: z.string(),
  low_stock: z.boolean(),
  lot_tracked: z.boolean(),
  expiry_tracked: z.boolean(),
  archived: z.boolean(),
});

type StockBalance = Awaited<
  ReturnType<AgentCaller["inventory"]["list"]>
>[number];

const toStockItem = (balance: StockBalance) => ({
  ...balance,
  unit: balance.canonicalUnit,
  unknownExpiryQuantity: balance.unknownEligibilityQuantity,
});

export const listStockItems = defineTool({
  name: "list_stock_items",
  title: "List stock items",
  description:
    "List the stock items (ingredients, packaging and finished goods kept in inventory) with their available, reserved and expired quantities and a low-stock flag. Quantities are exact decimal strings in the item's unit. Use get_stock_item for an item's lots and expiry dates.",
  input: z.object({
    include_archived: z
      .boolean()
      .optional()
      .describe("Also list archived items; they are hidden by default"),
  }),
  output: z.object({ items: z.array(stockItemSchema) }),
  annotations: readOnly,
  run: async (caller, input) => ({
    items: (await caller.inventory.list(input)).map(toStockItem),
  }),
  summarize: ({ items }) => {
    if (items.length === 0) {
      return "No stock items.";
    }
    const lines = items.map(
      (item) =>
        `${item.name}: ${displayQuantity(item.available_quantity)} ${item.unit} available${item.low_stock ? " (low stock)" : ""}`
    );
    return [`${pluralize(items.length, "stock item")}:`, ...lines].join("\n");
  },
});

const lotStatus = {
  eligible: "usable",
  expired: "expired",
  unknown: "unknown_expiry",
} as const;

const stockLotSchema = z.object({
  id: z.string(),
  label: z.string(),
  received_quantity: z.string(),
  remaining_quantity: z.string(),
  received_date: z.string(),
  expiry_date: z.string().nullable(),
  status: z
    .enum(["usable", "expired", "unknown_expiry"])
    .describe(
      "Whether the lot can be used: expired lots and lots of an expiry-tracked item without an expiry date cannot"
    ),
  expires_soon: z
    .boolean()
    .describe("Usable, not empty, and expiring within the item's alert window"),
});

export const getStockItem = defineTool({
  name: "get_stock_item",
  title: "Get stock item",
  description:
    "Show one stock item's quantities and its lots that still hold stock, soonest expiry first, with each lot's remaining quantity, expiry date and whether it is usable or expires soon. Take the id from list_stock_items.",
  input: z.object({ id: id("stock item") }),
  output: z.object({
    item: stockItemSchema,
    lots: z.array(stockLotSchema),
  }),
  annotations: readOnly,
  run: async (caller, input) => {
    const detail = await caller.inventory.detail(input);
    return {
      item: toStockItem(detail),
      lots: detail.lots
        .filter((lot) => new Exact(lot.remainingQuantity).gt(0))
        .map((lot) => ({
          ...lot,
          receivedQuantity: lot.quantity,
          status: lotStatus[lot.eligibility],
          expiresSoon: lot.upcomingExpiry,
        })),
    };
  },
  summarize: ({ item, lots }) => {
    const header = `${item.name}: ${displayQuantity(item.available_quantity)} ${item.unit} available.`;
    if (lots.length === 0) {
      return `${header} No lots with stock.`;
    }
    const lines = lots.map((lot) => {
      const expiry = lot.expiry_date
        ? `expires ${lot.expiry_date}`
        : "no expiry date";
      const flag = lot.status === "usable" ? "" : ` (${lot.status})`;
      return `${lot.label}: ${displayQuantity(lot.remaining_quantity)} ${item.unit}, ${expiry}${flag}`;
    });
    return [header, ...lines].join("\n");
  },
});

const recipeRole = z.enum(["ingredient", "packaging", "prepared_component"]);

export const getRecipe = defineTool({
  name: "get_recipe",
  title: "Get recipe",
  description:
    "Show a product's published recipe: the stock items one batch consumes, how many units of the output item a batch yields, and how each product option adds, removes or substitutes an item. Products sold from direct stock or untracked have no recipe; their inventory_policy says so. Take the product id from search_products.",
  input: z.object({ product_id: id("product") }),
  output: z.object({
    product_id: z.string(),
    inventory_policy: z
      .enum(["untracked", "direct_stock", "recipe", "legacy"])
      .describe(
        "How selling the product consumes stock; legacy products still count units on the product itself"
      ),
    recipe_status: z
      .enum(["valid", "invalid", "missing"])
      .nullable()
      .describe("null when the product does not use a recipe"),
    revision_id: z.string().nullable(),
    yield_quantity: z
      .string()
      .nullable()
      .describe("Units of the output item one batch produces"),
    output_item_id: z.string().nullable(),
    components: z.array(
      z.object({
        item_id: z.string(),
        item_name: z.string(),
        unit: stockUnit,
        quantity: z.string().describe("Consumed per batch"),
        role: recipeRole,
      })
    ),
    option_effects: z.array(
      z.object({
        option_id: z.string(),
        option_name: z.string(),
        kind: z.enum(["extra", "remove", "substitute"]),
        item_id: z.string().nullable().describe("Item added or substituted in"),
        target_item_id: z
          .string()
          .nullable()
          .describe("Component removed or substituted out"),
        unit: stockUnit.nullable(),
        quantity: z.string().nullable(),
        role: recipeRole.nullable(),
      })
    ),
    issues: z
      .array(z.string())
      .describe("Why the recipe cannot be used, in Spanish"),
  }),
  annotations: readOnly,
  run: async (caller, { productId }) => {
    const [recipe, items] = await Promise.all([
      caller.inventory.recipe({ productId }),
      caller.inventory.list({ includeArchived: true }),
    ]);
    const units = new Map(items.map((item) => [item.id, item.canonicalUnit]));
    const unitOf = (itemId: string) => units.get(itemId) ?? "unit";
    return {
      ...recipe,
      productId,
      components: recipe.components.map((component) => ({
        ...component,
        unit: unitOf(component.itemId),
      })),
      optionEffects: recipe.optionEffects.map((effect) => ({
        ...effect,
        optionId: effect.modifierId,
        optionName: effect.modifierName,
        unit: effect.itemId ? unitOf(effect.itemId) : null,
      })),
    };
  },
  summarize: (recipe) => {
    if (recipe.inventory_policy !== "recipe") {
      return `The product uses no recipe (${recipe.inventory_policy}).`;
    }
    if (recipe.recipe_status === "missing") {
      return "The product has no published recipe.";
    }
    const components = recipe.components.map(
      (component) =>
        `${displayQuantity(component.quantity)} ${component.unit} ${component.item_name}`
    );
    const lines = [
      `Recipe yielding ${displayQuantity(recipe.yield_quantity ?? "0")}: ${components.join(", ")}.`,
      ...recipe.option_effects.map(
        (effect) => `Option ${effect.option_name}: ${effect.kind}.`
      ),
      ...recipe.issues,
    ];
    return lines.join("\n");
  },
});

/** " Short of Leche, Harina." when stock falls short; "" otherwise */
const shortageNote = (shortages: { item_name: string }[]) =>
  shortages.length === 0
    ? ""
    : ` Short of ${shortages.map((item) => item.item_name).join(", ")}.`;

export const previewFutureDemand = defineTool({
  name: "preview_future_demand",
  title: "Preview future demand",
  description:
    "Preview what open encargos (confirmed, not cancelled, not yet handed over) will need, optionally only those due in a fulfillment date range: the products and quantities agreed, and per stock item the quantity required, already consumed, reserved, still pending and what of the pending part today's available stock cannot cover (shortage). Use it to plan purchases and production.",
  input: z.object({
    from: z
      .string()
      .optional()
      .describe("First fulfillment date to include, YYYY-MM-DD"),
    to: z
      .string()
      .optional()
      .describe("Last fulfillment date to include, YYYY-MM-DD"),
  }),
  output: z.object({
    encargos: z.array(
      z.object({
        id: z.string(),
        customer_name: z.string(),
        fulfillment_date: z.string(),
        preparation_status: encargoPreparationStatus,
      })
    ),
    products: z.array(
      z.object({
        product_id: z.string(),
        product_name: z.string(),
        quantity: z.string().describe("Units agreed across the encargos"),
      })
    ),
    items: z.array(
      z.object({
        item_id: z.string(),
        item_name: z.string(),
        unit: stockUnit,
        required_quantity: z.string(),
        consumed_quantity: z.string(),
        reserved_quantity: z.string(),
        pending_quantity: z
          .string()
          .describe("Required but neither consumed nor reserved yet"),
        available_quantity: z.string().describe("Usable and unreserved today"),
        shortage_quantity: z
          .string()
          .describe("Pending quantity today's available stock cannot cover"),
      })
    ),
  }),
  annotations: readOnly,
  run: async (caller, input) => {
    const demand = await caller.inventory.futureDemand(input);
    return {
      ...demand,
      products: demand.products.map((row) => ({
        ...row,
        quantity: String(row.quantity),
      })),
    };
  },
  summarize: ({ encargos, products, items }) => {
    if (encargos.length === 0) {
      return "No open encargos in the range.";
    }
    const lines = [
      `${pluralize(encargos.length, "open encargo")}.`,
      ...products.map((row) => `${row.quantity} x ${row.product_name}`),
      ...items.map((row) => {
        const shortage = new Exact(row.shortage_quantity).gt(0)
          ? `, short ${displayQuantity(row.shortage_quantity)} ${row.unit}`
          : "";
        return `${row.item_name}: ${displayQuantity(row.required_quantity)} ${row.unit} required${shortage}`;
      }),
    ];
    return lines.join("\n");
  },
});

// Encargos (advance orders). Refunds, cancelling prepared encargos, kitchen
// preparation steps, dispatch and handover stay outside the agent surface.

const operationId = z
  .uuid()
  .describe(
    "A UUID you generate once for this intended operation. Send the same operation_id when you retry it, and a new one for a different operation."
  );

const isoDate = (what: string) => z.string().describe(`${what} as YYYY-MM-DD`);

const encargoLine = z.object({
  product_id: id("product"),
  quantity: z.number().int().describe("Units of the product"),
  option_ids: z
    .array(z.string())
    .optional()
    .describe("Ids of the chosen product options"),
  agreed_unit_price: moneyAmount
    .optional()
    .describe(
      "Price agreed with the customer for one unit, options included, as a decimal string. Omit it to use the catalog price."
    ),
  notes: z.string().optional().describe("Notes for this line"),
});

const toLineInput = ({
  optionIds,
  agreedUnitPrice,
  ...line
}: CamelCased<z.output<typeof encargoLine>>) => ({
  ...line,
  modifiers: optionIds?.map((modifierId) => ({ modifierId })),
  agreedUnitPrice: optionalCents(agreedUnitPrice),
});

const revisionArgs = z.object({
  encargo_id: id("encargo"),
  expected_revision_id: z
    .string()
    .describe("The encargo's current revision_id, as get_encargo shows it"),
  lines: z
    .array(
      encargoLine.extend({
        order_item_id: z
          .string()
          .optional()
          .describe(
            "The order_item_id of the current line this one keeps or changes; omit it for a new line"
          ),
      })
    )
    .describe(
      "Every line of the new agreement. A current line left out is cancelled."
    ),
  reason: z.string().optional().describe("Why the agreement changes"),
});

const toRevisionInput = ({
  lines,
  ...revision
}: CamelCased<z.output<typeof revisionArgs>>) => ({
  ...revision,
  lines: lines.map((line) => ({
    ...toLineInput(line),
    orderItemId: line.orderItemId,
  })),
});

const encargoStage = z
  .enum(encargoStages)
  .describe(
    "pending (not scheduled yet), scheduled, in_progress, ready, dispatched, completed (handed over) or cancelled"
  );

const paymentTotalsSchema = z.object({
  status: encargoPaymentStatus,
  total_amount: z.string(),
  paid_amount: z.string(),
  balance: z.string(),
});

/** An encargo's payment totals from the API, as exact amounts */
const toPaymentTotals = (payment: EncargoSnapshot["payment"]) => ({
  status: payment.status,
  totalAmount: centsToAmount(payment.totalAmount),
  paidAmount: centsToAmount(payment.paidAmount),
  balance: centsToAmount(payment.balance),
});

const shortageSchema = z.object({
  item_id: z.string(),
  item_name: z.string(),
  required_quantity: z.string(),
  shortage_quantity: z.string(),
});

const encargoView = z.object({
  id: z.string(),
  order_id: z.string(),
  stage: encargoStage,
  customer_name: z.string(),
  customer_phone: z.string(),
  fulfillment_date: z.string(),
  fulfillment_channel: fulfillmentChannel,
  delivery_address: z.string().nullable(),
  delivery_details: z.string().nullable(),
  notes: z.string().nullable(),
  confirmed_at: z.string(),
  revision_id: z.string(),
  revision_number: z.number().int(),
  preparation: z.object({
    status: encargoPreparationStatus,
    planned_preparation_date: z.string().nullable(),
    covered: z
      .boolean()
      .describe("Whether reserved stock covers every requirement"),
  }),
  cancellation_reason: z.string().nullable(),
  lines: z.array(
    z.object({
      order_item_id: z.string(),
      product_id: z.string(),
      product_name: z.string(),
      quantity: z.string(),
      unit_price: z.string(),
      line_total: z.string(),
      options: z.array(
        z.object({
          option_id: z.string().nullable(),
          option_name: z.string(),
          price_effect: z.string(),
        })
      ),
    })
  ),
  payment: paymentTotalsSchema.extend({
    refunded_amount: z.string(),
    payments: z.array(
      z.object({
        id: z.string(),
        kind: z.enum(["payment", "refund"]),
        amount: z.string(),
        payment_method: paymentMethod,
        collection_channel: fulfillmentChannel,
        occurred_at: z.string(),
        reference: z.string().nullable(),
      })
    ),
  }),
  shortages: z
    .array(shortageSchema.extend({ available_quantity: z.string() }))
    .describe("Stock items the encargo needs more of than is available"),
});

const toEncargoView = (
  encargo: EncargoSnapshot
): CamelCased<z.input<typeof encargoView>> => ({
  ...encargo,
  stage: encargoStageOf(encargo),
  confirmedAt: encargo.confirmation.at.toISOString(),
  revisionId: encargo.agreement.revisionId,
  revisionNumber: encargo.agreement.revisionNumber,
  cancellationReason: encargo.cancellation.reason,
  lines: encargo.agreement.lines.map((line) => ({
    ...line,
    quantity: String(line.quantity),
    unitPrice: centsToAmount(line.unitPrice),
    lineTotal: centsToAmount(line.unitPrice * line.quantity),
    options: line.options.map((option) => ({
      optionId: option.modifierId,
      optionName: option.name,
      priceEffect: centsToAmount(option.priceDelta),
    })),
  })),
  payment: {
    ...toPaymentTotals(encargo.payment),
    refundedAmount: centsToAmount(encargo.payment.refundedAmount),
    payments: encargo.payment.events.map((event) => ({
      ...event,
      amount: centsToAmount(event.amount),
      occurredAt: event.occurredAt.toISOString(),
    })),
  },
  shortages: encargo.requirements.filter((requirement) =>
    new Exact(requirement.shortageQuantity).gt(0)
  ),
});

const summarizeEncargo = (encargo: z.output<typeof encargoView>) =>
  `Encargo ${encargo.id} for ${encargo.customer_name} on ${encargo.fulfillment_date} (${encargo.fulfillment_channel}), ${encargo.stage}: total ${encargo.payment.total_amount}, paid ${encargo.payment.paid_amount}, balance ${encargo.payment.balance}.${shortageNote(encargo.shortages)}`;

/** A tool whose procedure answers with the encargo it touched */
const encargoTool = <Input extends z.ZodObject>(spec: {
  name: string;
  title: string;
  description: string;
  input: Input;
  annotations: AgentToolAnnotations;
  run: (
    caller: AgentCaller,
    input: CamelCased<z.output<Input>>
  ) => Promise<EncargoSnapshot>;
}) =>
  defineTool({
    ...spec,
    output: encargoView,
    run: async (caller, input) => toEncargoView(await spec.run(caller, input)),
    summarize: summarizeEncargo,
  });

export const findEncargos = defineTool({
  name: "find_encargos",
  title: "Find encargos",
  description:
    "Find encargos by stage, fulfillment date range and customer, latest fulfillment date first. Every filter is optional. Use get_encargo for an encargo's lines, payments and shortages.",
  input: z.object({
    stage: encargoStage.optional(),
    fulfillment_from: isoDate("Earliest fulfillment date").optional(),
    fulfillment_to: isoDate("Latest fulfillment date").optional(),
    customer: z
      .string()
      .optional()
      .describe(
        "Part of the customer's name (accents and case ignored) or phone"
      ),
  }),
  output: z.object({
    encargos: z.array(
      z.object({
        id: z.string(),
        customer_name: z.string(),
        customer_phone: z.string(),
        fulfillment_date: z.string(),
        fulfillment_channel: fulfillmentChannel,
        stage: encargoStage,
        covered: z.boolean(),
        payment: paymentTotalsSchema,
      })
    ),
  }),
  annotations: readOnly,
  run: async (caller, input) => ({
    encargos: (await caller.encargos.list(input)).map((row) => ({
      ...row,
      stage: encargoStageOf(row),
      covered: row.preparation.covered,
      payment: toPaymentTotals(row.payment),
    })),
  }),
  summarize: ({ encargos }) => {
    if (encargos.length === 0) {
      return "No encargos match.";
    }
    const rows = encargos.map(
      (row) =>
        `${row.fulfillment_date} ${row.customer_name} (${row.stage}, balance ${row.payment.balance})`
    );
    return `${pluralize(encargos.length, "encargo")}: ${rows.join("; ")}.`;
  },
});

export const getEncargo = encargoTool({
  name: "get_encargo",
  title: "Get encargo",
  description:
    "Show an encargo in full: customer and delivery information, the current agreement's lines and revision, payments, balance and stock shortages.",
  input: z.object({ encargo_id: id("encargo") }),
  annotations: readOnly,
  run: async (caller, input) =>
    await caller.encargos.detail({ id: input.encargoId }),
});

export const confirmEncargo = encargoTool({
  name: "confirm_encargo",
  title: "Confirm encargo",
  description:
    "Confirm a new encargo for a customer: there is no draft, so the encargo exists as soon as this succeeds. Confirming records the stock it requires and any shortage; stock is reserved later, when its preparation is scheduled. Ask the person to approve the details first.",
  input: z.object({
    operation_id: operationId,
    customer_name: z.string(),
    customer_phone: z.string(),
    fulfillment_date: isoDate("The agreed fulfillment date"),
    fulfillment_channel: fulfillmentChannel,
    delivery_address: z
      .string()
      .optional()
      .describe("Required when fulfillment_channel is delivery"),
    delivery_details: z.string().optional(),
    notes: z.string().optional(),
    lines: z.array(encargoLine),
  }),
  annotations: updating,
  run: async (caller, { lines, ...agreement }) =>
    await caller.encargos.confirm({
      ...agreement,
      items: lines.map(toLineInput),
    }),
});

export const quoteEncargoRevision = defineTool({
  name: "quote_encargo_revision",
  title: "Quote encargo revision",
  description:
    "Preview a change to an encargo's agreement without applying it: the line changes, the new total and remaining balance, and the stock shortages. Show it to the person, then apply it with revise_encargo.",
  input: revisionArgs,
  output: z.object({
    encargo_id: z.string(),
    base_revision_id: z.string(),
    changes: z.array(
      z.object({
        kind: z.enum([
          "unchanged",
          "added",
          "increased",
          "reduced",
          "cancelled",
          "replaced",
        ]),
        order_item_id: z.string().nullable(),
        product_id: z.string(),
        product_name: z.string(),
        quantity_before: z.string().nullable(),
        quantity_after: z.string().nullable(),
        unit_price_before: z.string().nullable(),
        unit_price_after: z.string().nullable(),
      })
    ),
    payment: z.object({
      previous_total: z.string(),
      next_total: z.string(),
      paid_amount: z.string(),
      remaining_due: z.string(),
      excess_amount: z.string().describe("What was paid beyond the new total"),
    }),
    shortages: z.array(shortageSchema),
  }),
  annotations: readOnly,
  run: async (caller, input) => {
    const { quote } = await caller.encargos.quoteRevision(
      toRevisionInput(input)
    );
    return {
      encargoId: input.encargoId,
      baseRevisionId: quote.baseRevisionId,
      changes: quote.changes.map((change) => ({
        ...change,
        quantityBefore: optionalQuantity(change.quantityBefore),
        quantityAfter: optionalQuantity(change.quantityAfter),
        unitPriceBefore: optionalAmount(change.unitPriceBefore),
        unitPriceAfter: optionalAmount(change.unitPriceAfter),
      })),
      payment: {
        previousTotal: centsToAmount(quote.payment.previousTotal),
        nextTotal: centsToAmount(quote.payment.nextTotal),
        paidAmount: centsToAmount(quote.payment.paidAmount),
        remainingDue: centsToAmount(quote.payment.remainingDue),
        excessAmount: centsToAmount(quote.payment.excessAmount),
      },
      shortages: quote.shortages,
    };
  },
  summarize: ({ changes, payment, shortages }) => {
    const lines = changes
      .filter((change) => change.kind !== "unchanged")
      .map((change) => `${change.product_name} ${change.kind}`);
    return `Total ${payment.previous_total} -> ${payment.next_total}, remaining due ${payment.remaining_due}. Changes: ${lines.join(", ") || "none"}.${shortageNote(shortages)}`;
  },
});

export const reviseEncargo = encargoTool({
  name: "revise_encargo",
  title: "Revise encargo",
  description:
    "Apply a change to an encargo's agreement as a new revision, with the same lines you quoted with quote_encargo_revision. Fails if the encargo changed since expected_revision_id.",
  input: revisionArgs.extend({ operation_id: operationId }),
  annotations: updating,
  run: async (caller, input) =>
    await caller.encargos.revise({
      ...toRevisionInput(input),
      operationId: input.operationId,
    }),
});

export const recordEncargoPayment = encargoTool({
  name: "record_encargo_payment",
  title: "Record encargo payment",
  description:
    "Record a payment the customer made toward an encargo: an advance payment or a payment toward the balance. It goes into the open cash shift and cannot exceed the balance.",
  input: z.object({
    operation_id: operationId,
    encargo_id: id("encargo"),
    amount: moneyAmount,
    payment_method: paymentMethod,
    collection_channel: fulfillmentChannel.describe(
      "Where it was collected: at the store or on delivery"
    ),
    collector_name: z
      .string()
      .optional()
      .describe("Who collected it; required for delivery"),
    reference: z.string().optional().describe("Transfer or voucher reference"),
    occurred_at: z
      .string()
      .optional()
      .describe("When it was paid, as an ISO date-time; defaults to now"),
  }),
  annotations: updating,
  run: async (caller, input) =>
    await caller.encargos.recordPayment({
      ...input,
      amount: amountToCents(input.amount),
    }),
});

export const scheduleEncargo = encargoTool({
  name: "schedule_encargo",
  title: "Schedule encargo",
  description:
    "Schedule an encargo's preparation. This reserves the stock it requires; preparation.covered tells whether stock covers it.",
  input: z.object({
    operation_id: operationId,
    encargo_id: id("encargo"),
    planned_preparation_date: isoDate(
      "When it will be prepared, no later than the fulfillment date; defaults to the fulfillment date"
    ).optional(),
  }),
  annotations: updating,
  run: async (caller, input) => await caller.encargos.schedule(input),
});

export const cancelUnpreparedEncargo = encargoTool({
  name: "cancel_unprepared_encargo",
  title: "Cancel unprepared encargo",
  description:
    "Cancel an encargo whose preparation has not started, releasing its reserved stock. refund_amount authorizes returning that much of what was collected; the refund itself is paid out in Alina. Ask the person for explicit approval.",
  input: z.object({
    operation_id: operationId,
    encargo_id: id("encargo"),
    reason: z.string().describe("Why it is cancelled"),
    refund_amount: moneyAmount.describe(
      'Amount of the collected payments to return, as a decimal string; "0" keeps everything collected'
    ),
  }),
  annotations: { ...updating, destructiveHint: true },
  run: async (caller, input) =>
    await caller.encargos.cancelUnprepared({
      ...input,
      refundAmount: amountToCents(input.refundAmount),
    }),
});

/** The curated tools agents see, in the order `tools/list` returns them */
export const agentTools: readonly AgentTool[] = [
  listCategories,
  createCategory,
  updateCategory,
  searchProducts,
  createProduct,
  updateProduct,
  setProductAvailability,
  createOptionGroup,
  updateOptionGroup,
  createOption,
  updateOption,
  getPriceHistory,
  listStockItems,
  getStockItem,
  previewFutureDemand,
  getRecipe,
  findEncargos,
  getEncargo,
  confirmEncargo,
  quoteEncargoRevision,
  reviseEncargo,
  recordEncargoPayment,
  scheduleEncargo,
  cancelUnpreparedEncargo,
];
