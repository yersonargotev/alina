import { db } from "@alina/db";
import {
  modifier,
  modifierGroup,
  product,
  productStockMapping,
  recipe,
  recipeRevision,
  recipeRevisionComponent,
  recipeRevisionOptionEffect,
  stockItem,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, inArray, sql } from "drizzle-orm";

import { stockBalances } from "./balance";
import { Exact, quantityString } from "./decimal";
import {
  aggregateDemand,
  compatibilityIdentity,
  detectRecipeCycle,
} from "./demand";
import type { RecipeRevisionDemand } from "./demand";
import { estimateMaterials } from "./estimate";
import type { MaterialEstimate } from "./estimate";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type {
  InventoryPolicyInput,
  RecipeDemandInput,
  RecipePublishInput,
} from "./validation";

export type OfferingInventoryPolicy =
  | "legacy"
  | "untracked"
  | "direct_stock"
  | "recipe";

export type RecipeStatus = "valid" | "invalid" | "missing";

export interface RecipeProjection {
  compatibilityIdentity: string | null;
  components: {
    itemId: string;
    itemName: string;
    quantity: string;
    role: RecipeRevisionDemand["components"][number]["role"];
  }[];
  estimate: MaterialEstimate | null;
  inventoryPolicy: OfferingInventoryPolicy;
  issues: string[];
  optionEffects: {
    itemId: string | null;
    kind: RecipeRevisionDemand["optionEffects"][number]["kind"];
    modifierId: string;
    modifierName: string;
    quantity: string | null;
    role: RecipeRevisionDemand["optionEffects"][number]["role"];
    targetItemId: string | null;
  }[];
  outputItemId: string | null;
  recipeStatus: RecipeStatus | null;
  revisionId: string | null;
  unmappedModifierIds: string[];
  yieldQuantity: string | null;
}

export function offeringPolicy(
  inventoryPolicy: OfferingInventoryPolicy | null | undefined,
  hasMapping: boolean
): OfferingInventoryPolicy {
  if (hasMapping || inventoryPolicy === "direct_stock") {
    return "direct_stock";
  }
  if (inventoryPolicy === "recipe") {
    return "recipe";
  }
  if (inventoryPolicy === "untracked") {
    return "untracked";
  }
  return "legacy";
}

export function usesLegacyProductCounter(
  inventoryPolicy: OfferingInventoryPolicy | null | undefined,
  hasMapping: boolean
): boolean {
  return offeringPolicy(inventoryPolicy, hasMapping) === "legacy";
}

async function requireProduct(tx: InventoryTransaction, productId: string) {
  const [target] = await tx
    .select()
    .from(product)
    .where(eq(product.id, productId))
    .for("update");
  if (!target) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Producto no encontrado",
    });
  }
  return target;
}

async function mappingFor(tx: InventoryTransaction, productId: string) {
  const [mapping] = await tx
    .select()
    .from(productStockMapping)
    .where(eq(productStockMapping.productId, productId));
  return mapping ?? null;
}

export async function itemUsedByCurrentRecipe(
  tx: InventoryTransaction,
  itemId: string
) {
  const [component] = await tx
    .select({ productId: recipe.productId })
    .from(recipe)
    .innerJoin(
      recipeRevisionComponent,
      eq(recipeRevisionComponent.revisionId, recipe.currentRevisionId)
    )
    .where(eq(recipeRevisionComponent.itemId, itemId))
    .limit(1);
  if (component) {
    return true;
  }
  const [output] = await tx
    .select({ productId: recipe.productId })
    .from(recipe)
    .innerJoin(recipeRevision, eq(recipeRevision.id, recipe.currentRevisionId))
    .where(eq(recipeRevision.outputItemId, itemId))
    .limit(1);
  return Boolean(output);
}

export async function setInventoryPolicy(input: InventoryPolicyInput) {
  return await db.transaction(async (tx) => {
    const target = await requireProduct(tx, input.productId);
    const mapping = await mappingFor(tx, input.productId);
    if (mapping) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "El producto ya tiene existencias físicas vinculadas; la asignación es inmutable",
      });
    }
    if (input.policy === "untracked" && target.stockCount !== null) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "El producto tiene un contador. Vincúlalo a inventario; no lo marques sin seguimiento para ocultar existencias",
      });
    }
    await tx
      .update(product)
      .set({ inventoryPolicy: input.policy })
      .where(eq(product.id, target.id));
    return await projectRecipe(tx, target.id, true);
  });
}

function positiveQuantity(value: string, message: string) {
  const amount = new Exact(value);
  if (amount.lte(0)) {
    invalid(message);
  }
  return amount;
}

function matchesIncrement(
  quantity: InstanceType<typeof Exact>,
  increment: string,
  message: string
) {
  if (!quantity.mod(increment).isZero()) {
    invalid(message);
  }
}

async function loadItems(tx: InventoryTransaction, ids: string[]) {
  if (ids.length === 0) {
    return new Map<string, typeof stockItem.$inferSelect>();
  }
  const rows = await tx
    .select()
    .from(stockItem)
    .where(inArray(stockItem.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

async function currentOutputGraph(tx: InventoryTransaction) {
  const pointers = await tx.select().from(recipe);
  if (pointers.length === 0) {
    return new Map<string, string[]>();
  }
  const revisionIds = pointers.map((row) => row.currentRevisionId);
  const revisions = await tx
    .select()
    .from(recipeRevision)
    .where(inArray(recipeRevision.id, revisionIds));
  const components = await tx
    .select()
    .from(recipeRevisionComponent)
    .where(inArray(recipeRevisionComponent.revisionId, revisionIds));
  const byRevision = new Map<string, string[]>();
  for (const component of components) {
    const group = byRevision.get(component.revisionId) ?? [];
    group.push(component.itemId);
    byRevision.set(component.revisionId, group);
  }
  const graph = new Map<string, string[]>();
  for (const row of revisions) {
    graph.set(row.outputItemId, byRevision.get(row.id) ?? []);
  }
  return graph;
}

function aggregateComponents(input: RecipePublishInput) {
  const byItem = new Map<
    string,
    {
      itemId: string;
      quantity: InstanceType<typeof Exact>;
      role: RecipePublishInput["components"][number]["role"];
    }
  >();
  for (const component of input.components) {
    const quantity = positiveQuantity(
      component.quantity,
      "La cantidad de la receta debe ser positiva"
    );
    const current = byItem.get(component.itemId);
    if (!current) {
      byItem.set(component.itemId, {
        itemId: component.itemId,
        quantity,
        role: component.role,
      });
      continue;
    }
    if (current.role !== component.role) {
      invalid("El mismo artículo no puede mezclar roles en la receta");
    }
    current.quantity = current.quantity.add(quantity);
  }
  return [...byItem.values()].map((row) => ({
    itemId: row.itemId,
    quantity: quantityString(row.quantity),
    role: row.role,
  }));
}

async function productModifiers(tx: InventoryTransaction, productId: string) {
  const groups = await tx
    .select()
    .from(modifierGroup)
    .where(eq(modifierGroup.productId, productId));
  if (groups.length === 0) {
    return [];
  }
  return await tx
    .select()
    .from(modifier)
    .where(
      inArray(
        modifier.groupId,
        groups.map((group) => group.id)
      )
    );
}

function validateRecipeItems(
  input: RecipePublishInput,
  components: RecipePublishInput["components"],
  items: Map<string, typeof stockItem.$inferSelect>,
  yieldQuantity: InstanceType<typeof Exact>
) {
  const output = items.get(input.outputItemId);
  if (!output || output.archived) {
    invalid("Selecciona un artículo producido activo");
  }
  matchesIncrement(
    yieldQuantity,
    output.increment,
    "El rendimiento debe respetar el incremento del artículo producido"
  );
  const baseItemIds = new Set(components.map((row) => row.itemId));
  if (baseItemIds.has(input.outputItemId)) {
    invalid("La receta no puede consumir el mismo artículo que produce");
  }
  for (const component of components) {
    const item = items.get(component.itemId);
    if (!item || item.archived) {
      invalid("La receta incluye un artículo archivado o inexistente");
    }
    matchesIncrement(
      new Exact(component.quantity),
      item.increment,
      "La cantidad debe respetar el incremento del artículo"
    );
  }
  return baseItemIds;
}

function validateOptionEffects(
  effects: RecipePublishInput["optionEffects"],
  baseItemIds: Set<string>,
  items: Map<string, typeof stockItem.$inferSelect>,
  modifiersById: Map<string, typeof modifier.$inferSelect>
) {
  for (const effect of effects) {
    if (!modifiersById.has(effect.modifierId)) {
      invalid("El efecto de opción no pertenece a este producto");
    }
    if (
      (effect.kind === "remove" || effect.kind === "substitute") &&
      !(effect.targetItemId && baseItemIds.has(effect.targetItemId))
    ) {
      invalid("La opción debe quitar o sustituir un insumo de la receta");
    }
    if (!effect.itemId) {
      continue;
    }
    const item = items.get(effect.itemId);
    if (!item || item.archived) {
      invalid("La opción usa un artículo archivado o inexistente");
    }
    if (effect.quantity) {
      matchesIncrement(
        new Exact(effect.quantity),
        item.increment,
        "La cantidad de la opción debe respetar el incremento del artículo"
      );
    }
  }
}

async function assertAcyclicRecipe(
  tx: InventoryTransaction,
  productId: string,
  outputItemId: string,
  componentItemIds: string[]
) {
  const graph = await currentOutputGraph(tx);
  const [current] = await tx
    .select()
    .from(recipe)
    .where(eq(recipe.productId, productId));
  if (current) {
    const [previous] = await tx
      .select()
      .from(recipeRevision)
      .where(eq(recipeRevision.id, current.currentRevisionId));
    if (previous) {
      graph.delete(previous.outputItemId);
    }
  }
  if (detectRecipeCycle(outputItemId, componentItemIds, graph)) {
    invalid("La receta no puede ciclar componentes preparados");
  }
}

function snapshotUnitFactors(
  items: Map<string, typeof stockItem.$inferSelect>
) {
  const unitFactors: Record<
    string,
    {
      canonicalUnit: "g" | "ml" | "unit";
      increment: string;
      purchaseUnits: { name: string; factor: string }[];
    }
  > = {};
  for (const item of items.values()) {
    unitFactors[item.id] = {
      canonicalUnit: item.canonicalUnit,
      increment: item.increment,
      purchaseUnits: item.purchaseUnits,
    };
  }
  return unitFactors;
}

async function validatePublish(
  tx: InventoryTransaction,
  input: RecipePublishInput
) {
  const target = await requireProduct(tx, input.productId);
  const mapping = await mappingFor(tx, input.productId);
  if (mapping) {
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "El producto ya tiene existencias físicas vinculadas; no puede usar receta",
    });
  }
  const yieldQuantity = positiveQuantity(
    input.yieldQuantity,
    "El rendimiento debe ser positivo"
  );
  const components = aggregateComponents(input);
  const referencedIds = [
    input.outputItemId,
    ...components.map((row) => row.itemId),
    ...input.optionEffects.flatMap((effect) =>
      [effect.itemId, effect.targetItemId].filter((id): id is string =>
        Boolean(id)
      )
    ),
  ];
  const items = await loadItems(tx, [...new Set(referencedIds)]);
  const baseItemIds = validateRecipeItems(
    input,
    components,
    items,
    yieldQuantity
  );
  const modifiers = await productModifiers(tx, input.productId);
  const modifiersById = new Map(modifiers.map((row) => [row.id, row]));
  validateOptionEffects(input.optionEffects, baseItemIds, items, modifiersById);
  await assertAcyclicRecipe(
    tx,
    input.productId,
    input.outputItemId,
    components.map((row) => row.itemId)
  );
  return {
    target,
    yieldQuantity: quantityString(yieldQuantity),
    components,
    modifiersById,
    unitFactors: snapshotUnitFactors(items),
  };
}

async function insertRevisionRows(
  tx: InventoryTransaction,
  input: RecipePublishInput,
  actorId: string,
  prepared: Awaited<ReturnType<typeof validatePublish>>
) {
  const [created] = await tx
    .insert(recipeRevision)
    .values({
      id: input.operationId,
      productId: input.productId,
      payload: JSON.stringify(input),
      yieldQuantity: prepared.yieldQuantity,
      outputItemId: input.outputItemId,
      compatibilityIdentity: compatibilityIdentity(input.productId, []),
      unitFactors: prepared.unitFactors,
      actorId,
    })
    .returning();
  if (!created) {
    throw new Error("Recipe revision insert returned no row");
  }
  await tx.insert(recipeRevisionComponent).values(
    prepared.components.map((component) => ({
      revisionId: created.id,
      itemId: component.itemId,
      quantity: component.quantity,
      role: component.role,
    }))
  );
  if (input.optionEffects.length) {
    await tx.insert(recipeRevisionOptionEffect).values(
      input.optionEffects.map((effect) => ({
        revisionId: created.id,
        modifierId: effect.modifierId,
        modifierName: prepared.modifiersById.get(effect.modifierId)?.name ?? "",
        kind: effect.kind,
        targetItemId: effect.targetItemId,
        itemId: effect.itemId,
        quantity: effect.quantity,
        role: effect.role,
      }))
    );
  }
  const [pointer] = await tx
    .select()
    .from(recipe)
    .where(eq(recipe.productId, input.productId));
  await (pointer
    ? tx
        .update(recipe)
        .set({ currentRevisionId: created.id })
        .where(eq(recipe.productId, input.productId))
    : tx.insert(recipe).values({
        productId: input.productId,
        currentRevisionId: created.id,
      }));
  await tx
    .update(product)
    .set({ inventoryPolicy: "recipe" })
    .where(eq(product.id, input.productId));
  return created.id;
}

export async function publishRecipe(
  input: RecipePublishInput,
  actorId: string
) {
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`
    );
    const [existing] = await tx
      .select()
      .from(recipeRevision)
      .where(eq(recipeRevision.id, input.operationId));
    if (existing) {
      if (existing.payload !== JSON.stringify(input)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "La operación ya existe con otros datos",
        });
      }
      return await projectRecipe(tx, existing.productId, true);
    }
    const prepared = await validatePublish(tx, input);
    await insertRevisionRows(tx, input, actorId, prepared);
    return await projectRecipe(tx, input.productId, true);
  });
}

export async function loadRevisionDemand(
  tx: InventoryTransaction,
  revisionId: string
) {
  const [revision] = await tx
    .select()
    .from(recipeRevision)
    .where(eq(recipeRevision.id, revisionId));
  if (!revision) {
    return null;
  }
  const components = await tx
    .select()
    .from(recipeRevisionComponent)
    .where(eq(recipeRevisionComponent.revisionId, revision.id));
  const effects = await tx
    .select()
    .from(recipeRevisionOptionEffect)
    .where(eq(recipeRevisionOptionEffect.revisionId, revision.id));
  const demand: RecipeRevisionDemand = {
    productId: revision.productId,
    revisionId: revision.id,
    yieldQuantity: revision.yieldQuantity,
    outputItemId: revision.outputItemId,
    components: components.map((row) => ({
      itemId: row.itemId,
      quantity: row.quantity,
      role: row.role,
    })),
    optionEffects: effects.map((row) => ({
      modifierId: row.modifierId,
      kind: row.kind,
      targetItemId: row.targetItemId,
      itemId: row.itemId,
      quantity: row.quantity,
      role: row.role,
    })),
  };
  return { demand, revision };
}

export async function currentRecipeDemand(
  tx: InventoryTransaction,
  productId: string
): Promise<RecipeRevisionDemand | null> {
  const [pointer] = await tx
    .select()
    .from(recipe)
    .where(eq(recipe.productId, productId));
  if (!pointer) {
    return null;
  }
  const loaded = await loadRevisionDemand(tx, pointer.currentRevisionId);
  return loaded?.demand ?? null;
}

function referencedItemIds(demand: RecipeRevisionDemand): string[] {
  return [
    demand.outputItemId,
    ...demand.components.map((row) => row.itemId),
    ...demand.optionEffects.flatMap((effect) =>
      [effect.itemId, effect.targetItemId].filter((id): id is string =>
        Boolean(id)
      )
    ),
  ];
}

function issuesFor(
  demand: RecipeRevisionDemand,
  items: Map<string, typeof stockItem.$inferSelect>
) {
  const issues: string[] = [];
  const output = items.get(demand.outputItemId);
  if (!output || output.archived) {
    issues.push("El artículo producido está archivado o no existe");
  }
  for (const component of demand.components) {
    const item = items.get(component.itemId);
    if (!item || item.archived) {
      issues.push("La receta incluye un artículo archivado o inexistente");
    }
  }
  for (const effect of demand.optionEffects) {
    const effectItemIds = [effect.itemId, effect.targetItemId].filter(
      (id): id is string => Boolean(id)
    );
    const missing = effectItemIds.some((id) => {
      const item = items.get(id);
      return !item || item.archived;
    });
    if (missing) {
      issues.push("Una opción usa un artículo archivado o inexistente");
    }
  }
  return [...new Set(issues)];
}

export async function projectRecipe(
  tx: InventoryTransaction,
  productId: string,
  includeCosts: boolean
): Promise<RecipeProjection> {
  const [target] = await tx
    .select()
    .from(product)
    .where(eq(product.id, productId));
  if (!target) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Producto no encontrado",
    });
  }
  const mapping = await mappingFor(tx, productId);
  const policy = offeringPolicy(target.inventoryPolicy, Boolean(mapping));
  if (policy !== "recipe") {
    return {
      inventoryPolicy: policy,
      compatibilityIdentity: null,
      components: [],
      estimate: null,
      issues: [],
      optionEffects: [],
      outputItemId: null,
      recipeStatus: null,
      revisionId: null,
      unmappedModifierIds: [],
      yieldQuantity: null,
    };
  }
  const demand = await currentRecipeDemand(tx, productId);
  if (!demand) {
    return {
      inventoryPolicy: policy,
      compatibilityIdentity: null,
      components: [],
      estimate: null,
      issues: ["Falta una receta publicada"],
      optionEffects: [],
      outputItemId: null,
      recipeStatus: "missing",
      revisionId: null,
      unmappedModifierIds: [],
      yieldQuantity: null,
    };
  }
  const items = await loadItems(tx, [...new Set(referencedItemIds(demand))]);
  const issues = issuesFor(demand, items);
  const modifiers = await productModifiers(tx, productId);
  const mappedModifiers = new Set(
    demand.optionEffects.map((effect) => effect.modifierId)
  );
  const unmappedModifierIds = modifiers
    .map((row) => row.id)
    .filter((id) => !mappedModifiers.has(id));
  const [revision] = await tx
    .select()
    .from(recipeRevision)
    .where(eq(recipeRevision.id, demand.revisionId));
  const effects = await tx
    .select()
    .from(recipeRevisionOptionEffect)
    .where(eq(recipeRevisionOptionEffect.revisionId, demand.revisionId));
  let estimate: MaterialEstimate | null = null;
  if (includeCosts && issues.length === 0) {
    const aggregated = aggregateDemand(
      [{ productId, quantity: 1, modifierIds: [] }],
      new Map([[productId, demand]])
    );
    const balances = await stockBalances(
      tx,
      [...items.values()].filter((item) =>
        aggregated.some((row) => row.itemId === item.id)
      ),
      undefined,
      true
    );
    estimate = estimateMaterials(
      aggregated,
      new Map(
        balances.map((balance) => [
          balance.id,
          {
            averageCost: balance.valuation?.averageCost ?? null,
            status: balance.valuation?.status ?? "incomplete",
          },
        ])
      ),
      target.price
    );
  }
  return {
    inventoryPolicy: policy,
    compatibilityIdentity: revision?.compatibilityIdentity ?? null,
    components: demand.components.map((row) => ({
      ...row,
      itemName: items.get(row.itemId)?.name ?? row.itemId,
    })),
    estimate,
    issues,
    optionEffects: effects.map((row) => ({
      itemId: row.itemId,
      kind: row.kind,
      modifierId: row.modifierId,
      modifierName: row.modifierName,
      quantity: row.quantity,
      role: row.role,
      targetItemId: row.targetItemId,
    })),
    outputItemId: demand.outputItemId,
    recipeStatus: issues.length ? "invalid" : "valid",
    revisionId: demand.revisionId,
    unmappedModifierIds,
    yieldQuantity: demand.yieldQuantity,
  };
}

export async function recipeDetail(productId: string, includeCosts: boolean) {
  return await db.transaction(
    async (tx) => await projectRecipe(tx, productId, includeCosts),
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}

export async function previewRecipeDemand(input: RecipeDemandInput) {
  return await db.transaction(
    async (tx) => {
      const revisions = new Map<string, RecipeRevisionDemand>();
      for (const line of input.lines) {
        const [target] = await tx
          .select()
          .from(product)
          .where(eq(product.id, line.productId));
        if (!target) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Producto no encontrado",
          });
        }
        const mapping = await mappingFor(tx, line.productId);
        if (
          offeringPolicy(target.inventoryPolicy, Boolean(mapping)) !== "recipe"
        ) {
          invalid("El producto no usa una receta");
        }
        const demand = await currentRecipeDemand(tx, line.productId);
        if (!demand) {
          invalid("Falta una receta publicada");
        }
        const items = await loadItems(tx, [
          ...new Set(referencedItemIds(demand)),
        ]);
        const issues = issuesFor(demand, items);
        if (issues.length) {
          invalid(issues[0] ?? "La receta publicada no es válida");
        }
        revisions.set(line.productId, demand);
      }
      const aggregated = aggregateDemand(input.lines, revisions);
      return {
        demand: aggregated,
        identities: input.lines.map((line) => ({
          productId: line.productId,
          compatibilityIdentity: compatibilityIdentity(
            line.productId,
            line.modifierIds
          ),
        })),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}

export async function projectOfferings(
  tx: InventoryTransaction,
  products: (typeof product.$inferSelect)[],
  includeCosts: boolean
) {
  const mappings = await tx.select().from(productStockMapping);
  const mappingsByProduct = new Map(
    mappings.map((row) => [row.productId, row])
  );
  const projections: {
    inventoryPolicy: OfferingInventoryPolicy;
    mapping: typeof productStockMapping.$inferSelect | null;
    recipe: RecipeProjection | null;
    recipeStatus: RecipeStatus | null;
  }[] = [];
  for (const entry of products) {
    const mapping = mappingsByProduct.get(entry.id) ?? null;
    const inventoryPolicy = offeringPolicy(
      entry.inventoryPolicy,
      Boolean(mapping)
    );
    const recipeProjection =
      inventoryPolicy === "recipe"
        ? await projectRecipe(tx, entry.id, includeCosts)
        : null;
    projections.push({
      inventoryPolicy,
      mapping,
      recipe: recipeProjection,
      recipeStatus: recipeProjection?.recipeStatus ?? null,
    });
  }
  return projections;
}
