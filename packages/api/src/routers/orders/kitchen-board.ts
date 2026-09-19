import { db } from "@alina/db";
import {
  orderItemRecipe,
  recipeRevision,
  stockItem,
  stockReservation,
} from "@alina/db/schema";
import { and, eq, inArray } from "drizzle-orm";

export interface KitchenShortage {
  name: string;
  quantity: string;
}

export interface KitchenRecipeOutput {
  expiryTracked: boolean;
  lotTracked: boolean;
}

interface KitchenOrderItem {
  id: string;
  [key: string]: unknown;
}

interface KitchenOrder {
  items: KitchenOrderItem[];
  [key: string]: unknown;
}

interface KitchenItemFacts {
  recipeOutput: KitchenRecipeOutput | null;
  shortages: KitchenShortage[];
}

export async function withKitchenFacts<T extends KitchenOrder>(
  orders: T[]
): Promise<T[]> {
  const itemIds = orders.flatMap((order) => order.items.map((item) => item.id));
  const withFacts = (facts: (itemId: string) => KitchenItemFacts): T[] =>
    orders.map((order) => ({
      ...order,
      items: order.items.map((item) => ({
        ...item,
        ...facts(item.id),
      })),
    })) as T[];
  if (itemIds.length === 0) {
    return withFacts(() => ({ recipeOutput: null, shortages: [] }));
  }

  const bindingsPromise = db
    .select({
      expiryTracked: stockItem.expiryTracked,
      lotTracked: stockItem.lotTracked,
      orderItemId: orderItemRecipe.orderItemId,
    })
    .from(orderItemRecipe)
    .innerJoin(
      recipeRevision,
      eq(orderItemRecipe.recipeRevisionId, recipeRevision.id)
    )
    .innerJoin(stockItem, eq(recipeRevision.outputItemId, stockItem.id))
    .where(inArray(orderItemRecipe.orderItemId, itemIds));
  const shortagesPromise = db
    .select({
      itemName: stockItem.name,
      orderItemId: stockReservation.orderItemId,
      quantity: stockReservation.quantity,
    })
    .from(stockReservation)
    .innerJoin(stockItem, eq(stockReservation.itemId, stockItem.id))
    .where(
      and(
        inArray(stockReservation.orderItemId, itemIds),
        eq(stockReservation.status, "shortage")
      )
    );
  const [bindings, shortageRows] = await Promise.all([
    bindingsPromise,
    shortagesPromise,
  ]);

  const recipeOutputByItem = new Map<string, KitchenRecipeOutput>();
  for (const row of bindings) {
    recipeOutputByItem.set(row.orderItemId, {
      expiryTracked: row.expiryTracked,
      lotTracked: row.lotTracked,
    });
  }
  const shortagesByItem = new Map<string, KitchenShortage[]>();
  for (const row of shortageRows) {
    const current = shortagesByItem.get(row.orderItemId) ?? [];
    current.push({ name: row.itemName, quantity: row.quantity });
    shortagesByItem.set(row.orderItemId, current);
  }

  return withFacts((itemId) => ({
    recipeOutput: recipeOutputByItem.get(itemId) ?? null,
    shortages: shortagesByItem.get(itemId) ?? [],
  }));
}
