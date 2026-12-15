import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { product, user } = await import("@alina/db/schema");
const { eq } = await import("drizzle-orm");
const { appRouter } = await import("../src/routers");

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
}

const adminId = "13000000-0000-4000-8000-000000000013";
function callerFor(role: "admin" | "mesera" | "cocina" | "caja") {
  return appRouter.createCaller({
    session: {
      user: {
        id: adminId,
        name: "Encargos",
        email: `${role}-encargos@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `encargos-${role}`,
        userId: adminId,
        token: `encargos-${role}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
  });
}

const admin = callerFor("admin");
const mesera = callerFor("mesera");
const caja = callerFor("caja");
const cocina = callerFor("cocina");

beforeAll(async () => {
  await db.insert(user).values({
    id: adminId,
    name: "Encargos admin",
    email: "encargos-admin@example.test",
    role: "admin",
  });
});

async function catalog(name: string, price = 1000) {
  const category = required(
    await admin.categories.create({ name: `Encargos ${name}` })
  );
  const created = required(
    await admin.products.create({
      name,
      price,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
      description: `${name} original`,
    })
  );
  return { category, product: created };
}

async function item(
  name: string,
  increment = "1",
  unit: "g" | "ml" | "unit" = "unit"
) {
  return await admin.inventory.create({
    name,
    canonicalUnit: unit,
    increment,
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 0,
    purchaseUnits: [{ name: unit, factor: "1" }],
  });
}

async function receive(
  itemId: string,
  quantity: string,
  totalCost: string,
  purchaseUnit = "unit"
) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId,
    purchaseUnit,
    quantity,
    totalCost,
    source: "Encargos fixture",
    lots: [],
  });
}

test("mesera confirms any-product encargo without table or advance", async () => {
  const cake = await catalog("Torta encargo", 5000);
  const bun = await catalog("Pan encargo", 500);
  const drink = await catalog("Bebida encargo", 800);
  const flour = await item("Harina encargo", "1", "g");
  const cakeOutput = await item("Torta output");
  const bunItem = await item("Pan fisico");
  await receive(flour.id, "50", "100", "g");
  await receive(bunItem.id, "2", "20");
  const group = required(
    await admin.products.createModifierGroup({
      productId: cake.product.id,
      name: "Cobertura",
    })
  );
  const chocolate = required(
    await admin.products.createModifier({
      groupId: required(group.id),
      name: "Chocolate",
      priceDelta: 200,
    })
  );
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: cake.product.id,
    yieldQuantity: "1",
    outputItemId: cakeOutput.id,
    components: [{ itemId: flour.id, quantity: "20", role: "ingredient" }],
    optionEffects: [],
  });
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: bun.product.id,
    itemId: bunItem.id,
    quantityPerUnit: "1",
  });
  await admin.inventory.setInventoryPolicy({
    productId: drink.product.id,
    policy: "untracked",
  });
  const flourBefore = await admin.inventory.detail({ id: flour.id });
  const bunBefore = await admin.inventory.detail({ id: bunItem.id });
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Ana Pérez",
    customerPhone: "3001234567",
    fulfillmentDate: "2026-10-01",
    fulfillmentChannel: "delivery",
    deliveryAddress: "Calle 10 #4-20",
    deliveryDetails: "Apartamento 302",
    items: [
      {
        productId: cake.product.id,
        quantity: 2,
        modifiers: [{ modifierId: chocolate.id }],
      },
      { productId: bun.product.id, quantity: 1 },
      { productId: drink.product.id, quantity: 3 },
    ],
  });
  expect(confirmed.customerName).toBe("Ana Pérez");
  expect(confirmed.customerPhone).toBe("3001234567");
  expect(confirmed.fulfillmentDate).toBe("2026-10-01");
  expect(confirmed.fulfillmentChannel).toBe("delivery");
  expect(confirmed.deliveryAddress).toBe("Calle 10 #4-20");
  expect(confirmed.confirmation.status).toBe("confirmed");
  expect(confirmed.preparation.status).toBe("pending");
  expect(confirmed.handover.status).toBe("pending");
  expect(confirmed.agreement.lines).toHaveLength(3);
  expect(
    confirmed.agreement.lines.find((line) => line.productId === cake.product.id)
  ).toMatchObject({
    quantity: 2,
    unitPrice: 5200,
    productName: "Torta encargo",
    productDescription: "Torta encargo original",
  });
  expect(
    confirmed.agreement.lines.find((line) => line.productId === bun.product.id)
  ).toMatchObject({ quantity: 1, unitPrice: 500 });
  expect(
    confirmed.agreement.lines.find(
      (line) => line.productId === drink.product.id
    )
  ).toMatchObject({ quantity: 3, unitPrice: 800 });
  expect(confirmed.payment).toEqual({
    status: "unpaid",
    totalAmount: 13_300,
    paidAmount: 0,
    collectedAmount: 0,
    refundedAmount: 0,
    retainedAmount: 0,
    allocatedAmount: 0,
    excessAmount: 0,
    balance: 13_300,
    events: [],
  });
  expect(confirmed.cancellation.status).toBe("active");
  expect(confirmed.refundAuthorization).toBeNull();
  const flourNeed = confirmed.requirements.find(
    (row) => row.itemId === flour.id
  );
  const bunNeed = confirmed.requirements.find(
    (row) => row.itemId === bunItem.id
  );
  expect(flourNeed).toMatchObject({
    requiredQuantity: "40.000000",
    availableQuantity: "50.000000",
    shortageQuantity: "0.000000",
    allocatedQuantity: "0.000000",
  });
  expect(bunNeed).toMatchObject({
    requiredQuantity: "1.000000",
    allocatedQuantity: "0.000000",
  });
  expect(
    await admin.inventory.orderCommitments({ orderId: confirmed.orderId })
  ).toEqual([]);
  const flourAfter = await admin.inventory.detail({ id: flour.id });
  const bunAfter = await admin.inventory.detail({ id: bunItem.id });
  expect(flourAfter.availableQuantity).toBe(flourBefore.availableQuantity);
  expect(flourAfter.physicalQuantity).toBe(flourBefore.physicalQuantity);
  expect(bunAfter.availableQuantity).toBe(bunBefore.availableQuantity);
  expect(confirmed).not.toHaveProperty("valuation");
  expect(JSON.stringify(confirmed)).not.toContain("averageCost");
  const listed = await caja.encargos.list();
  expect(listed.some((row) => row.id === confirmed.id)).toBe(true);
  const detail = await caja.encargos.detail({ id: confirmed.id });
  expect(detail.agreement.revisionId).toBe(confirmed.agreement.revisionId);
  const active = await caja.orders.getActive();
  expect(active.some((row) => row.id === confirmed.orderId)).toBe(false);
});

test("missing contact or delivery data is rejected", async () => {
  const { product: offering } = await catalog("Contacto");
  await expect(
    mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "",
      customerPhone: "3001234567",
      fulfillmentDate: "2026-10-02",
      fulfillmentChannel: "pickup",
      items: [{ productId: offering.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Ana",
      customerPhone: "12",
      fulfillmentDate: "2026-10-02",
      fulfillmentChannel: "pickup",
      items: [{ productId: offering.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(
    caja.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Ana",
      customerPhone: "3001234567",
      fulfillmentDate: "2026-10-02",
      fulfillmentChannel: "delivery",
      items: [{ productId: offering.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

test("later catalog edits leave the confirmed agreement unchanged", async () => {
  const { product: offering } = await catalog("Precio fijo", 1000);
  const confirmed = await caja.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Luis",
    customerPhone: "3011111111",
    fulfillmentDate: "2026-10-03",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 2, agreedUnitPrice: 1500 }],
  });
  expect(confirmed.agreement.lines[0]).toMatchObject({
    unitPrice: 1500,
    productName: "Precio fijo",
    productDescription: "Precio fijo original",
    quantity: 2,
  });
  expect(confirmed.payment.totalAmount).toBe(3000);
  await admin.products.update({
    id: offering.id,
    name: "Precio cambiado",
    description: "Nueva descripción",
    price: 9999,
    categoryId: offering.categoryId,
    reason: "Lista nueva",
  });
  const detail = await mesera.encargos.detail({ id: confirmed.id });
  expect(detail.agreement.lines[0]).toMatchObject({
    unitPrice: 1500,
    productName: "Precio fijo",
    productDescription: "Precio fijo original",
  });
  expect(detail.payment.totalAmount).toBe(3000);
  expect(detail.agreement.lines[0]?.catalogPriceHistoryId).toBeTruthy();
});

test("confirmation records future shortages without allocating stock", async () => {
  const { product: offering } = await catalog("Escasez");
  const milk = await item("Leche encargo", "1", "ml");
  const output = await item("Leche output");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: milk.id,
    purchaseUnit: "ml",
    quantity: "30",
    totalCost: "30",
    source: "Poca leche",
    lots: [],
  });
  const published = await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: offering.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: milk.id, quantity: "40", role: "ingredient" }],
    optionEffects: [],
  });
  const before = await admin.inventory.detail({ id: milk.id });
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Carla",
    customerPhone: "3022222222",
    fulfillmentDate: "2026-10-04",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 2 }],
  });
  expect(confirmed.requirements).toEqual([
    {
      itemId: milk.id,
      itemName: milk.name,
      requiredQuantity: "80.000000",
      availableQuantity: "30.000000",
      shortageQuantity: "50.000000",
      allocatedQuantity: "0.000000",
      consumedQuantity: "0.000000",
      state: "demand",
    },
  ]);
  expect(confirmed.agreement.lines[0]?.recipeRevisionId).toBe(
    published.revisionId
  );
  const after = await admin.inventory.detail({ id: milk.id });
  expect(after.availableQuantity).toBe(before.availableQuantity);
  expect(after.reservedQuantity).toBe("0.000000");
  expect(
    await admin.inventory.orderCommitments({ orderId: confirmed.orderId })
  ).toEqual([]);
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: offering.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: milk.id, quantity: "10", role: "ingredient" }],
    optionEffects: [],
  });
  const detail = await caja.encargos.detail({ id: confirmed.id });
  expect(detail.agreement.lines[0]?.recipeRevisionId).toBe(
    published.revisionId
  );
  expect(detail.requirements[0]?.requiredQuantity).toBe("80.000000");
});

test("taking an encargo does not grant payment, adjustment or cost reading", async () => {
  const { product: offering } = await catalog("Permisos");
  await expect(
    cocina.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Nora",
      customerPhone: "3033333333",
      fulfillmentDate: "2026-10-05",
      fulfillmentChannel: "pickup",
      items: [{ productId: offering.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Nora",
    customerPhone: "3033333333",
    fulfillmentDate: "2026-10-05",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  expect(confirmed.payment.paidAmount).toBe(0);
  await expect(
    mesera.products.priceHistory({ productId: offering.id })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  const stock = await item("Ajuste encargo");
  await expect(
    mesera.inventory.correctStock({
      operationId: crypto.randomUUID(),
      kind: "count",
      itemId: stock.id,
      countedQuantity: "1",
      lotId: null,
      version: "stale",
      source: "conteo",
      reason: "no debe poder",
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("identical confirmation retries replay and conflicting payloads are rejected", async () => {
  const { product: offering } = await catalog("Reintento");
  const payload = {
    operationId: crypto.randomUUID(),
    customerName: "Rita",
    customerPhone: "3044444444",
    fulfillmentDate: "2026-10-06",
    fulfillmentChannel: "pickup" as const,
    items: [{ productId: offering.id, quantity: 1 }],
  };
  const first = await mesera.encargos.confirm(payload);
  expect(await mesera.encargos.confirm(payload)).toEqual(first);
  await expect(
    mesera.encargos.confirm({
      ...payload,
      customerName: "Otra persona",
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const [row] = await db
    .select({ stockCount: product.stockCount })
    .from(product)
    .where(eq(product.id, offering.id));
  expect(row?.stockCount).toBeNull();
});

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

test("the list narrows by status, fulfillment date range and customer text", async () => {
  const { product: offering } = await catalog("Filtros de lista");
  const confirmFor = async (
    customerName: string,
    customerPhone: string,
    fulfillmentDate: string
  ) =>
    await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName,
      customerPhone,
      fulfillmentDate,
      fulfillmentChannel: "pickup",
      items: [{ productId: offering.id, quantity: 1 }],
    });
  const early = await confirmFor("Inés Gómez", "3050000001", "2031-03-01");
  const middle = await confirmFor("Julio Ruiz", "3050000002", "2031-03-05");
  const late = await confirmFor("Ines Ruiz", "3050000003", "2031-03-10");
  await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: middle.id,
  });
  await admin.encargos.cancelUnprepared({
    operationId: crypto.randomUUID(),
    encargoId: late.id,
    refundAmount: 0,
    reason: "El cliente desistió",
  });
  const march = { fulfillmentFrom: "2031-03-01", fulfillmentTo: "2031-03-31" };

  expect(
    ids(
      await caja.encargos.list({
        fulfillmentFrom: "2031-03-01",
        fulfillmentTo: "2031-03-05",
      })
    )
  ).toEqual([middle.id, early.id]);
  expect(
    ids(await caja.encargos.list({ ...march, status: "pending" }))
  ).toEqual([early.id]);
  expect(ids(await caja.encargos.list({ ...march, status: "ready" }))).toEqual([
    middle.id,
  ]);
  expect(
    ids(await caja.encargos.list({ ...march, status: "cancelled" }))
  ).toEqual([late.id]);
  expect(
    ids(await caja.encargos.list({ ...march, customer: "  INES " }))
  ).toEqual([late.id, early.id]);
  expect(
    ids(await caja.encargos.list({ ...march, customer: "3050000002" }))
  ).toEqual([middle.id]);
  expect(ids(await caja.encargos.list())).toEqual(
    expect.arrayContaining([early.id, middle.id, late.id])
  );
  await expect(
    caja.encargos.list({ fulfillmentFrom: "marzo" })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});
