import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { inventoryCutoverEvent, product, user } = await import(
  "@alina/db/schema"
);
const { appRouter } = await import("../src/routers");

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
}

function daysFromToday(days: number) {
  const date = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

const adminId = "21000000-0000-4000-8000-000000000021";
const cajaId = "21000000-0000-4000-8000-000000000022";
const meseraId = "21000000-0000-4000-8000-000000000023";
const cocinaId = "21000000-0000-4000-8000-000000000024";

function callerFor(
  role: "admin" | "mesera" | "cocina" | "caja",
  userId: string
) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Corte ${role}`,
        email: `${role}-cutover@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `cutover-${role}`,
        userId,
        token: `cutover-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
  });
}

const admin = callerFor("admin", adminId);
const caja = callerFor("caja", cajaId);
const mesera = callerFor("mesera", meseraId);
const cocina = callerFor("cocina", cocinaId);

afterAll(async () => {
  const current = await caja.cashShifts.getCurrent();
  if (current) {
    await caja.cashShifts.close({
      closingCash: current.summary.expectedCash,
    });
  }
  await db.delete(inventoryCutoverEvent);
});

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: adminId,
      name: "Corte admin",
      email: "cutover-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Corte caja",
      email: "cutover-caja@example.test",
      role: "caja",
    },
    {
      id: meseraId,
      name: "Corte mesera",
      email: "cutover-mesera@example.test",
      role: "mesera",
    },
    {
      id: cocinaId,
      name: "Corte cocina",
      email: "cutover-cocina@example.test",
      role: "cocina",
    },
  ]);
});

async function table() {
  return required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 21_000,
    })
  );
}

async function catalog(
  name: string,
  price = 2500,
  fulfillmentMode: "kitchen_required" | "ready_to_serve" = "kitchen_required"
) {
  const category = required(
    await admin.categories.create({ name: `Corte ${name}` })
  );
  return required(
    await admin.products.create({
      name,
      price,
      categoryId: category.id,
      fulfillmentMode,
      description: name,
    })
  );
}

async function item(
  name: string,
  options: { expiryTracked?: boolean; lotTracked?: boolean } = {}
) {
  return await admin.inventory.create({
    name,
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: options.lotTracked ?? false,
    expiryTracked: options.expiryTracked ?? false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
}

async function receive(
  itemId: string,
  quantity: string,
  totalCost: string | null,
  lots: Array<{
    expiryDate: string | null;
    label: string;
    quantity: string;
    receivedDate: string;
  }> = [],
  source = "Apertura de corte"
) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId,
    purchaseUnit: "unit",
    quantity,
    totalCost,
    source,
    lots,
  });
}

async function publish(
  productId: string,
  outputItemId: string,
  components: { itemId: string; quantity: string }[]
) {
  return await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId,
    yieldQuantity: "1",
    outputItemId,
    components: components.map((row) => ({
      ...row,
      role: "ingredient" as const,
    })),
    optionEffects: [],
  });
}

async function openShift() {
  const current = await caja.cashShifts.getCurrent();
  if (current) {
    return current.shift;
  }
  return await caja.cashShifts.open({ openingCash: 0 });
}

function reviewProduct(
  review: Awaited<ReturnType<typeof admin.inventory.cutoverReview>>,
  productId: string
) {
  return required(review.products.find((row) => row.productId === productId));
}

describe.serial("inventory cutover rehearsal", () => {
  test("reviews zero, untracked, and kitchen counters without treating them as ingredients", async () => {
    const unlimited = await catalog("Sin seguimiento nulo");
    const zero = await catalog("Cero rastreado");
    const tracked = await catalog("Torta cocina", 4000, "kitchen_required");
    await admin.products.updateStock({ id: zero.id, stockCount: 0 });
    await admin.products.updateStock({ id: tracked.id, stockCount: 3 });
    const flour = await item("Harina de receta");
    const output = await item("Torta producida");
    await publish(tracked.id, output.id, [{ itemId: flour.id, quantity: "2" }]);
    const review = await admin.inventory.cutoverReview();
    expect(reviewProduct(review, unlimited.id)).toMatchObject({
      tracking: "untracked",
      legacyStockCount: null,
    });
    expect(reviewProduct(review, zero.id)).toMatchObject({
      tracking: "legacy_tracked",
      legacyStockCount: 0,
    });
    const kitchen = reviewProduct(review, tracked.id);
    expect(kitchen.tracking).toBe("recipe");
    expect(kitchen.notes.join(" ")).toContain(
      "El contador de cocina no representa insumos"
    );
    await expect(
      admin.inventory.setInventoryPolicy({
        productId: zero.id,
        policy: "untracked",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const zeroItem = await item("Cero físico");
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: zero.id,
      itemId: zeroItem.id,
      quantityPerUnit: "1",
    });
    expect(
      (await admin.inventory.cutoverReview()).products.find(
        (row) => row.productId === zero.id
      )?.legacyStockCount
    ).toBe(0);
    expect(
      (await admin.inventory.detail({ id: zeroItem.id })).physicalQuantity
    ).toBe("0.000000");
  });

  test("refuses already-debited active orders, recovers after explicit cancel, and does not consume twice", async () => {
    const offering = await catalog("Galleta descontada", 1500);
    await admin.products.updateStock({ id: offering.id, stockCount: 5 });
    const seating = await table();
    const created = await admin.orders.create({
      tableId: seating.id,
      items: [{ productId: offering.id, quantity: 2 }],
    });
    const [afterDebit] = await db
      .select({ stockCount: product.stockCount })
      .from(product)
      .where(eq(product.id, offering.id));
    expect(afterDebit?.stockCount).toBe(3);
    const stock = await item("Galleta física");
    await receive(stock.id, "10", "100");
    const preview = await admin.inventory.activationPreview({
      productId: offering.id,
      itemId: stock.id,
      quantityPerUnit: "1",
    });
    expect(preview.canActivate).toBe(false);
    expect(preview.kitchenCounterCopied).toBe(false);
    expect(preview.unresolvedOrders[0]?.alreadyDebited).toBe(true);
    expect(preview.blockers.join(" ")).toContain("ya descontados");
    await expect(
      admin.inventory.activateDirectStock({
        operationId: crypto.randomUUID(),
        productId: offering.id,
        itemId: stock.id,
        quantityPerUnit: "1",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      admin.inventory.finalizeCutover({ operationId: crypto.randomUUID() })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await admin.orders.cancel({ orderId: created.id });
    const [afterCancel] = await db
      .select({ stockCount: product.stockCount })
      .from(product)
      .where(eq(product.id, offering.id));
    expect(afterCancel?.stockCount).toBe(3);
    const mapping = await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      itemId: stock.id,
      quantityPerUnit: "1",
    });
    expect(mapping.itemId).toBe(stock.id);
    await expect(
      admin.products.updateStock({ id: offering.id, stockCount: 9 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await admin.inventory.detail({ id: stock.id })).physicalQuantity
    ).toBe("10.000000");
  });

  test("records openings with lots, incomplete cost, and preserved price history without inventing facts", async () => {
    const offering = await catalog("Pan apertura", 800, "ready_to_serve");
    await admin.products.updateStock({ id: offering.id, stockCount: 4 });
    const paid = await admin.orders.create({
      tableId: (await table()).id,
      items: [{ productId: offering.id, quantity: 1 }],
    });
    await admin.orders.markDelivered({ orderId: paid.id });
    await caja.orders.processPayment({
      orderId: paid.id,
      paymentMethod: "efectivo",
    });
    expect((await admin.orders.getById({ id: paid.id })).totalAmount).toBe(800);
    const stock = await item("Pan por lotes", {
      lotTracked: true,
      expiryTracked: true,
    });
    await receive(stock.id, "4", null, [
      {
        label: "Lote conocido",
        quantity: "3",
        receivedDate: daysFromToday(-2),
        expiryDate: daysFromToday(12),
      },
      {
        label: "Lote sin vencimiento",
        quantity: "1",
        receivedDate: daysFromToday(-2),
        expiryDate: null,
      },
    ]);
    const mapping = await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      itemId: stock.id,
      quantityPerUnit: "1",
    });
    expect(mapping.quantityPerUnit).toBe("1.000000");
    const detail = await admin.inventory.detail({ id: stock.id });
    expect(detail.physicalQuantity).toBe("4.000000");
    expect(detail.valuation?.status).toBe("incomplete");
    expect(detail.lots.some((lot) => lot.expiryDate === null)).toBe(true);
    await admin.products.update({
      id: offering.id,
      price: 1200,
      reason: "Lista nueva después del corte",
    });
    const history = await admin.orders.getById({ id: paid.id });
    expect(history.totalAmount).toBe(800);
    const reviewed = reviewProduct(
      await admin.inventory.cutoverReview(),
      offering.id
    );
    expect(reviewed.hasOpeningReceipt).toBe(true);
    expect(reviewed.incompleteOpeningCost).toBe(true);
    expect(reviewed.hasPriceHistory).toBe(true);
  });

  test("rolls back a mapping before operational writes", async () => {
    const offering = await catalog("Revertible", 900, "ready_to_serve");
    const stock = await item("Stock revertible");
    await receive(stock.id, "2", "20");
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      itemId: stock.id,
      quantityPerUnit: "1",
    });
    const rolled = await admin.inventory.rollbackDirectStock({
      operationId: crypto.randomUUID(),
      productId: offering.id,
    });
    expect(rolled.itemId).toBe(stock.id);
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      itemId: stock.id,
      quantityPerUnit: "1",
    });
  });

  test("finalizes leftover untracked products, then refuses snapshot rollback after movements", async () => {
    const leftover = await catalog("Queda rastreado");
    await admin.products.updateStock({ id: leftover.id, stockCount: 1 });
    await expect(
      admin.inventory.finalizeCutover({ operationId: crypto.randomUUID() })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const leftoverItem = await item("Queda físico");
    await receive(leftoverItem.id, "1", "10");
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: leftover.id,
      itemId: leftoverItem.id,
      quantityPerUnit: "1",
    });
    const finalizeId = crypto.randomUUID();
    const finalized = await admin.inventory.finalizeCutover({
      operationId: finalizeId,
    });
    expect(
      await admin.inventory.finalizeCutover({ operationId: finalizeId })
    ).toEqual(finalized);
    const createdAfter = await catalog("Nuevo después del cierre");
    expect(createdAfter.inventoryPolicy).toBe("untracked");
    await expect(
      admin.products.updateStock({ id: createdAfter.id, stockCount: 2 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const rollbackId = crypto.randomUUID();
    const rolled = await admin.inventory.rollbackCutover({
      operationId: rollbackId,
    });
    expect(
      await admin.inventory.rollbackCutover({ operationId: rollbackId })
    ).toEqual(rolled);
    expect((await admin.inventory.cutoverReview()).finalized).toBe(false);
    const moving = await catalog("Movimiento posterior", 700, "ready_to_serve");
    const movingItem = await item("Movimiento físico");
    await receive(movingItem.id, "3", "30");
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: moving.id,
      itemId: movingItem.id,
      quantityPerUnit: "1",
    });
    await admin.orders.create({
      operationId: crypto.randomUUID(),
      tableId: (await table()).id,
      items: [{ productId: moving.id, quantity: 1 }],
    });
    await expect(
      admin.inventory.rollbackDirectStock({
        operationId: crypto.randomUUID(),
        productId: moving.id,
      })
    ).rejects.toMatchObject({
      message: expect.stringContaining(
        "Restaurar una copia anterior de la base de datos"
      ),
    });
    await admin.inventory.finalizeCutover({ operationId: crypto.randomUUID() });
    await admin.orders.create({
      operationId: crypto.randomUUID(),
      tableId: (await table()).id,
      items: [{ productId: moving.id, quantity: 1 }],
    });
    await expect(
      admin.inventory.rollbackCutover({ operationId: crypto.randomUUID() })
    ).rejects.toMatchObject({
      message: expect.stringContaining(
        "Restaurar una copia anterior de la base de datos"
      ),
    });
  });

  test("keeps quantity, value, lot, and cash history through the supported end-to-end scope", async () => {
    const flour = await item("Harina e2e", {
      lotTracked: true,
      expiryTracked: true,
    });
    const whole = await item("Torta entera e2e", {
      lotTracked: true,
      expiryTracked: true,
    });
    const slices = await item("Porciones e2e", {
      lotTracked: true,
      expiryTracked: true,
    });
    await receive(
      flour.id,
      "20",
      "200",
      [
        {
          label: "Harina vigente",
          quantity: "20",
          receivedDate: daysFromToday(-1),
          expiryDate: daysFromToday(20),
        },
      ],
      "Recepción e2e"
    );
    const cake = await catalog("Torta receta e2e", 4000);
    const sliceOffering = await catalog("Porción e2e", 800, "ready_to_serve");
    await publish(cake.id, whole.id, [{ itemId: flour.id, quantity: "5" }]);
    await admin.inventory.setPortionPolicy({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      outputItemId: slices.id,
      configuredYield: "4",
      sourceProductId: cake.id,
      outputProductId: sliceOffering.id,
    });
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: sliceOffering.id,
      itemId: slices.id,
      quantityPerUnit: "1",
    });
    const recipe = await admin.inventory.recipe({ productId: cake.id });
    await cocina.inventory.recordCompletedProduction({
      operationId: crypto.randomUUID(),
      productId: cake.id,
      recipeRevisionId: recipe.revisionId ?? undefined,
      quantity: 1,
      modifierIds: [],
      outputQuantity: "1",
      lots: [
        {
          label: "Torta del día",
          quantity: "1",
          receivedDate: daysFromToday(0),
          expiryDate: daysFromToday(2),
        },
      ],
    });
    const wholeLot = required(
      (await admin.inventory.detail({ id: whole.id })).lots[0]
    );
    await cocina.inventory.convertToPortions({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      sourceLotId: wholeLot.id,
      sourceQuantity: "1",
      actualYield: "4",
      sourceProductId: cake.id,
      outputProductId: sliceOffering.id,
    });
    const immediate = await mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: (await table()).id,
      items: [{ productId: sliceOffering.id, quantity: 1 }],
    });
    const line = required(immediate.items[0]);
    await mesera.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: immediate.id,
      itemIds: [line.id],
    });
    const shift = await openShift();
    await caja.orders.processPayment({
      orderId: immediate.id,
      paymentMethod: "efectivo",
    });
    const confirmed = await caja.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Cliente corte",
      customerPhone: "3100000021",
      fulfillmentDate: daysFromToday(2),
      fulfillmentChannel: "pickup",
      items: [{ productId: sliceOffering.id, quantity: 2 }],
    });
    await cocina.encargos.schedule({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
    });
    await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 800,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
    });
    const encargoLine = required(confirmed.agreement.lines[0]);
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      reason: "Dejar una porción",
      lines: [
        {
          orderItemId: encargoLine.orderItemId,
          productId: sliceOffering.id,
          quantity: 1,
        },
      ],
    });
    if (revised.payment.balance > 0) {
      await caja.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: revised.id,
        amount: revised.payment.balance,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: shift.id,
      });
    }
    await mesera.encargos.completeHandover({
      operationId: crypto.randomUUID(),
      encargoId: revised.id,
      expectedRevisionId: revised.agreement.revisionId,
    });
    const date = daysFromToday(0);
    const report = await admin.inventory.reports({
      dateFrom: date,
      dateTo: date,
    });
    const sliceUsage = required(
      report.usage.find((row) => row.itemId === slices.id)
    );
    expect(sliceUsage.sales.quantity).toBe("-2.000000");
    expect(sliceUsage.unexplainedVariance.quantity).toBe("0.000000");
    const flourUsage = required(
      report.usage.find((row) => row.itemId === flour.id)
    );
    expect(flourUsage.productionInputs.quantity).toBe("-5.000000");
    expect(
      report.historicalMargins.some((row) => row.orderItemId === line.id)
    ).toBe(true);
    expect(
      report.monetaryEvents.some(
        (row) => row.encargoId === revised.id && row.kind === "collection"
      )
    ).toBe(true);
    const current = required(await caja.cashShifts.getCurrent());
    const closed = await caja.cashShifts.close({
      closingCash: current.summary.expectedCash,
    });
    expect(closed.summary.expectedCash).toBeGreaterThan(0);
  });
});
