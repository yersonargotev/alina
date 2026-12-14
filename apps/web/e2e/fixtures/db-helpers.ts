/**
 * DB helpers for E2E tests.
 *
 * These helpers run server-side (Node context) from Playwright test hooks.
 * Depends on TURSO_DATABASE_URL being available via apps/web/.env.
 */

import { db } from "@alina/db";
import { clearOrders } from "@alina/db/clear-orders";
import {
  cashShift,
  category,
  order,
  orderItem,
  priceHistory,
  product,
  storeTable,
  user,
} from "@alina/db/schema";
import { and, count, eq } from "drizzle-orm";

/**
 * Removes all orders with every row that depends on them, then cash shifts.
 */
export const clearTransactionalTables = async (): Promise<void> => {
  await clearOrders();
  await db.delete(cashShift);
};

export interface CatalogHandles {
  categoryId: string;
  categoryName: string;
  productId: string;
  productName: string;
  productPrice: number;
  tableId: string;
  tableLabel: string;
  tableNumber: number;
}

/**
 * Loads the first free table + first available product + their category.
 * Throws if any are missing — flow specs require at least one of each.
 */
export async function loadCatalog(): Promise<CatalogHandles> {
  const [table] = await db
    .select()
    .from(storeTable)
    .where(eq(storeTable.isActive, true))
    .limit(1);

  const [prod] = await db
    .select()
    .from(product)
    .where(eq(product.isAvailable, true))
    .limit(1);

  if (!(table && prod)) {
    throw new Error(
      "E2E catalog missing: need at least 1 storeTable and 1 product seeded"
    );
  }

  const [cat] = await db
    .select()
    .from(category)
    .where(eq(category.id, prod.categoryId))
    .limit(1);

  if (!cat) {
    throw new Error(`Category not found for product ${prod.id}`);
  }

  return {
    categoryId: cat.id,
    categoryName: cat.name,
    productId: prod.id,
    productName: prod.name,
    productPrice: prod.price,
    tableId: table.id,
    tableLabel: table.label ?? `Mesa ${table.number}`,
    tableNumber: table.number,
  };
}

interface SeedOrderOptions {
  deliveryStatus?: "pending" | "delivered";
  /** Item notes, shown on the kitchen card; tells the order apart */
  notes?: string;
  preparationStatus?: "pending" | "preparing" | "ready";
  status: "pending" | "in_progress" | "ready" | "delivered";
}

/**
 * Creates a single order with one item, owned by the mesera test user.
 * Returns the created IDs for assertions.
 */
export async function seedOrder(
  opts: SeedOrderOptions
): Promise<{ orderId: string; itemId: string }> {
  const catalog = await loadCatalog();

  const [mesera] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, "mesera@alina.com"))
    .limit(1);

  if (!mesera) {
    throw new Error("Mesera test user not found — run seed:users first");
  }

  const [createdOrder] = await db
    .insert(order)
    .values({
      tableId: catalog.tableId,
      waitressId: mesera.id,
      status: opts.status,
      totalAmount: catalog.productPrice,
    })
    .returning({ id: order.id });

  const [createdItem] = await db
    .insert(orderItem)
    .values({
      orderId: createdOrder.id,
      productId: catalog.productId,
      quantity: 1,
      unitPrice: catalog.productPrice,
      productName: catalog.productName,
      notes: opts.notes,
      fulfillmentMode: "kitchen_required",
      preparationStatus: opts.preparationStatus ?? "pending",
      deliveryStatus: opts.deliveryStatus ?? "pending",
    })
    .returning({ id: orderItem.id });

  return { orderId: createdOrder.id, itemId: createdItem.id };
}

/**
 * Deletes a product by name (used to cleanup after admin CRUD tests).
 * Silently no-ops if the product doesn't exist.
 */
export async function deleteProductByName(name: string): Promise<void> {
  const rows = await db
    .select({ id: product.id })
    .from(product)
    .where(eq(product.name, name));
  for (const row of rows) {
    await db.delete(priceHistory).where(eq(priceHistory.productId, row.id));
    await db.delete(product).where(eq(product.id, row.id));
  }
}

/**
 * Deletes a user by email (cascade clears its sessions and accounts).
 */
export async function deleteUserByEmail(email: string): Promise<void> {
  await db.delete(user).where(eq(user.email, email));
}

/**
 * Finds a product by name. Returns null if not found.
 */
export async function findProductByName(
  name: string
): Promise<{ id: string; isAvailable: boolean } | null> {
  const [row] = await db
    .select({ id: product.id, isAvailable: product.isAvailable })
    .from(product)
    .where(eq(product.name, name))
    .limit(1);

  return row ?? null;
}

/**
 * Returns how many items in a given order have a specific prep status.
 * Used to assert kitchen transitions.
 */
export async function countItemsWithStatus(
  orderId: string,
  status: "pending" | "preparing" | "ready"
): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(orderItem)
    .where(
      and(
        eq(orderItem.orderId, orderId),
        eq(orderItem.preparationStatus, status)
      )
    );

  return row?.count ?? 0;
}
