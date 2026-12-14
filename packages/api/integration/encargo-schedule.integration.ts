import { beforeAll, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { user } = await import("@alina/db/schema");
const { sql } = await import("drizzle-orm");
const { appRouter } = await import("../src/routers");

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
}

const adminId = "15000000-0000-4000-8000-000000000015";
function callerFor(role: "admin" | "mesera" | "cocina" | "caja") {
  return appRouter.createCaller({
    session: {
      user: {
        id: adminId,
        name: "Encargo schedule",
        email: `${role}-encargo-schedule@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `encargo-schedule-${role}`,
        userId: adminId,
        token: `encargo-schedule-${role}`,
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
    name: "Encargo schedule admin",
    email: "encargo-schedule-admin@example.test",
    role: "admin",
  });
});

async function catalog(name: string, price = 1000) {
  const category = required(
    await admin.categories.create({ name: `Agenda ${name}` })
  );
  const created = required(
    await admin.products.create({
      name,
      price,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
      description: name,
    })
  );
  return created;
}

async function item(
  name: string,
  options: {
    expiryTracked?: boolean;
    lotTracked?: boolean;
    unit?: "g" | "ml" | "unit";
  } = {}
) {
  const unit = options.unit ?? "unit";
  return await admin.inventory.create({
    name,
    canonicalUnit: unit,
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: options.lotTracked ?? false,
    expiryTracked: options.expiryTracked ?? false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: unit, factor: "1" }],
  });
}

async function receive(
  itemId: string,
  quantity: string,
  totalCost: string,
  lots: Parameters<typeof admin.inventory.receive>[0]["lots"] = [],
  purchaseUnit = "unit"
) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId,
    purchaseUnit,
    quantity,
    totalCost,
    source: "Agenda fixture",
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

async function confirmRecipe(
  name: string,
  fulfillmentDate: string,
  quantity = 1
) {
  const offering = await catalog(name);
  const flour = await item(`${name} harina`);
  const output = await item(`${name} salida`);
  await receive(flour.id, "40", "80");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "20" }]);
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Agenda",
    customerPhone: "3100000000",
    fulfillmentDate,
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity }],
  });
  return { confirmed, flour, offering, output };
}

test("confirmation stays reservation-free and scheduling converts demand", async () => {
  const { confirmed, flour } = await confirmRecipe("Sin reserva", "2026-10-10");
  expect(confirmed.preparation.status).toBe("pending");
  expect(confirmed.reservations).toEqual([]);
  expect(confirmed.requirements[0]).toMatchObject({
    itemId: flour.id,
    allocatedQuantity: "0.000000",
    state: "demand",
  });
  expect(
    await admin.inventory.orderCommitments({ orderId: confirmed.orderId })
  ).toEqual([]);
  const before = await admin.inventory.detail({ id: flour.id });
  const scheduled = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  expect(scheduled.preparation.status).toBe("scheduled");
  expect(scheduled.preparation.covered).toBe(true);
  expect(scheduled.reservations).toMatchObject([
    {
      itemId: flour.id,
      quantity: "20.000000",
      status: "active",
      plannedUseDate: "2026-10-10",
    },
  ]);
  expect(scheduled.requirements[0]).toMatchObject({
    allocatedQuantity: "20.000000",
    shortageQuantity: "0.000000",
    state: "needed",
  });
  const after = await admin.inventory.detail({ id: flour.id });
  expect(after.physicalQuantity).toBe(before.physicalQuantity);
  expect(after.reservedQuantity).toBe("20.000000");
  await expect(
    mesera.encargos.schedule({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
    })
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("FEFO uses the planned handover date so earlier-expiring lots stay unallocated", async () => {
  const offering = await catalog("Vencimiento planificado");
  const flour = await item("Harina fecha", {
    lotTracked: true,
    expiryTracked: true,
  });
  const output = await item("Salida fecha");
  await receive(flour.id, "40", "80", [
    {
      label: "Pronto",
      quantity: "20",
      receivedDate: "2026-09-01",
      expiryDate: "2026-09-20",
    },
    {
      label: "Vigente",
      quantity: "20",
      receivedDate: "2026-09-01",
      expiryDate: "2026-12-01",
    },
  ]);
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "20" }]);
  const confirmed = await caja.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Fecha",
    customerPhone: "3100000001",
    fulfillmentDate: "2026-10-01",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const scheduled = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
    plannedPreparationDate: "2026-09-22",
  });
  const active = scheduled.reservations.filter(
    (row) => row.status === "active"
  );
  expect(active).toHaveLength(1);
  expect(active[0]?.lotLabel).toBe("Vigente");
  expect(active[0]?.plannedUseDate).toBe("2026-09-22");
  expect(scheduled.preparation.covered).toBe(true);
});

test("shared reservations block immediate orders and other encargos", async () => {
  const offering = await catalog("Stock compartido", 2000);
  const flour = await item("Harina compartida");
  const output = await item("Salida compartida");
  await receive(flour.id, "20", "40");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "20" }]);
  const first = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Primero",
    customerPhone: "3100000002",
    fulfillmentDate: "2026-10-11",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: first.id,
  });
  const second = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Segundo",
    customerPhone: "3100000003",
    fulfillmentDate: "2026-10-12",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const other = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: second.id,
  });
  expect(other.preparation.covered).toBe(false);
  expect(other.reservations.some((row) => row.status === "shortage")).toBe(
    true
  );
  const seat = required(
    await admin.tables.create({
      number: Math.floor(Math.random() * 1_000_000) + 4000,
    })
  );
  await expect(
    mesera.orders.create({
      operationId: crypto.randomUUID(),
      tableId: seat.id,
      items: [{ productId: offering.id, quantity: 1 }],
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("two schedules racing for the last stock serialize to one reservation and one shortage", async () => {
  const offering = await catalog("Ultima unidad", 2000);
  const flour = await item("Harina ultima");
  const output = await item("Salida ultima");
  await receive(flour.id, "20", "40");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "20" }]);
  const confirm = async (customerName: string, customerPhone: string) =>
    await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName,
      customerPhone,
      fulfillmentDate: "2026-10-14",
      fulfillmentChannel: "pickup",
      items: [{ productId: offering.id, quantity: 1 }],
    });
  const encargos = [
    await confirm("Carrera uno", "3100000010"),
    await confirm("Carrera dos", "3100000011"),
  ];
  const scheduled = await Promise.all(
    encargos.map(
      async (row) =>
        await cocina.encargos.schedule({
          operationId: crypto.randomUUID(),
          encargoId: row.id,
        })
    )
  );
  const statuses = scheduled
    .map((row) =>
      row.reservations
        .map((entry) => entry.status)
        .filter((status) => status !== "released")
        .join(",")
    )
    .toSorted();
  expect(statuses).toEqual(["active", "shortage"]);
  expect(
    scheduled
      .map((row) => row.preparation.covered)
      .toSorted((a, b) => Number(a) - Number(b))
  ).toEqual([false, true]);
  expect(await admin.inventory.detail({ id: flour.id })).toMatchObject({
    physicalQuantity: "20.000000",
    reservedQuantity: "20.000000",
    availableQuantity: "0.000000",
  });
});

test("concurrent retries of one schedule operation reserve once", async () => {
  const { confirmed, flour } = await confirmRecipe(
    "Reintento agenda",
    "2026-10-15"
  );
  const input = { operationId: crypto.randomUUID(), encargoId: confirmed.id };
  const [first, retry] = await Promise.all([
    cocina.encargos.schedule(input),
    cocina.encargos.schedule(input),
  ]);
  expect(retry).toEqual(first);
  expect(first.reservations).toHaveLength(1);
  expect(
    (await admin.inventory.detail({ id: flour.id })).reservedQuantity
  ).toBe("20.000000");
});

test("partial supply stays visibly unallocated and blocks production", async () => {
  const offering = await catalog("Faltante");
  const flour = await item("Harina faltante");
  const output = await item("Salida faltante");
  await receive(flour.id, "10", "20");
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "20" }]);
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Faltante",
    customerPhone: "3100000004",
    fulfillmentDate: "2026-10-13",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const scheduled = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  expect(scheduled.preparation.covered).toBe(false);
  expect(scheduled.requirements[0]).toMatchObject({
    allocatedQuantity: "10.000000",
    shortageQuantity: "10.000000",
    state: "needed",
  });
  const line = required(scheduled.agreement.lines[0]);
  await expect(
    cocina.encargos.startPreparation({
      operationId: crypto.randomUUID(),
      encargoId: scheduled.id,
      orderItemId: line.orderItemId,
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("staged production consumes assigned inputs once and transfers the output", async () => {
  const { confirmed, flour, output } = await confirmRecipe(
    "Por etapas",
    "2026-10-14"
  );
  const scheduled = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  const line = required(scheduled.agreement.lines[0]);
  const started = await cocina.encargos.startPreparation({
    operationId: crypto.randomUUID(),
    encargoId: scheduled.id,
    orderItemId: line.orderItemId,
  });
  expect(started.preparation.status).toBe("in_progress");
  expect(
    started.reservations.filter(
      (row) => row.itemId === flour.id && row.status === "consumed"
    )
  ).toHaveLength(1);
  expect(
    started.reservations.some(
      (row) => row.itemId === flour.id && row.status === "active"
    )
  ).toBe(false);
  expect(
    (await admin.inventory.detail({ id: flour.id })).physicalQuantity
  ).toBe("20.000000");
  const completed = await cocina.encargos.completePreparation({
    operationId: crypto.randomUUID(),
    encargoId: scheduled.id,
    orderItemId: line.orderItemId,
    outputQuantity: "1",
    lots: [],
  });
  expect(completed.preparation.status).toBe("ready");
  expect(
    completed.reservations.some(
      (row) => row.itemId === flour.id && row.status === "active"
    )
  ).toBe(false);
  expect(
    completed.reservations.filter(
      (row) => row.itemId === output.id && row.status === "active"
    )
  ).toMatchObject([{ quantity: "1.000000", plannedUseDate: "2026-10-14" }]);
  expect(completed.productions[0]).toMatchObject({
    orderItemId: line.orderItemId,
    status: "completed",
    outputQuantity: "1.000000",
  });
  expect(
    completed.requirements.find((row) => row.itemId === flour.id)
  ).toMatchObject({
    state: "consumed",
    allocatedQuantity: "0.000000",
  });
  expect(
    completed.requirements.find((row) => row.itemId === output.id)
  ).toMatchObject({
    state: "needed",
    allocatedQuantity: "1.000000",
  });
});

test("single-entry production and existing-stock encargos share the schedule path", async () => {
  const cake = await catalog("Torta única");
  const bun = await catalog("Pan existente");
  const flour = await item("Harina única");
  const cakeOut = await item("Torta salida");
  const bunItem = await item("Pan físico");
  await receive(flour.id, "20", "40");
  await receive(bunItem.id, "3", "9");
  await publish(cake.id, cakeOut.id, [{ itemId: flour.id, quantity: "20" }]);
  await admin.inventory.activateDirectStock({
    operationId: crypto.randomUUID(),
    productId: bun.id,
    itemId: bunItem.id,
    quantityPerUnit: "1",
  });
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Mixto",
    customerPhone: "3100000005",
    fulfillmentDate: "2026-10-15",
    fulfillmentChannel: "pickup",
    items: [
      { productId: cake.id, quantity: 1 },
      { productId: bun.id, quantity: 2 },
    ],
  });
  expect(confirmed.reservations).toEqual([]);
  const scheduled = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  expect(scheduled.preparation.status).toBe("scheduled");
  const bunLine = required(
    scheduled.agreement.lines.find((line) => line.productId === bun.id)
  );
  expect(
    scheduled.reservations.filter(
      (row) => row.orderItemId === bunLine.orderItemId
    )
  ).toMatchObject([
    { itemId: bunItem.id, quantity: "2.000000", status: "active" },
  ]);
  const cakeLine = required(
    scheduled.agreement.lines.find((line) => line.productId === cake.id)
  );
  const recorded = await cocina.encargos.recordProduction({
    operationId: crypto.randomUUID(),
    encargoId: scheduled.id,
    orderItemId: cakeLine.orderItemId,
    outputQuantity: "1",
    lots: [],
  });
  expect(recorded.preparation.status).toBe("ready");
  expect(
    recorded.reservations.some(
      (row) => row.itemId === flour.id && row.status === "active"
    )
  ).toBe(false);
  expect(
    recorded.reservations.filter((row) => row.status === "active")
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ itemId: bunItem.id, quantity: "2.000000" }),
      expect.objectContaining({ itemId: cakeOut.id, quantity: "1.000000" }),
    ])
  );
});

test("failed scheduling rolls back and the same operation can retry", async () => {
  const { confirmed, flour } = await confirmRecipe("Rollback", "2026-10-16");
  const operationId = crypto.randomUUID();
  const input = { operationId, encargoId: confirmed.id };
  await db.run(
    sql`CREATE TRIGGER reject_encargo_reservation BEFORE INSERT ON stock_reservation BEGIN SELECT RAISE(ABORT, 'injected reservation failure'); END`
  );
  try {
    await expect(cocina.encargos.schedule(input)).rejects.toThrow();
    const afterFail = await caja.encargos.detail({ id: confirmed.id });
    expect(afterFail.preparation.status).toBe("pending");
    expect(afterFail.reservations).toEqual([]);
    expect(
      (await admin.inventory.detail({ id: flour.id })).reservedQuantity
    ).toBe("0.000000");
  } finally {
    await db.run(sql`DROP TRIGGER reject_encargo_reservation`);
  }
  const first = await cocina.encargos.schedule(input);
  const retry = await cocina.encargos.schedule(input);
  expect(retry).toEqual(first);
  expect(first.preparation.status).toBe("scheduled");
  await expect(
    cocina.encargos.schedule({
      ...input,
      plannedPreparationDate: "2026-10-15",
    })
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

test("revalidation reassigns lots that become ineligible before handover", async () => {
  const offering = await catalog("Revalidar");
  const flour = await item("Harina revalidar", {
    lotTracked: true,
    expiryTracked: true,
  });
  const output = await item("Salida revalidar");
  await receive(flour.id, "40", "80", [
    {
      label: "Corto",
      quantity: "20",
      receivedDate: "2026-09-01",
      expiryDate: "2026-10-20",
    },
    {
      label: "Largo",
      quantity: "20",
      receivedDate: "2026-09-01",
      expiryDate: "2026-12-01",
    },
  ]);
  await publish(offering.id, output.id, [{ itemId: flour.id, quantity: "20" }]);
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Revalidar",
    customerPhone: "3100000006",
    fulfillmentDate: "2026-10-18",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const scheduled = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  expect(scheduled.reservations[0]?.lotLabel).toBe("Corto");
  const stock = await admin.inventory.detail({ id: flour.id });
  await admin.inventory.correctStock({
    operationId: crypto.randomUUID(),
    kind: "lot_dates",
    itemId: flour.id,
    lotId: required(scheduled.reservations[0]?.lotId),
    receivedDate: "2026-09-01",
    expiryDate: "2026-10-01",
    version: required(stock.correctionVersion),
    source: "etiqueta",
    reason: "vence antes de la entrega",
  });
  const revalidated = await cocina.encargos.revalidate({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  const active = revalidated.reservations.find(
    (row) => row.status === "active"
  );
  expect(active?.lotLabel).toBe("Largo");
  expect(
    revalidated.reservations.some(
      (row) => row.lotLabel === "Corto" && row.status === "released"
    )
  ).toBe(true);
});
