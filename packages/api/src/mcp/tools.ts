import { z } from "zod";

import { Exact } from "../lib/inventory/decimal";
import type { appRouter } from "../routers";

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
  input: z.object({ id: z.string().describe("Stock item id") }),
  output: z.object({
    item: stockItemSchema,
    lots: z.array(stockLotSchema),
  }),
  annotations: readOnly,
  run: async (caller, { id }) => {
    const detail = await caller.inventory.detail({ id });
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

/** The curated tools agents see, in the order `tools/list` returns them */
export const agentTools: readonly AgentTool[] = [
  listCategories,
  listStockItems,
  getStockItem,
  previewFutureDemand,
  getRecipe,
];
