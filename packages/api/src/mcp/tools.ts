import { z } from "zod";

import { Exact } from "../lib/inventory/decimal";
import { encargoStageOf } from "../lib/inventory/encargos";
import type { EncargoSnapshot } from "../lib/inventory/encargos";
import { encargoStages } from "../lib/inventory/validation";
import type { appRouter } from "../routers";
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
  input: Input;
  /** Always carries ids; money and quantities as exact decimal strings */
  output: Output;
  annotations: AgentToolAnnotations;
  /** Orchestrates existing procedures; holds no business rules */
  run: (
    caller: AgentCaller,
    input: z.output<Input>
  ) => Promise<z.input<Output>>;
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
    const output = spec.output.parse(
      await spec.run(caller, spec.input.parse(args))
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

const categorySchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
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
      category.isActive ? category.name : `${category.name} (inactive)`
    );
    const noun = categories.length === 1 ? "category" : "categories";
    return `${categories.length} ${noun}: ${names.join(", ")}.`;
  },
});

const categoryColor = z
  .string()
  .describe('Color shown for the category, as a hex code such as "#E07A5F"');

export const createCategory = defineTool({
  name: "create_category",
  title: "Create category",
  description:
    "Create a product category in the catalog. New categories are active and appear at the start of the menu unless sortOrder says otherwise.",
  input: z.object({
    name: z.string().describe("Category name, up to 50 characters"),
    color: categoryColor.optional(),
    sortOrder: z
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
    isActive: z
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
    `Updated category ${category.name}${category.isActive ? "" : " (inactive)"}.`,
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

const productSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  sellingPrice,
  categoryId: z.string(),
  isAvailable: z
    .boolean()
    .describe("Whether the product is offered for sale right now"),
  fulfillmentMode: z
    .enum(["kitchen_required", "ready_to_serve"])
    .describe(
      "Whether the product requires kitchen preparation or can be handed over directly"
    ),
});

const optionSchema = z.object({
  id: z.string(),
  optionGroupId: z.string(),
  name: z.string(),
  priceEffect,
  isAvailable: z.boolean(),
});

const optionGroupSchema = z.object({
  id: z.string(),
  productId: z.string(),
  name: z.string(),
  minSelect: z
    .number()
    .int()
    .describe("Fewest options a customer must choose from the group"),
  maxSelect: z
    .number()
    .int()
    .describe("Most options a customer may choose from the group"),
  isActive: z.boolean(),
});

/** A product row from the API, with its selling price as an exact amount */
const toProduct = <Row extends { price: number }>(row: Row) => ({
  ...row,
  sellingPrice: centsToAmount(row.price),
});

/** A modifier row from the API as a product option */
const toOption = <Row extends { groupId: string; priceDelta: number }>(
  row: Row
) => ({
  ...row,
  optionGroupId: row.groupId,
  priceEffect: centsToAmount(row.priceDelta),
});

const productLine = (product: { name: string; sellingPrice: string }) =>
  `${product.name} at ${product.sellingPrice}`;

export const searchProducts = defineTool({
  name: "search_products",
  title: "Search products",
  description:
    "Find products in the catalog by part of their name, by category, or both, with their selling price, product options and available units. Only products available for sale are returned unless onlyAvailable is false.",
  input: z.object({
    name: z
      .string()
      .optional()
      .describe("Part of the product name, in any letter case"),
    categoryId: id("category").optional(),
    onlyAvailable: z
      .boolean()
      .default(true)
      .describe("false also returns products that are not offered for sale"),
  }),
  output: z.object({
    products: z.array(
      productSchema.extend({
        category: z.object({ id: z.string(), name: z.string() }),
        optionGroups: z.array(
          optionGroupSchema.extend({ options: z.array(optionSchema) })
        ),
        availableUnits: z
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
    const noun = products.length === 1 ? "product" : "products";
    return `${products.length} ${noun}: ${products.map(productLine).join(", ")}.`;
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
    sellingPrice: moneyAmount,
    categoryId: id("category"),
    fulfillmentMode: z
      .enum(["kitchen_required", "ready_to_serve"])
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
    "Change a product's name, description, selling price or category. Only the fields you send change. A new selling price is recorded in the price history with the reason you give.",
  input: z.object({
    id: id("product"),
    name: z.string().optional().describe("New name, up to 100 characters"),
    description: z.string().optional(),
    sellingPrice: moneyAmount.optional(),
    reason: z
      .string()
      .optional()
      .describe("Why the selling price changes, kept in the price history"),
    categoryId: id("new category").optional(),
  }),
  output: z.object({ product: productSchema }),
  annotations: updating,
  run: async (caller, { sellingPrice: amount, ...input }) => ({
    product: toProduct(
      written(
        await caller.products.update({
          ...input,
          price: amount === undefined ? undefined : amountToCents(amount),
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
    isAvailable: z
      .boolean()
      .describe("true offers the product for sale; false withdraws it"),
  }),
  output: z.object({ product: productSchema }),
  annotations: updating,
  run: async (caller, input) => ({
    product: toProduct(written(await caller.products.update(input))),
  }),
  summarize: ({ product }) =>
    `${product.name} is ${product.isAvailable ? "available" : "not available"} for sale.`,
});

const selectionLimits = {
  minSelect: z
    .number()
    .int()
    .optional()
    .describe(
      "Fewest options a customer must choose; 0 makes the group optional"
    ),
  maxSelect: z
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
    productId: id("product"),
    name: z.string().describe("Group name, up to 100 characters"),
    ...selectionLimits,
  }),
  output: z.object({ optionGroup: optionGroupSchema }),
  annotations: creating,
  run: async (caller, input) => ({
    optionGroup: await caller.products.createModifierGroup(input),
  }),
  summarize: ({ optionGroup }) =>
    `Created option group ${optionGroup.name} (${optionGroup.id}).`,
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
    isActive: z
      .boolean()
      .optional()
      .describe("false stops offering the group's options"),
  }),
  output: z.object({ optionGroup: optionGroupSchema }),
  annotations: updating,
  run: async (caller, input) => ({
    optionGroup: written(await caller.products.updateModifierGroup(input)),
  }),
  summarize: ({ optionGroup }) =>
    `Updated option group ${optionGroup.name}${optionGroup.isActive ? "" : " (inactive)"}.`,
});

const optionLine = (option: { name: string; priceEffect: string }) =>
  `${option.name} (price effect ${option.priceEffect})`;

export const createOption = defineTool({
  name: "create_option",
  title: "Create option",
  description:
    "Add a product option to an option group, with the amount it adds to the product's selling price. Its initial price effect is recorded in the price history.",
  input: z.object({
    optionGroupId: id("option group"),
    name: z.string().describe("Option name, up to 100 characters"),
    priceEffect: moneyAmount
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
        priceDelta: amount === undefined ? undefined : amountToCents(amount),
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
    priceEffect: moneyAmount
      .optional()
      .describe(
        'New amount added to the selling price in US dollars as an exact decimal string, e.g. "3.00"'
      ),
    reason: z
      .string()
      .optional()
      .describe("Why the price effect changes, kept in the price history"),
    isAvailable: z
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
          priceDelta: amount === undefined ? undefined : amountToCents(amount),
        })
      )
    ),
  }),
  summarize: ({ option }) => `Updated option ${optionLine(option)}.`,
});

const optionalAmount = (cents: number | null) =>
  cents === null ? null : centsToAmount(cents);

export const getPriceHistory = defineTool({
  name: "get_price_history",
  title: "Get price history",
  description:
    "Read how a product's selling price and its options' price effects changed over time, newest first, with who changed them and why.",
  input: z.object({ productId: id("product") }),
  output: z.object({
    entries: z.array(
      z.object({
        id: z.string(),
        productId: z.string(),
        optionId: z
          .string()
          .nullable()
          .describe(
            "The option whose price effect changed; null for the product"
          ),
        subjectName: z
          .string()
          .describe("Product or option name when the change was made"),
        previousAmount: z
          .string()
          .nullable()
          .describe("Amount before the change; null for the initial amount"),
        newAmount: z.string(),
        currency: z.string(),
        reason: z.string().nullable(),
        actorId: z
          .string()
          .nullable()
          .describe("The staff member who made the change"),
        recordedAt: z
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
        `${entry.subjectName}: ${entry.previousAmount ?? "new"} -> ${entry.newAmount}`
    );
    const noun = entries.length === 1 ? "price change" : "price changes";
    return `${entries.length} ${noun}, newest first: ${lines.join("; ")}.`;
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
  availableQuantity: z
    .string()
    .describe(
      "Usable now: unexpired stock minus what is reserved for scheduled encargos"
    ),
  reservedQuantity: z.string(),
  expiredQuantity: z.string(),
  unknownExpiryQuantity: z
    .string()
    .describe("In lots whose expiry date was not recorded; not usable"),
  lowStockThreshold: z.string(),
  lowStock: z.boolean(),
  lotTracked: z.boolean(),
  expiryTracked: z.boolean(),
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
    includeArchived: z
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
        `${item.name}: ${displayQuantity(item.availableQuantity)} ${item.unit} available${item.lowStock ? " (low stock)" : ""}`
    );
    const noun = items.length === 1 ? "stock item" : "stock items";
    return [`${items.length} ${noun}:`, ...lines].join("\n");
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
  receivedQuantity: z.string(),
  remainingQuantity: z.string(),
  receivedDate: z.string(),
  expiryDate: z.string().nullable(),
  status: z
    .enum(["usable", "expired", "unknown_expiry"])
    .describe(
      "Whether the lot can be used: expired lots and lots of an expiry-tracked item without an expiry date cannot"
    ),
  expiresSoon: z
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
    const header = `${item.name}: ${displayQuantity(item.availableQuantity)} ${item.unit} available.`;
    if (lots.length === 0) {
      return `${header} No lots with stock.`;
    }
    const lines = lots.map((lot) => {
      const expiry = lot.expiryDate
        ? `expires ${lot.expiryDate}`
        : "no expiry date";
      const flag = lot.status === "usable" ? "" : ` (${lot.status})`;
      return `${lot.label}: ${displayQuantity(lot.remainingQuantity)} ${item.unit}, ${expiry}${flag}`;
    });
    return [header, ...lines].join("\n");
  },
});

const recipeRole = z.enum(["ingredient", "packaging", "prepared_component"]);

export const getRecipe = defineTool({
  name: "get_recipe",
  title: "Get recipe",
  description:
    "Show a product's published recipe: the stock items one batch consumes, how many units of the output item a batch yields, and how each product option adds, removes or substitutes an item. Products sold from direct stock or untracked have no recipe; their inventoryPolicy says so. Take the product id from search_products.",
  input: z.object({ productId: z.string().describe("Product id") }),
  output: z.object({
    productId: z.string(),
    inventoryPolicy: z
      .enum(["untracked", "direct_stock", "recipe", "legacy"])
      .describe(
        "How selling the product consumes stock; legacy products still count units on the product itself"
      ),
    recipeStatus: z
      .enum(["valid", "invalid", "missing"])
      .nullable()
      .describe("null when the product does not use a recipe"),
    revisionId: z.string().nullable(),
    yieldQuantity: z
      .string()
      .nullable()
      .describe("Units of the output item one batch produces"),
    outputItemId: z.string().nullable(),
    components: z.array(
      z.object({
        itemId: z.string(),
        itemName: z.string(),
        unit: stockUnit,
        quantity: z.string().describe("Consumed per batch"),
        role: recipeRole,
      })
    ),
    optionEffects: z.array(
      z.object({
        modifierId: z.string(),
        modifierName: z.string(),
        kind: z.enum(["extra", "remove", "substitute"]),
        itemId: z.string().nullable().describe("Item added or substituted in"),
        targetItemId: z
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
        unit: effect.itemId ? unitOf(effect.itemId) : null,
      })),
    };
  },
  summarize: (recipe) => {
    if (recipe.inventoryPolicy !== "recipe") {
      return `The product uses no recipe (${recipe.inventoryPolicy}).`;
    }
    if (recipe.recipeStatus === "missing") {
      return "The product has no published recipe.";
    }
    const components = recipe.components.map(
      (component) =>
        `${displayQuantity(component.quantity)} ${component.unit} ${component.itemName}`
    );
    const lines = [
      `Recipe yielding ${displayQuantity(recipe.yieldQuantity ?? "0")}: ${components.join(", ")}.`,
      ...recipe.optionEffects.map(
        (effect) => `Option ${effect.modifierName}: ${effect.kind}.`
      ),
      ...recipe.issues,
    ];
    return lines.join("\n");
  },
});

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
        customerName: z.string(),
        fulfillmentDate: z.string(),
        preparationStatus: z.enum([
          "pending",
          "scheduled",
          "in_progress",
          "ready",
        ]),
      })
    ),
    products: z.array(
      z.object({
        productId: z.string(),
        productName: z.string(),
        quantity: z.string().describe("Units agreed across the encargos"),
      })
    ),
    items: z.array(
      z.object({
        itemId: z.string(),
        itemName: z.string(),
        unit: stockUnit,
        requiredQuantity: z.string(),
        consumedQuantity: z.string(),
        reservedQuantity: z.string(),
        pendingQuantity: z
          .string()
          .describe("Required but neither consumed nor reserved yet"),
        availableQuantity: z.string().describe("Usable and unreserved today"),
        shortageQuantity: z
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
    const noun = encargos.length === 1 ? "encargo" : "encargos";
    const lines = [
      `${encargos.length} open ${noun}.`,
      ...products.map((row) => `${row.quantity} x ${row.productName}`),
      ...items.map((row) => {
        const shortage = new Exact(row.shortageQuantity).gt(0)
          ? `, short ${displayQuantity(row.shortageQuantity)} ${row.unit}`
          : "";
        return `${row.itemName}: ${displayQuantity(row.requiredQuantity)} ${row.unit} required${shortage}`;
      }),
    ];
    return lines.join("\n");
  },
});

// Encargos (advance orders). Refunds, cancelling prepared encargos, kitchen
// preparation steps, dispatch and handover stay outside the agent surface.

const operationId = z
  .string()
  .describe(
    "A UUID you generate once for this intended operation. Send the same operation_id when you retry it, and a new one for a different operation."
  );

const isoDate = (what: string) => z.string().describe(`${what} as YYYY-MM-DD`);

const encargoLine = z.object({
  productId: z.string().describe("The product's id"),
  quantity: z.number().int().describe("Units of the product"),
  optionIds: z
    .array(z.string())
    .optional()
    .describe("Ids of the chosen product options (modifiers)"),
  agreedUnitPrice: moneyAmount
    .optional()
    .describe(
      "Price agreed with the customer for one unit, options included, as a decimal string. Omit it to use the catalog price."
    ),
  notes: z.string().optional().describe("Notes for this line"),
});
type EncargoLineArgs = z.output<typeof encargoLine>;

const toLineInput = (line: EncargoLineArgs) => ({
  productId: line.productId,
  quantity: line.quantity,
  notes: line.notes,
  modifiers: line.optionIds?.map((modifierId) => ({ modifierId })),
  agreedUnitPrice:
    line.agreedUnitPrice === undefined
      ? undefined
      : amountToCents(line.agreedUnitPrice),
});

const revisionArgs = z.object({
  encargoId: id("encargo"),
  expectedRevisionId: z
    .string()
    .describe("The encargo's current revisionId, as get_encargo shows it"),
  lines: z
    .array(
      encargoLine.extend({
        orderItemId: z
          .string()
          .optional()
          .describe(
            "The orderItemId of the current line this one keeps or changes; omit it for a new line"
          ),
      })
    )
    .describe(
      "Every line of the new agreement. A current line left out is cancelled."
    ),
  reason: z.string().optional().describe("Why the agreement changes"),
});

const toRevisionInput = (args: z.output<typeof revisionArgs>) => ({
  encargoId: args.encargoId,
  expectedRevisionId: args.expectedRevisionId,
  reason: args.reason,
  lines: args.lines.map((line) => ({
    ...toLineInput(line),
    orderItemId: line.orderItemId,
  })),
});

const encargoStatus = z
  .enum(encargoStages)
  .describe(
    "pending (not scheduled yet), scheduled, in_progress, ready, dispatched, completed (handed over) or cancelled"
  );

const encargoView = z.object({
  id: z.string(),
  orderId: z.string(),
  status: encargoStatus,
  customerName: z.string(),
  customerPhone: z.string(),
  fulfillmentDate: z.string(),
  fulfillmentChannel: z.enum(["pickup", "delivery"]),
  deliveryAddress: z.string().nullable(),
  deliveryDetails: z.string().nullable(),
  notes: z.string().nullable(),
  confirmedAt: z.string(),
  revisionId: z.string(),
  revisionNumber: z.number().int(),
  preparation: z.object({
    status: z.enum(["pending", "scheduled", "in_progress", "ready"]),
    plannedPreparationDate: z.string().nullable(),
    covered: z
      .boolean()
      .describe("Whether reserved stock covers every requirement"),
  }),
  cancellationReason: z.string().nullable(),
  lines: z.array(
    z.object({
      orderItemId: z.string(),
      productId: z.string(),
      productName: z.string(),
      quantity: z.number().int(),
      unitPrice: z.string(),
      lineTotal: z.string(),
      options: z.array(
        z.object({
          modifierId: z.string().nullable(),
          name: z.string(),
          priceDelta: z.string(),
        })
      ),
    })
  ),
  payment: z.object({
    status: z.enum(["unpaid", "partial", "paid"]),
    totalAmount: z.string(),
    paidAmount: z.string(),
    refundedAmount: z.string(),
    balance: z.string(),
    payments: z.array(
      z.object({
        id: z.string(),
        kind: z.enum(["payment", "refund"]),
        amount: z.string(),
        paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]),
        collectionChannel: z.enum(["pickup", "delivery"]),
        occurredAt: z.string(),
        reference: z.string().nullable(),
      })
    ),
  }),
  shortages: z
    .array(
      z.object({
        itemId: z.string(),
        itemName: z.string(),
        requiredQuantity: z.string(),
        availableQuantity: z.string(),
        shortageQuantity: z.string(),
      })
    )
    .describe("Stock items the encargo needs more of than is available"),
});

const toEncargoView = (
  encargo: EncargoSnapshot
): z.input<typeof encargoView> => ({
  ...encargo,
  status: encargoStageOf(encargo),
  confirmedAt: encargo.confirmation.at.toISOString(),
  revisionId: encargo.agreement.revisionId,
  revisionNumber: encargo.agreement.revisionNumber,
  cancellationReason: encargo.cancellation.reason,
  lines: encargo.agreement.lines.map((line) => ({
    ...line,
    unitPrice: centsToAmount(line.unitPrice),
    lineTotal: centsToAmount(line.unitPrice * line.quantity),
    options: line.options.map((option) => ({
      ...option,
      priceDelta: centsToAmount(option.priceDelta),
    })),
  })),
  payment: {
    status: encargo.payment.status,
    totalAmount: centsToAmount(encargo.payment.totalAmount),
    paidAmount: centsToAmount(encargo.payment.paidAmount),
    refundedAmount: centsToAmount(encargo.payment.refundedAmount),
    balance: centsToAmount(encargo.payment.balance),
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

const summarizeEncargo = (encargo: z.output<typeof encargoView>) => {
  const shortages =
    encargo.shortages.length === 0
      ? ""
      : ` Short of ${encargo.shortages.map((item) => item.itemName).join(", ")}.`;
  return `Encargo ${encargo.id} for ${encargo.customerName} on ${encargo.fulfillmentDate} (${encargo.fulfillmentChannel}), ${encargo.status}: total ${encargo.payment.totalAmount}, paid ${encargo.payment.paidAmount}, balance ${encargo.payment.balance}.${shortages}`;
};

/** A tool whose procedure answers with the encargo it touched */
const encargoTool = <Input extends z.ZodObject>(spec: {
  name: string;
  title: string;
  description: string;
  input: Input;
  annotations: AgentToolAnnotations;
  run: (
    caller: AgentCaller,
    input: z.output<Input>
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
    "Find encargos by status, fulfillment date range and customer, latest fulfillment date first. Every filter is optional. Use get_encargo for an encargo's lines, payments and shortages.",
  input: z.object({
    status: encargoStatus.optional(),
    fulfillmentFrom: isoDate("Earliest fulfillment date").optional(),
    fulfillmentTo: isoDate("Latest fulfillment date").optional(),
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
        customerName: z.string(),
        customerPhone: z.string(),
        fulfillmentDate: z.string(),
        fulfillmentChannel: z.enum(["pickup", "delivery"]),
        status: encargoStatus,
        covered: z.boolean(),
        payment: z.object({
          status: z.enum(["unpaid", "partial", "paid"]),
          totalAmount: z.string(),
          paidAmount: z.string(),
          balance: z.string(),
        }),
      })
    ),
  }),
  annotations: readOnly,
  run: async (caller, input) => {
    const rows = await caller.encargos.list({
      status: input.status,
      fulfillmentFrom: input.fulfillmentFrom,
      fulfillmentTo: input.fulfillmentTo,
      customer: input.customer,
    });
    return {
      encargos: rows.map((row) => ({
        ...row,
        status: encargoStageOf(row),
        covered: row.preparation.covered,
        payment: {
          status: row.payment.status,
          totalAmount: centsToAmount(row.payment.totalAmount),
          paidAmount: centsToAmount(row.payment.paidAmount),
          balance: centsToAmount(row.payment.balance),
        },
      })),
    };
  },
  summarize: ({ encargos }) => {
    if (encargos.length === 0) {
      return "No encargos match.";
    }
    const noun = encargos.length === 1 ? "encargo" : "encargos";
    const rows = encargos.map(
      (row) =>
        `${row.fulfillmentDate} ${row.customerName} (${row.status}, balance ${row.payment.balance})`
    );
    return `${encargos.length} ${noun}: ${rows.join("; ")}.`;
  },
});

export const getEncargo = encargoTool({
  name: "get_encargo",
  title: "Get encargo",
  description:
    "Show an encargo in full: customer and delivery information, the current agreement's lines and revision, payments, balance and stock shortages.",
  input: z.object({ encargoId: id("encargo") }),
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
    customerName: z.string(),
    customerPhone: z.string(),
    fulfillmentDate: isoDate("The agreed fulfillment date"),
    fulfillmentChannel: z.enum(["pickup", "delivery"]),
    deliveryAddress: z
      .string()
      .optional()
      .describe("Required when fulfillmentChannel is delivery"),
    deliveryDetails: z.string().optional(),
    notes: z.string().optional(),
    lines: z.array(encargoLine),
  }),
  annotations: updating,
  run: async (caller, input) =>
    await caller.encargos.confirm({
      operationId: input.operation_id,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      fulfillmentDate: input.fulfillmentDate,
      fulfillmentChannel: input.fulfillmentChannel,
      deliveryAddress: input.deliveryAddress,
      deliveryDetails: input.deliveryDetails,
      notes: input.notes,
      items: input.lines.map(toLineInput),
    }),
});

export const quoteEncargoRevision = defineTool({
  name: "quote_encargo_revision",
  title: "Quote encargo revision",
  description:
    "Preview a change to an encargo's agreement without applying it: the line changes, the new total and remaining balance, and the stock shortages. Show it to the person, then apply it with revise_encargo.",
  input: revisionArgs,
  output: z.object({
    encargoId: z.string(),
    baseRevisionId: z.string(),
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
        orderItemId: z.string().nullable(),
        productId: z.string(),
        productName: z.string(),
        quantityBefore: z.number().int().nullable(),
        quantityAfter: z.number().int().nullable(),
        unitPriceBefore: z.string().nullable(),
        unitPriceAfter: z.string().nullable(),
      })
    ),
    payment: z.object({
      previousTotal: z.string(),
      nextTotal: z.string(),
      paidAmount: z.string(),
      remainingDue: z.string(),
      excessAmount: z.string().describe("What was paid beyond the new total"),
    }),
    shortages: z.array(
      z.object({
        itemId: z.string(),
        itemName: z.string(),
        requiredQuantity: z.string(),
        shortageQuantity: z.string(),
      })
    ),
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
    const changed = changes.filter((change) => change.kind !== "unchanged");
    const lines = changed.map(
      (change) => `${change.productName} ${change.kind}`
    );
    const short =
      shortages.length === 0
        ? ""
        : ` Short of ${shortages.map((item) => item.itemName).join(", ")}.`;
    return `Total ${payment.previousTotal} -> ${payment.nextTotal}, remaining due ${payment.remainingDue}. Changes: ${lines.join(", ") || "none"}.${short}`;
  },
});

export const reviseEncargo = encargoTool({
  name: "revise_encargo",
  title: "Revise encargo",
  description:
    "Apply a change to an encargo's agreement as a new revision, with the same lines you quoted with quote_encargo_revision. Fails if the encargo changed since expectedRevisionId.",
  input: revisionArgs.extend({ operation_id: operationId }),
  annotations: updating,
  run: async (caller, input) =>
    await caller.encargos.revise({
      ...toRevisionInput(input),
      operationId: input.operation_id,
    }),
});

export const recordEncargoPayment = encargoTool({
  name: "record_encargo_payment",
  title: "Record encargo payment",
  description:
    "Record a payment the customer made toward an encargo: an advance payment or a payment toward the balance. It goes into the open cash shift and cannot exceed the balance.",
  input: z.object({
    operation_id: operationId,
    encargoId: id("encargo"),
    amount: moneyAmount,
    paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]),
    collectionChannel: z
      .enum(["pickup", "delivery"])
      .describe("Where it was collected: at the store or on delivery"),
    collectorName: z
      .string()
      .optional()
      .describe("Who collected it; required for delivery"),
    reference: z.string().optional().describe("Transfer or voucher reference"),
    occurredAt: z
      .string()
      .optional()
      .describe("When it was paid, as an ISO date-time; defaults to now"),
  }),
  annotations: updating,
  run: async (caller, input) =>
    await caller.encargos.recordPayment({
      operationId: input.operation_id,
      encargoId: input.encargoId,
      amount: amountToCents(input.amount),
      paymentMethod: input.paymentMethod,
      collectionChannel: input.collectionChannel,
      collectorName: input.collectorName,
      reference: input.reference,
      occurredAt: input.occurredAt,
    }),
});

export const scheduleEncargo = encargoTool({
  name: "schedule_encargo",
  title: "Schedule encargo",
  description:
    "Schedule an encargo's preparation. This reserves the stock it requires; preparation.covered tells whether stock covers it.",
  input: z.object({
    operation_id: operationId,
    encargoId: id("encargo"),
    plannedPreparationDate: isoDate(
      "When it will be prepared, no later than the fulfillment date; defaults to the fulfillment date"
    ).optional(),
  }),
  annotations: updating,
  run: async (caller, input) =>
    await caller.encargos.schedule({
      operationId: input.operation_id,
      encargoId: input.encargoId,
      plannedPreparationDate: input.plannedPreparationDate,
    }),
});

export const cancelUnpreparedEncargo = encargoTool({
  name: "cancel_unprepared_encargo",
  title: "Cancel unprepared encargo",
  description:
    "Cancel an encargo whose preparation has not started, releasing its reserved stock. refundAmount authorizes returning that much of what was collected; the refund itself is paid out in Alina. Ask the person for explicit approval.",
  input: z.object({
    operation_id: operationId,
    encargoId: id("encargo"),
    reason: z.string().describe("Why it is cancelled"),
    refundAmount: moneyAmount.describe(
      'Amount of the collected payments to return, as a decimal string; "0" keeps everything collected'
    ),
  }),
  annotations: { ...updating, destructiveHint: true },
  run: async (caller, input) =>
    await caller.encargos.cancelUnprepared({
      operationId: input.operation_id,
      encargoId: input.encargoId,
      reason: input.reason,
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
