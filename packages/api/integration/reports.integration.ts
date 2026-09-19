import { afterAll, beforeAll, describe, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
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

const adminId = "20000000-0000-4000-8000-000000000020";
const cajaId = "20000000-0000-4000-8000-000000000021";
const meseraId = "20000000-0000-4000-8000-000000000022";
const cocinaId = "20000000-0000-4000-8000-000000000023";

function callerFor(
  role: "admin" | "mesera" | "cocina" | "caja",
  userId: string
) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Reportes ${role}`,
        email: `${role}-reportes@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `reportes-${role}`,
        userId,
        token: `reportes-${role}`,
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
});

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: adminId,
      name: "Reportes admin",
      email: "reportes-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Reportes caja",
      email: "reportes-caja@example.test",
      role: "caja",
    },
    {
      id: meseraId,
      name: "Reportes mesera",
      email: "reportes-mesera@example.test",
      role: "mesera",
    },
    {
      id: cocinaId,
      name: "Reportes cocina",
      email: "reportes-cocina@example.test",
      role: "cocina",
    },
  ]);
});

async function table() {
  return required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 8000,
    })
  );
}

async function catalog(
  name: string,
  price = 2500,
  fulfillmentMode: "kitchen_required" | "ready_to_serve" = "kitchen_required"
) {
  const category = required(
    await admin.categories.create({ name: `Rpt ${name}` })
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
  }> = []
) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId,
    purchaseUnit: "unit",
    quantity,
    totalCost,
    source: "Reportes",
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

async function collect(
  encargoId: string,
  amount: number,
  channel: "pickup" | "delivery" = "pickup",
  occurredAt?: string
) {
  const shift = await openShift();
  return await caja.encargos.recordPayment({
    operationId: crypto.randomUUID(),
    encargoId,
    amount,
    paymentMethod: "efectivo",
    collectionChannel: channel,
    cashShiftId: shift.id,
    ...(channel === "delivery" ? { collectorName: "Recaudador reportes" } : {}),
    ...(occurredAt ? { occurredAt } : {}),
  });
}

async function todayReport(
  filters: { itemId?: string; productId?: string } = {}
) {
  const date = daysFromToday(0);
  return await admin.inventory.reports({
    dateFrom: date,
    dateTo: date,
    ...filters,
  });
}

function usageFor(
  report: Awaited<ReturnType<typeof todayReport>>,
  itemId: string
) {
  return required(report.usage.find((row) => row.itemId === itemId));
}

describe.serial("usage, variance, and material margins", () => {
  test("reconciles receipts, production, sales, waste, and counts without double-counting waste", async () => {
    const offering = await catalog("Uso reconciliado");
    const flour = await item("Harina reconciliada");
    const output = await item("Salida reconciliada");
    await receive(flour.id, "20", "200");
    await publish(offering.id, output.id, [
      { itemId: flour.id, quantity: "4" },
    ]);
    await cocina.inventory.recordCompletedProduction({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      quantity: 2,
      modifierIds: [],
      outputQuantity: "2",
      lots: [],
    });
    const created = await mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: (await table()).id,
      items: [{ productId: offering.id, quantity: 1 }],
    });
    const line = required(created.items[0]);
    await cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: line.id,
      status: "preparing",
    });
    await cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: line.id,
      status: "ready",
      outputQuantity: "1",
      lots: [],
    });
    await mesera.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: [line.id],
    });
    await admin.inventory.remove({
      operationId: crypto.randomUUID(),
      itemId: flour.id,
      lotId: null,
      quantity: "1",
      reason: "waste",
    });
    await admin.inventory.remove({
      operationId: crypto.randomUUID(),
      itemId: output.id,
      lotId: null,
      quantity: "1",
      reason: "own_consumption",
    });
    const beforeCount = await admin.inventory.detail({ id: flour.id });
    await admin.inventory.correctStock({
      operationId: crypto.randomUUID(),
      itemId: flour.id,
      kind: "count",
      lotId: null,
      version: required(beforeCount.correctionVersion),
      countedQuantity: "6",
      reason: "Conteo físico",
      source: "Planilla",
    });
    const report = await todayReport({ itemId: flour.id });
    const flourUsage = usageFor(report, flour.id);
    expect(flourUsage.receipts.quantity).toBe("20.000000");
    expect(flourUsage.productionInputs.quantity).toBe("-12.000000");
    expect(flourUsage.theoreticalUse.quantity).toBe("12.000000");
    expect(flourUsage.observedUsage.quantity).toBe("12.000000");
    expect(flourUsage.usageVariance.quantity).toBe("0.000000");
    expect(flourUsage.waste.quantity).toBe("-1.000000");
    expect(flourUsage.unexplainedVariance.quantity).toBe("-1.000000");
    expect(flourUsage.unexplainedVariance.correctionIds).toHaveLength(1);
    expect(flourUsage.waste.movementIds.length).toBeGreaterThan(0);
    expect(flourUsage.remaining.quantity).toBe("6.000000");
    const outputReport = await todayReport({ itemId: output.id });
    const outputUsage = usageFor(outputReport, output.id);
    expect(outputUsage.ownConsumption.quantity).toBe("-1.000000");
    expect(outputUsage.sales.quantity).toBe("-1.000000");
    expect(outputUsage.unexplainedVariance.quantity).toBe("0.000000");
  });

  test("historical margins use agreed amounts, original posted costs, portions, and fulfilled encargos", async () => {
    const cake = await catalog("Torta porciones", 8000);
    const slice = await catalog("Porción reportes", 1500, "ready_to_serve");
    const whole = await item("Torta entera reportes", {
      lotTracked: true,
      expiryTracked: true,
    });
    const slices = await item("Porciones reportes", {
      lotTracked: true,
      expiryTracked: true,
    });
    await receive(whole.id, "1", "80", [
      {
        label: "Torta reportes",
        quantity: "1",
        receivedDate: daysFromToday(-1),
        expiryDate: daysFromToday(14),
      },
    ]);
    await admin.inventory.setPortionPolicy({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      outputItemId: slices.id,
      configuredYield: "8",
      sourceProductId: cake.id,
      outputProductId: slice.id,
    });
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: cake.id,
      itemId: whole.id,
      quantityPerUnit: "1",
    });
    await admin.inventory.activateDirectStock({
      operationId: crypto.randomUUID(),
      productId: slice.id,
      itemId: slices.id,
      quantityPerUnit: "1",
    });
    const sourceLot = required(
      (await admin.inventory.detail({ id: whole.id })).lots[0]
    );
    await cocina.inventory.convertToPortions({
      operationId: crypto.randomUUID(),
      sourceItemId: whole.id,
      sourceLotId: sourceLot.id,
      sourceQuantity: "1",
      actualYield: "8",
      sourceProductId: cake.id,
      outputProductId: slice.id,
    });
    const sold = await mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: (await table()).id,
      items: [{ productId: slice.id, quantity: 1 }],
    });
    await mesera.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: sold.id,
      itemIds: sold.items.map((row) => row.id),
    });
    const offering = await catalog("Encargo margen", 4000);
    const flour = await item("Harina encargo margen");
    const output = await item("Salida encargo margen");
    await receive(flour.id, "50", "100");
    await publish(offering.id, output.id, [
      { itemId: flour.id, quantity: "10" },
    ]);
    const confirmed = await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Margen encargo",
      customerPhone: "3100000020",
      fulfillmentDate: daysFromToday(7),
      fulfillmentChannel: "pickup",
      items: [{ productId: offering.id, quantity: 1 }],
    });
    await cocina.encargos.schedule({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
    });
    const encargoLine = required(confirmed.agreement.lines[0]);
    await cocina.encargos.startPreparation({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      orderItemId: encargoLine.orderItemId,
    });
    await cocina.encargos.completePreparation({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      orderItemId: encargoLine.orderItemId,
      outputQuantity: "1",
    });
    await collect(confirmed.id, 4000);
    await mesera.encargos.completeHandover({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
    });
    const report = await todayReport();
    const sliceMargin = required(
      report.historicalMargins.find((row) => row.itemId === slices.id)
    );
    expect(sliceMargin.agreedSaleAmount).toBe("1500");
    expect(sliceMargin.postedMaterialCost).toBe("10.0000000000");
    expect(sliceMargin.marginOverMaterials).toBe("1490");
    expect(sliceMargin.modifiersIncludedOnce).toBe(true);
    expect(sliceMargin.purpose).toBe("margen_historico_materiales");
    expect(sliceMargin.lotId).toBeTruthy();
    const sliceUsage = usageFor(report, slices.id);
    expect(sliceUsage.conversionOutputs.movementIds.length).toBeGreaterThan(0);
    const encargoMargin = required(
      report.historicalMargins.find((row) => row.encargoId === confirmed.id)
    );
    expect(encargoMargin.agreedSaleAmount).toBe("4000");
    expect(encargoMargin.postedMaterialCost).toBe("20.0000000000");
    expect(encargoMargin.marginOverMaterials).toBe("3980");
    expect(encargoMargin.completedAt).toBeTruthy();
    const flourUsage = usageFor(report, flour.id);
    expect(flourUsage.sales.quantity).toBe("0.000000");
    expect(flourUsage.productionInputs.quantity).toBe("-10.000000");
  });

  test("catalog and recipe edits leave historical values unchanged and count modifiers once", async () => {
    const offering = await catalog("Historial inmutable", 2000);
    const group = required(
      await admin.products.createModifierGroup({
        productId: offering.id,
        name: "Extras",
      })
    );
    const extra = required(
      await admin.products.createModifier({
        groupId: required(group.id),
        name: "Extra",
        priceDelta: 500,
      })
    );
    const flour = await item("Harina inmutable");
    const output = await item("Salida inmutable");
    await receive(flour.id, "30", "30");
    const firstRecipe = await publish(offering.id, output.id, [
      { itemId: flour.id, quantity: "3" },
    ]);
    const created = await mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: (await table()).id,
      items: [
        {
          productId: offering.id,
          quantity: 1,
          modifiers: [{ modifierId: extra.id }],
        },
      ],
    });
    const line = required(created.items[0]);
    expect(line.unitPrice).toBe(2500);
    await cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: line.id,
      status: "preparing",
    });
    await cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: line.id,
      status: "ready",
      outputQuantity: "1",
      lots: [],
    });
    await mesera.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: [line.id],
    });
    const beforeEdits = await todayReport({ productId: offering.id });
    const historical = required(
      beforeEdits.historicalMargins.find((row) => row.orderItemId === line.id)
    );
    expect(historical.agreedSaleAmount).toBe("2500");
    expect(historical.unitPrice).toBe(2500);
    const flourBefore = usageFor(beforeEdits, flour.id);
    expect(flourBefore.theoreticalUse.quantity).toBe("3.000000");
    await admin.products.update({
      id: offering.id,
      price: 9000,
      reason: "Precio nuevo",
    });
    await admin.inventory.publishRecipe({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      yieldQuantity: "1",
      outputItemId: output.id,
      components: [{ itemId: flour.id, quantity: "9", role: "ingredient" }],
      optionEffects: [],
    });
    const afterEdits = await todayReport({ productId: offering.id });
    const unchanged = required(
      afterEdits.historicalMargins.find((row) => row.orderItemId === line.id)
    );
    expect(unchanged.agreedSaleAmount).toBe(historical.agreedSaleAmount);
    expect(unchanged.postedMaterialCost).toBe(historical.postedMaterialCost);
    expect(unchanged.marginOverMaterials).toBe(historical.marginOverMaterials);
    expect(usageFor(afterEdits, flour.id).theoreticalUse.quantity).toBe(
      "3.000000"
    );
    const current = required(
      afterEdits.currentEstimates.find((row) => row.productId === offering.id)
    );
    expect(current.purpose).toBe("estimacion_actual_receta");
    expect(current.currentCatalogPrice).toBe(9000);
    expect(current.recipeRevisionId).not.toBe(firstRecipe.revisionId);
    expect(current.disclaimer).toContain("No es el margen histórico");
    expect(current.estimate?.lines[0]?.quantity).toBe("9.000000");
  });

  test("incomplete posted costs stay incomplete after later receipts and valuation baselines", async () => {
    const offering = await catalog("Costo incompleto");
    const flour = await item("Harina incompleta");
    const output = await item("Salida incompleta");
    await receive(flour.id, "10", null);
    await publish(offering.id, output.id, [
      { itemId: flour.id, quantity: "2" },
    ]);
    const created = await mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: (await table()).id,
      items: [{ productId: offering.id, quantity: 1 }],
    });
    const line = required(created.items[0]);
    await cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: line.id,
      status: "preparing",
    });
    await cocina.orders.updateItemStatus({
      operationId: crypto.randomUUID(),
      itemId: line.id,
      status: "ready",
      outputQuantity: "1",
      lots: [],
    });
    await mesera.orders.markItemsDelivered({
      operationId: crypto.randomUUID(),
      orderId: created.id,
      itemIds: [line.id],
    });
    await receive(flour.id, "10", "500");
    const flourDetail = await admin.inventory.detail({ id: flour.id });
    await admin.inventory.correctStock({
      operationId: crypto.randomUUID(),
      itemId: flour.id,
      version: required(flourDetail.correctionVersion),
      kind: "valuation",
      stockValue: "400",
      reason: "Base actual",
      source: "Revisión",
    });
    const report = await todayReport({ productId: offering.id });
    const sale = required(
      report.historicalMargins.find((row) => row.orderItemId === line.id)
    );
    expect(sale.status).toBe("incomplete");
    expect(sale.postedMaterialCost).toBeNull();
    expect(sale.marginOverMaterials).toBeNull();
    expect(usageFor(report, flour.id).productionInputs.status).toBe(
      "incomplete"
    );
    const current = required(
      report.currentEstimates.find((row) => row.productId === offering.id)
    );
    expect(current.purpose).toBe("estimacion_actual_receta");
  });

  test("advances, refunds, and retention are cash events; dispatch is not a sale", async () => {
    const offering = await catalog("Caja no es venta", 4000);
    const flour = await item("Harina caja");
    const output = await item("Salida caja");
    await receive(flour.id, "40", "80");
    await publish(offering.id, output.id, [
      { itemId: flour.id, quantity: "5" },
    ]);
    const yesterday = `${daysFromToday(-1)}T17:00:00.000Z`;
    const confirmed = await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Caja distinta",
      customerPhone: "3100000021",
      fulfillmentDate: daysFromToday(3),
      fulfillmentChannel: "delivery",
      deliveryAddress: "Calle 8 #9-10",
      items: [{ productId: offering.id, quantity: 2 }],
    });
    await collect(confirmed.id, 8000, "delivery", yesterday);
    await cocina.encargos.schedule({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
    });
    const line = required(confirmed.agreement.lines[0]);
    await cocina.encargos.startPreparation({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      orderItemId: line.orderItemId,
    });
    await cocina.encargos.completePreparation({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      orderItemId: line.orderItemId,
      outputQuantity: "2",
    });
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      retainedAmount: 2000,
      reason: "Retener la pieza cancelada",
      lines: [
        {
          orderItemId: line.orderItemId,
          productId: offering.id,
          quantity: 1,
        },
      ],
      dispositions: [
        {
          orderItemId: line.orderItemId,
          allocations: [{ destination: "waste", quantity: "1" }],
        },
      ],
    });
    const authorized = await admin.encargos.authorizeRefund({
      operationId: crypto.randomUUID(),
      encargoId: revised.id,
      amount: 2000,
      reason: "Devolver el excedente",
    });
    const shift = await openShift();
    await caja.encargos.executeRefund({
      operationId: crypto.randomUUID(),
      authorizationId: required(authorized.refundAuthorization).id,
      amount: 2000,
      paymentMethod: "efectivo",
      collectionChannel: "delivery",
      collectorName: "Recaudador reportes",
      cashShiftId: shift.id,
    });
    await mesera.encargos.dispatch({
      operationId: crypto.randomUUID(),
      encargoId: revised.id,
      expectedRevisionId: revised.agreement.revisionId,
    });
    const beforeComplete = await todayReport({ itemId: output.id });
    expect(
      beforeComplete.historicalMargins.filter(
        (row) => row.encargoId === revised.id
      )
    ).toHaveLength(0);
    expect(
      beforeComplete.fulfillmentEvents.some(
        (row) => row.kind === "dispatch" && row.isProductSale === false
      )
    ).toBe(true);
    await mesera.encargos.completeHandover({
      operationId: crypto.randomUUID(),
      encargoId: revised.id,
      expectedRevisionId: revised.agreement.revisionId,
    });
    const report = await todayReport();
    const sales = report.historicalMargins.filter(
      (row) => row.encargoId === revised.id
    );
    expect(sales).toHaveLength(1);
    expect(sales[0]?.agreedSaleAmount).toBe("4000");
    const cash = report.monetaryEvents.filter(
      (row) => row.encargoId === revised.id
    );
    expect(cash.some((row) => row.kind === "collection")).toBe(false);
    expect(cash.some((row) => row.kind === "refund")).toBe(true);
    expect(cash.some((row) => row.kind === "retention")).toBe(true);
    expect(cash.every((row) => row.isProductSale === false)).toBe(true);
    expect(cash.every((row) => row.purpose === "evento_de_caja")).toBe(true);
    const yesterdayDate = daysFromToday(-1);
    const yesterdayReport = await admin.inventory.reports({
      dateFrom: yesterdayDate,
      dateTo: yesterdayDate,
    });
    expect(
      yesterdayReport.monetaryEvents.some(
        (row) => row.encargoId === revised.id && row.kind === "collection"
      )
    ).toBe(true);
    expect(
      yesterdayReport.historicalMargins.some(
        (row) => row.encargoId === revised.id
      )
    ).toBe(false);
    const outputUsage = usageFor(report, output.id);
    expect(outputUsage.waste.quantity).toBe("-1.000000");
    expect(outputUsage.sales.quantity).toBe("-1.000000");
    expect(outputUsage.unexplainedVariance.quantity).toBe("0.000000");
  });

  test("only admin reads report costs and operational projections still strip them", async () => {
    const offering = await catalog("Permiso costos");
    const flour = await item("Harina permiso");
    const output = await item("Salida permiso");
    await receive(flour.id, "8", "80");
    const recipe = await publish(offering.id, output.id, [
      { itemId: flour.id, quantity: "2" },
    ]);
    await cocina.inventory.recordCompletedProduction({
      operationId: crypto.randomUUID(),
      productId: offering.id,
      recipeRevisionId: recipe.revisionId ?? undefined,
      quantity: 1,
      modifierIds: [],
      outputQuantity: "1",
      lots: [],
    });
    const input = { dateFrom: daysFromToday(0), dateTo: daysFromToday(0) };
    await expect(cocina.inventory.reports(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caja.inventory.reports(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(mesera.inventory.reports(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const cocinaRecipe = await cocina.inventory.recipe({
      productId: offering.id,
    });
    expect(cocinaRecipe.estimate).toBeNull();
    const productions = await cocina.inventory.productions();
    const recorded = required(
      productions.find((row) => row.productId === offering.id)
    );
    expect(recorded.consumedValue).toBeUndefined();
    const adminReport = await admin.inventory.reports(input);
    expect(adminReport.disclaimer).toContain("eventos de caja");
    expect(adminReport.usage.some((row) => row.itemId === flour.id)).toBe(true);
  });
});
