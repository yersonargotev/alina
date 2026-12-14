import { db } from "@alina/db";
import {
  modifierGroup,
  orderItemModifier,
  product,
  productStockMapping,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, gte, sql } from "drizzle-orm";

import { usesLegacyProductCounter } from "../../lib/inventory/recipes";

type ModifierGroupWithModifiers = Awaited<
  ReturnType<
    typeof db.query.modifierGroup.findMany<{ with: { modifiers: true } }>
  >
>[number];

type ModifierRow = ModifierGroupWithModifiers["modifiers"][number];

/** Fetch modifier groups + modifiers and build lookup maps for a set of product IDs. */
export async function fetchModifierLookups(
  productIds: string[],
  reader: Pick<typeof db, "query"> = db
) {
  const groups = await reader.query.modifierGroup.findMany({
    where: sql`${modifierGroup.productId} IN (${sql.join(
      productIds.map((id) => sql`${id}`),
      sql`, `
    )})`,
    with: { modifiers: true },
  });

  const groupsByProduct = new Map<string, ModifierGroupWithModifiers[]>();
  for (const g of groups) {
    const existing = groupsByProduct.get(g.productId) ?? [];
    existing.push(g);
    groupsByProduct.set(g.productId, existing);
  }

  const modifierMap = new Map<string, ModifierRow>();
  for (const g of groups) {
    for (const m of g.modifiers) {
      modifierMap.set(m.id, m);
    }
  }

  return { groups, groupsByProduct, modifierMap };
}

/** Validate that each selected modifier exists, belongs to the product, and is available. */
export function validateSelectedModifiers(
  selectedIds: string[],
  productId: string,
  productName: string,
  modifierMap: Map<string, ModifierRow>,
  groups: ModifierGroupWithModifiers[]
) {
  for (const modId of selectedIds) {
    const mod = modifierMap.get(modId);
    if (!mod) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Modificador ${modId} no encontrado`,
      });
    }
    const parentGroup = groups.find((g) => g.id === mod.groupId);
    if (!parentGroup || parentGroup.productId !== productId) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Modificador '${mod.name}' no pertenece al producto '${productName}'`,
      });
    }
    if (!mod.isAvailable) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Modificador '${mod.name}' no está disponible`,
      });
    }
  }
}

/** Validate min/max selection constraints per active group. */
export function validateGroupConstraints(
  selectedIds: string[],
  productGroups: ModifierGroupWithModifiers[],
  modifierMap: Map<string, ModifierRow>
) {
  for (const group of productGroups) {
    if (!group.isActive) {
      continue;
    }
    const count = selectedIds.filter((id) => {
      const mod = modifierMap.get(id);
      return mod && mod.groupId === group.id;
    }).length;

    if (count < group.minSelect) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Grupo '${group.name}' requiere al menos ${group.minSelect} selección(es)`,
      });
    }

    if (count > group.maxSelect) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Grupo '${group.name}' permite máximo ${group.maxSelect} selección(es)`,
      });
    }
  }
}

/**
 * Validate modifiers for a list of items against their product's modifier groups.
 * Returns computed unit prices (product.price + sum of modifier deltas).
 */
export async function validateModifiersAndComputePrices(
  items: {
    productId: string;
    modifiers?: { modifierId: string }[];
  }[],
  productMap: Map<string, typeof product.$inferSelect>,
  reader: Pick<typeof db, "query"> = db
) {
  const productIds = [...new Set(items.map((i) => i.productId))];
  const { groups, groupsByProduct, modifierMap } = await fetchModifierLookups(
    productIds,
    reader
  );

  const itemPrices: number[] = [];
  for (const item of items) {
    const p = productMap.get(item.productId);
    if (!p) {
      continue;
    }

    const productGroups = groupsByProduct.get(item.productId) ?? [];
    const selectedIds = (item.modifiers ?? []).map((m) => m.modifierId);

    validateSelectedModifiers(
      selectedIds,
      item.productId,
      p.name,
      modifierMap,
      groups
    );
    validateGroupConstraints(selectedIds, productGroups, modifierMap);

    let modifierTotal = 0;
    for (const modId of selectedIds) {
      modifierTotal += modifierMap.get(modId)?.priceDelta ?? 0;
    }

    itemPrices.push(p.price + modifierTotal);
  }

  return { itemPrices, modifierMap };
}

/**
 * Insert orderItemModifier snapshot rows and decrement stock within a transaction.
 * Returns whether any product's legacy stock counter changed.
 */
export async function insertModifiersAndDecrementStock(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  inputItems: {
    productId: string;
    quantity: number;
    modifiers?: { modifierId: string }[];
  }[],
  orderItems: { id: string }[],
  modifierMap: Map<string, { id: string; name: string; priceDelta: number }>,
  productMap: Map<string, typeof product.$inferSelect>
): Promise<boolean> {
  // Insert order item modifiers (snapshot name + priceDelta)
  const modifierInserts: {
    orderItemId: string;
    modifierId: string;
    name: string;
    priceDelta: number;
  }[] = [];

  for (let i = 0; i < inputItems.length; i += 1) {
    const item = inputItems[i];
    const oItem = orderItems[i];
    if (!(item && oItem)) {
      throw new Error("Order item insert count mismatch");
    }
    for (const sel of item.modifiers ?? []) {
      const mod = modifierMap.get(sel.modifierId);
      if (mod) {
        modifierInserts.push({
          orderItemId: oItem.id,
          modifierId: mod.id,
          name: mod.name,
          priceDelta: mod.priceDelta,
        });
      }
    }
  }

  if (modifierInserts.length > 0) {
    await tx.insert(orderItemModifier).values(modifierInserts);
  }

  const mappings = await tx.select().from(productStockMapping);
  let stockChanged = false;
  // Decrement stock for each product (skip if stockCount is null = unlimited)
  for (const item of inputItems) {
    const p = productMap.get(item.productId);
    if (
      !p ||
      p.stockCount === null ||
      !usesLegacyProductCounter(p.inventoryPolicy, false) ||
      mappings.some((mapping) => mapping.productId === item.productId)
    ) {
      continue;
    }

    const result = await tx
      .update(product)
      .set({
        stockCount: sql`${product.stockCount} - ${item.quantity}`,
      })
      .where(
        and(
          eq(product.id, item.productId),
          gte(product.stockCount, item.quantity)
        )
      )
      .returning({ id: product.id, stockCount: product.stockCount });

    if (result.length === 0) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Producto '${p.name}' no tiene suficiente stock`,
      });
    }
    stockChanged = true;

    // Auto-set isAvailable = false when stock reaches 0
    if (result[0]?.stockCount === 0) {
      await tx
        .update(product)
        .set({ isAvailable: false })
        .where(eq(product.id, item.productId));
    }
  }
  return stockChanged;
}

export function getTableLabel(
  table?: {
    label?: string | null;
    number?: number | null;
  } | null
) {
  if (table?.label) {
    return table.label;
  }

  if (table?.number !== undefined && table.number !== null) {
    return `Mesa ${table.number}`;
  }

  return "Mesa";
}
