import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const {
  encargoPayment,
  encargoRefundAuthorization,
  order,
  stockItem,
  stockMovement,
  stockReservation,
  user,
} = await import("@alina/db/schema");

const actorId = crypto.randomUUID();
const itemId = crypto.randomUUID();

beforeAll(async () => {
  await db.insert(user).values({
    id: actorId,
    name: "Check Actor",
    email: `check-actor-${actorId}@example.test`,
    role: "admin",
  });
  await db.insert(stockItem).values({
    id: itemId,
    name: `Check item ${itemId}`,
    canonicalUnit: "g",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [],
  });
});

// Both Postgres and SQLite name the violated constraint in the driver message.
const violatedConstraint = async (write: Promise<unknown>) => {
  try {
    await write;
  } catch (error) {
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    return cause instanceof Error ? cause.message : String(cause);
  }
  throw new Error("Expected the write to be rejected");
};

test("an order of kind table needs a table", async () => {
  const message = await violatedConstraint(
    db
      .insert(order)
      .values({ kind: "table", tableId: null, waitressId: actorId })
  );

  expect(message).toContain("order_kind_table_check");
});

test("a stock movement needs exactly one source", async () => {
  const message = await violatedConstraint(
    db.insert(stockMovement).values({
      itemId,
      quantity: "1",
      actorId,
    })
  );

  expect(message).toContain("stock_movement_source_check");
});

test("a stock reservation needs a positive quantity", async () => {
  const message = await violatedConstraint(
    db.insert(stockReservation).values({
      orderItemId: crypto.randomUUID(),
      itemId,
      quantity: "0",
      status: "active",
      actorId,
    })
  );

  expect(message).toContain("stock_reservation_quantity_check");
});

test("a delivery payment needs a non-blank collector", async () => {
  const message = await violatedConstraint(
    db.insert(encargoPayment).values({
      id: crypto.randomUUID(),
      encargoId: crypto.randomUUID(),
      amount: 100,
      paymentMethod: "efectivo",
      occurredAt: new Date(),
      actorId,
      source: "caja",
      cashShiftId: crypto.randomUUID(),
      collectionChannel: "delivery",
      collectorName: "   ",
    })
  );

  expect(message).toContain("encargo_payment_delivery_collector_check");
});

test("a refund authorization needs a non-blank reason", async () => {
  const message = await violatedConstraint(
    db.insert(encargoRefundAuthorization).values({
      id: crypto.randomUUID(),
      encargoId: crypto.randomUUID(),
      amount: 0,
      retainedAmount: 0,
      reason: " ",
      authorizedBy: actorId,
    })
  );

  expect(message).toContain("encargo_refund_authorization_reason_check");
});

test("an executed refund authorization records who executed it", async () => {
  const message = await violatedConstraint(
    db.insert(encargoRefundAuthorization).values({
      id: crypto.randomUUID(),
      encargoId: crypto.randomUUID(),
      amount: 0,
      retainedAmount: 0,
      reason: "Customer cancelled",
      status: "executed",
      authorizedBy: actorId,
    })
  );

  expect(message).toContain("encargo_refund_authorization_execution_check");
});
