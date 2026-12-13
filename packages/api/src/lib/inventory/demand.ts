import { Exact, quantityString } from "./decimal";

export const RECIPE_ROLES = [
  "ingredient",
  "packaging",
  "prepared_component",
] as const;
export type RecipeRole = (typeof RECIPE_ROLES)[number];

export const RECIPE_OPTION_KINDS = ["extra", "remove", "substitute"] as const;
export type RecipeOptionKind = (typeof RECIPE_OPTION_KINDS)[number];

export interface RecipeComponent {
  itemId: string;
  quantity: string;
  role: RecipeRole;
}

export interface RecipeOptionEffect {
  itemId: string | null;
  kind: RecipeOptionKind;
  modifierId: string;
  quantity: string | null;
  role: RecipeRole | null;
  targetItemId: string | null;
}

export interface RecipeRevisionDemand {
  components: RecipeComponent[];
  optionEffects: RecipeOptionEffect[];
  outputItemId: string;
  productId: string;
  revisionId: string;
  yieldQuantity: string;
}

export interface DemandOrderLine {
  modifierIds: string[];
  productId: string;
  quantity: number;
}

export interface AggregatedDemand {
  itemId: string;
  quantity: string;
}

export function compatibilityIdentity(
  productId: string,
  modifierIds: string[]
): string {
  const unique = [...new Set(modifierIds)].toSorted((left, right) =>
    left.localeCompare(right)
  );
  return `${productId}:${unique.join(",")}`;
}

export function detectRecipeCycle(
  outputItemId: string,
  componentItemIds: string[],
  outputToComponents: Map<string, readonly string[]>
): boolean {
  const graph = new Map<string, string[]>();
  for (const [output, components] of outputToComponents) {
    graph.set(output, [...components]);
  }
  graph.set(outputItemId, [...componentItemIds]);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const walk = (node: string): boolean => {
    if (visiting.has(node)) {
      return true;
    }
    if (visited.has(node)) {
      return false;
    }
    visiting.add(node);
    for (const next of graph.get(node) ?? []) {
      if (walk(next)) {
        return true;
      }
    }
    visiting.delete(node);
    visited.add(node);
    return false;
  };
  return walk(outputItemId);
}

function addQuantity(
  buckets: Map<
    string,
    { quantity: InstanceType<typeof Exact>; role: RecipeRole }
  >,
  itemId: string,
  quantity: InstanceType<typeof Exact>,
  role: RecipeRole
) {
  const current = buckets.get(itemId);
  if (!current) {
    buckets.set(itemId, { quantity, role });
    return;
  }
  current.quantity = current.quantity.add(quantity);
}

export function resolveLineComponents(
  revision: RecipeRevisionDemand,
  modifierIds: readonly string[]
): RecipeComponent[] {
  const selected = new Set(modifierIds);
  const buckets = new Map<
    string,
    { quantity: InstanceType<typeof Exact>; role: RecipeRole }
  >();
  for (const component of revision.components) {
    addQuantity(
      buckets,
      component.itemId,
      new Exact(component.quantity),
      component.role
    );
  }
  for (const effect of revision.optionEffects) {
    if (!selected.has(effect.modifierId)) {
      continue;
    }
    if (effect.kind === "remove") {
      if (effect.targetItemId) {
        buckets.delete(effect.targetItemId);
      }
      continue;
    }
    if (effect.kind === "substitute" && effect.targetItemId) {
      buckets.delete(effect.targetItemId);
    }
    if (!(effect.itemId && effect.quantity && effect.role)) {
      continue;
    }
    addQuantity(
      buckets,
      effect.itemId,
      new Exact(effect.quantity),
      effect.role
    );
  }
  const resolved: RecipeComponent[] = [];
  for (const [itemId, entry] of buckets) {
    if (entry.quantity.lte(0)) {
      continue;
    }
    resolved.push({
      itemId,
      quantity: entry.quantity.toString(),
      role: entry.role,
    });
  }
  return resolved;
}

export function aggregateDemand(
  lines: readonly DemandOrderLine[],
  revisions: ReadonlyMap<string, RecipeRevisionDemand>
): AggregatedDemand[] {
  const totals = new Map<string, InstanceType<typeof Exact>>();
  for (const line of lines) {
    if (line.quantity <= 0) {
      continue;
    }
    const revision = revisions.get(line.productId);
    if (!revision) {
      throw new Error(
        `No hay una receta publicada para el producto ${line.productId}`
      );
    }
    const applications = new Exact(line.quantity).div(revision.yieldQuantity);
    for (const component of resolveLineComponents(revision, line.modifierIds)) {
      const share = applications.mul(component.quantity);
      const current = totals.get(component.itemId) ?? new Exact(0);
      totals.set(component.itemId, current.add(share));
    }
  }
  return [...totals]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([itemId, quantity]) => ({
      itemId,
      quantity: quantityString(quantity.toDecimalPlaces(6)),
    }));
}
