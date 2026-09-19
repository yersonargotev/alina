import { beforeAll, describe, expect, test } from "bun:test";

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

const adminId = "14000000-0000-4000-8000-000000000014";
const cajaId = "14000000-0000-4000-8000-000000000015";
const meseraId = "14000000-0000-4000-8000-000000000016";
const collectorId = "14000000-0000-4000-8000-000000000017";

function callerFor(
  role: "admin" | "mesera" | "cocina" | "caja",
  userId: string
) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Pagos ${role}`,
        email: `${role}-pagos@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `pagos-${role}`,
        userId,
        token: `pagos-${role}`,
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
const cocina = callerFor("cocina", adminId);

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: adminId,
      name: "Pagos admin",
      email: "pagos-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Pagos caja",
      email: "pagos-caja@example.test",
      role: "caja",
    },
    {
      id: meseraId,
      name: "Pagos mesera",
      email: "pagos-mesera@example.test",
      role: "mesera",
    },
    {
      id: collectorId,
      name: "Recaudador domicilio",
      email: "pagos-recaudador@example.test",
      role: "mesera",
    },
  ]);
});

async function catalog(name: string, price = 10_000) {
  const category = required(
    await admin.categories.create({ name: `Pagos ${name}` })
  );
  const created = required(
    await admin.products.create({
      name,
      price,
      categoryId: category.id,
      fulfillmentMode: "ready_to_serve",
    })
  );
  return created;
}

async function confirmEncargo(name: string, price = 10_000) {
  const offering = await catalog(name, price);
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: "Cliente adelanto",
    customerPhone: "3100000014",
    fulfillmentDate: "2026-10-20",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  return { confirmed, offering };
}

async function openShift(openingCash = 0) {
  const current = await caja.cashShifts.getCurrent();
  if (current) {
    return current.shift;
  }
  return await caja.cashShifts.open({ openingCash });
}

async function closeShift(closingCash: number) {
  return await caja.cashShifts.close({ closingCash });
}

describe.serial("encargo payments", () => {
  test("multiple advances count once and leave the remaining due", async () => {
    const { confirmed } = await confirmEncargo("Adelantos varios");
    const shift = await openShift(1000);
    const first = await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 3000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
      occurredAt: "2026-09-01T15:00:00.000Z",
      reference: "Adelanto 1",
    });
    expect(first.payment).toMatchObject({
      status: "partial",
      paidAmount: 3000,
      balance: 7000,
      totalAmount: 10_000,
    });
    expect(first.payment.events).toHaveLength(1);
    expect(first.payment.events[0]).toMatchObject({
      kind: "payment",
      amount: 3000,
      paymentMethod: "efectivo",
      source: "caja",
      cashShiftId: shift.id,
      collectionChannel: "pickup",
      reference: "Adelanto 1",
    });
    const second = await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 2000,
      paymentMethod: "tarjeta",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
      occurredAt: "2026-09-01T16:00:00.000Z",
    });
    expect(second.payment).toMatchObject({
      status: "partial",
      paidAmount: 5000,
      balance: 5000,
    });
    expect(second.payment.events).toHaveLength(2);
    const listed = await caja.encargos.list();
    const row = listed.find((entry) => entry.id === confirmed.id);
    expect(row?.payment).toMatchObject({
      paidAmount: 5000,
      balance: 5000,
      status: "partial",
    });
    const live = await caja.cashShifts.getCurrent();
    expect(live?.summary.cashSales).toBe(3000);
    expect(live?.summary.cardSales).toBe(2000);
    expect(live?.summary.expectedCash).toBe(4000);
    await closeShift(4000);
  });

  test("final collection settles the balance without recounting advances", async () => {
    const { confirmed } = await confirmEncargo("Saldo final");
    const firstShift = await openShift(0);
    const advanceOp = crypto.randomUUID();
    const advanceInput = {
      operationId: advanceOp,
      encargoId: confirmed.id,
      amount: 4000,
      paymentMethod: "efectivo" as const,
      collectionChannel: "pickup" as const,
      cashShiftId: firstShift.id,
      occurredAt: "2026-09-02T10:00:00.000Z",
    };
    await caja.encargos.recordPayment(advanceInput);
    expect(await caja.encargos.recordPayment(advanceInput)).toMatchObject({
      payment: { paidAmount: 4000, balance: 6000 },
    });
    await expect(
      caja.encargos.recordPayment({
        ...advanceInput,
        amount: 1000,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const closed = await closeShift(4000);
    expect(closed.summary.cashSales).toBe(4000);
    expect(closed.summary.orderCount).toBe(0);
    await expect(
      caja.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 6000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: firstShift.id,
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "El turno de caja no está abierto",
    });
    const secondShift = await openShift(0);
    const settled = await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 6000,
      paymentMethod: "transferencia",
      collectionChannel: "pickup",
      cashShiftId: secondShift.id,
      occurredAt: "2026-09-03T11:00:00.000Z",
    });
    expect(settled.payment).toMatchObject({
      status: "paid",
      paidAmount: 10_000,
      balance: 0,
    });
    await expect(
      caja.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 1,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: secondShift.id,
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "El encargo ya está pagado",
    });
    const current = await caja.cashShifts.getCurrent();
    expect(current?.summary.cashSales).toBe(0);
    expect(current?.summary.transferSales).toBe(6000);
    expect(current?.summary.expectedCash).toBe(0);
    const history = await caja.cashShifts.getHistory({ limit: 20 });
    const firstClosed = history.find(
      (entry) => entry.shift.id === firstShift.id
    );
    expect(firstClosed?.shift.cashSales).toBe(4000);
    expect(firstClosed?.shift.transferSales).toBe(0);
    await closeShift(0);
  });

  test("invalid amounts, missing shift and unauthorized roles are rejected", async () => {
    const { confirmed } = await confirmEncargo("Restricciones");
    await expect(
      caja.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 0,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const current = await caja.cashShifts.getCurrent();
    if (current) {
      await closeShift(current.summary.expectedCash);
    }
    await expect(
      caja.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 1000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "No hay un turno de caja abierto",
    });
    const shift = await openShift(0);
    await expect(
      caja.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 10_001,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: shift.id,
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "El monto supera el saldo pendiente",
    });
    await expect(
      caja.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 1000,
        paymentMethod: "efectivo",
        collectionChannel: "delivery",
        cashShiftId: shift.id,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      mesera.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 1000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: shift.id,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      cocina.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 1000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: shift.id,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caja.orders.processPayment({
        orderId: confirmed.orderId,
        paymentMethod: "efectivo",
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Registre el cobro del encargo en el flujo de encargos",
    });
    const detail = await mesera.encargos.detail({ id: confirmed.id });
    expect(detail.payment.paidAmount).toBe(0);
    expect(detail.payment.events).toEqual([]);
    await closeShift(0);
  });

  test("home delivery collection records the identified collector", async () => {
    const offering = await catalog("Domicilio cobro", 8000);
    const confirmed = await caja.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Domicilio",
      customerPhone: "3100000015",
      fulfillmentDate: "2026-10-21",
      fulfillmentChannel: "delivery",
      deliveryAddress: "Calle 8 #1-20",
      items: [{ productId: offering.id, quantity: 1 }],
    });
    const shift = await openShift(0);
    const collected = await admin.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 8000,
      paymentMethod: "efectivo",
      collectionChannel: "delivery",
      collectorName: "Recaudador domicilio",
      collectorUserId: collectorId,
      reference: "Guía 55",
      cashShiftId: shift.id,
      occurredAt: "2026-09-04T18:00:00.000Z",
    });
    expect(collected.payment.events[0]).toMatchObject({
      collectionChannel: "delivery",
      collectorName: "Recaudador domicilio",
      collectorUserId: collectorId,
      reference: "Guía 55",
      source: "admin",
      amount: 8000,
    });
    expect(collected.payment.status).toBe("paid");
    await closeShift(8000);
  });

  test("later collections stay in their own cash period and do not mix table orders", async () => {
    const { confirmed } = await confirmEncargo("Periodos", 12_000);
    const tableProduct = await catalog("Mesa periodo", 2500);
    const table = required(await admin.tables.create({ number: 1814 }));
    const firstShift = await openShift(500);
    const advance = await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 4000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: firstShift.id,
      occurredAt: "2026-09-10T12:00:00.000Z",
    });
    expect(advance.confirmation.at).toBeInstanceOf(Date);
    const tableOrder = required(
      await mesera.orders.create({
        tableId: table.id,
        items: [{ productId: tableProduct.id, quantity: 1 }],
      })
    );
    const items = await mesera.orders.getById({ id: tableOrder.id });
    await mesera.orders.markItemsDelivered({
      orderId: tableOrder.id,
      itemIds: items.items.map((item) => item.id),
    });
    await caja.orders.processPayment({
      orderId: tableOrder.id,
      paymentMethod: "efectivo",
    });
    const firstLive = await caja.cashShifts.getCurrent();
    expect(firstLive?.summary.cashSales).toBe(6500);
    expect(firstLive?.summary.orderCount).toBe(1);
    expect(firstLive?.summary.expectedCash).toBe(7000);
    const closedFirst = await closeShift(7000);
    expect(closedFirst.summary.cashSales).toBe(6500);
    expect(closedFirst.summary.orderCount).toBe(1);
    const secondShift = await openShift(0);
    await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 8000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: secondShift.id,
      occurredAt: "2026-09-11T12:00:00.000Z",
    });
    const secondLive = await caja.cashShifts.getCurrent();
    expect(secondLive?.summary.cashSales).toBe(8000);
    expect(secondLive?.summary.orderCount).toBe(0);
    const dayOne = await caja.orders.getDailySummary({ date: "2026-09-10" });
    const dayTwo = await caja.orders.getDailySummary({ date: "2026-09-11" });
    expect(dayOne.totalSales).toBe(4000);
    expect(dayTwo.totalSales).toBe(8000);
    const history = await caja.cashShifts.getHistory({ limit: 20 });
    const archived = history.find((entry) => entry.shift.id === firstShift.id);
    expect(archived?.shift.cashSales).toBe(6500);
    expect(archived?.shift.orderCount).toBe(1);
    const detail = await mesera.encargos.detail({ id: confirmed.id });
    expect(detail.payment.events.map((event) => event.amount)).toEqual([
      4000, 8000,
    ]);
    expect(detail.payment.paidAmount).toBe(12_000);
    await closeShift(8000);
  });
});
