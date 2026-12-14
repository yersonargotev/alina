import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

import * as schema from "./index";

const {
  category,
  encargo,
  encargoHandoverEvent,
  order,
  orderItem,
  product,
  stockItem,
  stockMovement,
  stockReceipt,
  stockReservation,
  user,
} = schema;

const migrationsFolder = new URL("../migrations", import.meta.url).pathname;

let directory = "";
let client: ReturnType<typeof createClient>;
let db: ReturnType<typeof drizzle<typeof schema>>;

const actorId = crypto.randomUUID();
const itemId = crypto.randomUUID();
const productId = crypto.randomUUID();
const tableOrderId = crypto.randomUUID();
const orderItemId = crypto.randomUUID();

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "alina-db-"));
  client = createClient({ url: `file:${path.join(directory, "test.db")}` });
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });

  const categoryId = crypto.randomUUID();
  await db.insert(user).values({
    id: actorId,
    name: "Actor",
    email: "actor@example.test",
    role: "admin",
  });
  await db.insert(category).values({ id: categoryId, name: "Category" });
  await db.insert(product).values({
    id: productId,
    name: "Product",
    price: 100,
    categoryId,
  });
  await db.insert(stockItem).values({
    id: itemId,
    name: "Flour",
    canonicalUnit: "g",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [],
  });
  const tableId = crypto.randomUUID();
  await db.insert(schema.storeTable).values({ id: tableId, number: 1 });
  await db.insert(order).values({
    id: tableOrderId,
    tableId,
    waitressId: actorId,
  });
  await db.insert(orderItem).values({
    id: orderItemId,
    orderId: tableOrderId,
    productId,
    unitPrice: 100,
  });
});

afterAll(async () => {
  client.close();
  await rm(directory, { recursive: true, force: true });
});

// The driver wraps the SQLite error; its message names the violated rule.
const rejection = async (write: PromiseLike<unknown>) => {
  try {
    await write;
  } catch (error) {
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    return cause instanceof Error ? cause.message : String(cause);
  }
  throw new Error("Expected the write to be rejected");
};

const insertReceipt = async () => {
  const id = crypto.randomUUID();
  await db.insert(stockReceipt).values({
    id,
    itemId,
    payload: "{}",
    enteredQuantity: "1",
    purchaseUnit: "g",
    factor: "1",
    canonicalQuantity: "1",
    source: "test",
    actorId,
  });
  return id;
};

const insertReservation = (quantity: string) =>
  db.insert(stockReservation).values({
    orderItemId,
    itemId,
    quantity,
    status: "active",
    actorId,
  });

const revisionOf = async (id: string) => {
  const [row] = await db
    .select({ revision: stockItem.revision })
    .from(stockItem)
    .where(eq(stockItem.id, id));
  return row?.revision;
};

describe("SQLite migrations", () => {
  it("create every schema table in an empty libSQL database", async () => {
    const { rows } = await client.execute(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'"
    );

    expect(rows.map((row) => row.name)).toContain("stock_item");
    expect(rows).toHaveLength(46);
  });
});

describe("CHECK constraints", () => {
  it("reject an order of kind table without a table", async () => {
    const message = await rejection(
      db.insert(order).values({ kind: "table", waitressId: actorId })
    );

    expect(message).toContain("order_kind_table_check");
  });

  it("reject a stock movement without exactly one source", async () => {
    const message = await rejection(
      db.insert(stockMovement).values({ itemId, quantity: "1", actorId })
    );

    expect(message).toContain("stock_movement_source_check");
  });

  it("compare exact-decimal text by value, not lexicographically", async () => {
    expect(await rejection(insertReservation("0"))).toContain(
      "stock_reservation_quantity_check"
    );
    expect(await rejection(insertReservation("-0.000001"))).toContain(
      "stock_reservation_quantity_check"
    );
    await insertReservation("0.000001");
  });

  it("reject a value outside a text enum", async () => {
    const message = await rejection(
      db.run(
        sql`update "order" set "status" = 'archived' where "id" = ${tableOrderId}`
      )
    );

    expect(message).toContain("order_status_check");
  });
});

describe("indexes and foreign keys", () => {
  it("allow one completion per encargo through a partial unique index", async () => {
    const encargoOrderId = crypto.randomUUID();
    const encargoId = crypto.randomUUID();
    await db.insert(order).values({
      id: encargoOrderId,
      kind: "encargo",
      waitressId: actorId,
    });
    await db.insert(encargo).values({
      id: encargoId,
      orderId: encargoOrderId,
      customerName: "Ana",
      customerPhone: "300",
      fulfillmentDate: "2026-12-24",
      fulfillmentChannel: "pickup",
      totalAmount: 100,
      currentRevisionId: crypto.randomUUID(),
      confirmedBy: actorId,
    });
    const handover = (kind: "dispatch" | "complete") =>
      db.insert(encargoHandoverEvent).values({
        id: crypto.randomUUID(),
        encargoId,
        kind,
        operationId: crypto.randomUUID(),
        actorId,
      });

    await handover("dispatch");
    await handover("complete");

    expect(await rejection(handover("complete"))).toContain(
      "UNIQUE constraint failed: encargo_handover_event.encargo_id"
    );
  });

  it("reject a row that references a missing parent", async () => {
    const message = await rejection(
      db.insert(stockReceipt).values({
        id: crypto.randomUUID(),
        itemId: crypto.randomUUID(),
        payload: "{}",
        enteredQuantity: "1",
        purchaseUnit: "g",
        factor: "1",
        canonicalQuantity: "1",
        source: "test",
        actorId,
      })
    );

    expect(message).toContain("FOREIGN KEY constraint failed");
  });
});

describe("stock_item.revision", () => {
  it("changes when a stock movement is inserted, updated, and deleted", async () => {
    const receiptId = await insertReceipt();
    const movementId = crypto.randomUUID();
    const initial = await revisionOf(itemId);

    await db.insert(stockMovement).values({
      id: movementId,
      itemId,
      receiptId,
      quantity: "1",
      actorId,
    });
    const afterInsert = await revisionOf(itemId);
    await db
      .update(stockMovement)
      .set({ quantity: "2" })
      .where(eq(stockMovement.id, movementId));
    const afterUpdate = await revisionOf(itemId);
    await db.delete(stockMovement).where(eq(stockMovement.id, movementId));
    const afterDelete = await revisionOf(itemId);

    expect(initial).toMatch(/^[0-9a-f]{32}$/);
    expect(new Set([initial, afterInsert, afterUpdate, afterDelete]).size).toBe(
      4
    );
  });

  it("changes when a reservation is written", async () => {
    const before = await revisionOf(itemId);

    await db.insert(stockReservation).values({
      orderItemId,
      itemId,
      quantity: "1",
      status: "active",
      actorId,
    });

    expect(await revisionOf(itemId)).not.toBe(before);
  });

  it("changes on any other update of the stock item", async () => {
    const before = await revisionOf(itemId);

    await db
      .update(stockItem)
      .set({ physicalQuantity: "5" })
      .where(eq(stockItem.id, itemId));

    expect(await revisionOf(itemId)).not.toBe(before);
  });
});

describe("history sequence", () => {
  it("numbers history rows in insertion order", async () => {
    const first = await insertReceipt();
    const second = await insertReceipt();

    const rows = await db
      .select({ id: stockReceipt.id, sequence: stockReceipt.sequence })
      .from(stockReceipt)
      .orderBy(stockReceipt.sequence);
    const ids = rows.map((row) => row.id);

    expect(rows.every((row) => row.sequence !== null)).toBe(true);
    expect(ids.indexOf(second)).toBe(ids.indexOf(first) + 1);
  });
});
