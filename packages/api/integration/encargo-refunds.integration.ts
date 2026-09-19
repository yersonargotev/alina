import { beforeAll, describe, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { encargoPayment, user } = await import("@alina/db/schema");
const { eq } = await import("drizzle-orm");
const { appRouter } = await import("../src/routers");

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("Fixture operation returned no result");
  }
  return value;
}

const adminId = "16000000-0000-4000-8000-000000000016";
const cajaId = "16000000-0000-4000-8000-000000000017";
const meseraId = "16000000-0000-4000-8000-000000000018";
const cocinaId = "16000000-0000-4000-8000-000000000019";

function callerFor(
  role: "admin" | "mesera" | "cocina" | "caja",
  userId: string
) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Devoluciones ${role}`,
        email: `${role}-devoluciones@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `devoluciones-${role}`,
        userId,
        token: `devoluciones-${role}`,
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

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: adminId,
      name: "Devoluciones admin",
      email: "devoluciones-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Devoluciones caja",
      email: "devoluciones-caja@example.test",
      role: "caja",
    },
    {
      id: meseraId,
      name: "Devoluciones mesera",
      email: "devoluciones-mesera@example.test",
      role: "mesera",
    },
    {
      id: cocinaId,
      name: "Devoluciones cocina",
      email: "devoluciones-cocina@example.test",
      role: "cocina",
    },
  ]);
});

async function catalog(name: string, price = 10_000) {
  const category = required(
    await admin.categories.create({ name: `Devoluciones ${name}` })
  );
  return required(
    await admin.products.create({
      name,
      price,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
      description: name,
    })
  );
}

async function item(name: string) {
  return await admin.inventory.create({
    name,
    canonicalUnit: "unit",
    increment: "1",
    lowStockThreshold: "0",
    lotTracked: false,
    expiryTracked: false,
    expiryAlertDays: 7,
    purchaseUnits: [{ name: "unit", factor: "1" }],
  });
}

async function receive(itemId: string, quantity: string, totalCost: string) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId,
    purchaseUnit: "unit",
    quantity,
    totalCost,
    source: "Devoluciones fixture",
    lots: [],
  });
}

async function confirmScheduled(name: string, price = 10_000) {
  const offering = await catalog(name, price);
  const flour = await item(`${name} harina`);
  const output = await item(`${name} salida`);
  await receive(flour.id, "40", "80");
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: offering.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: flour.id, quantity: "20", role: "ingredient" }],
    optionEffects: [],
  });
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: name,
    customerPhone: "3100000016",
    fulfillmentDate: "2026-11-20",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity: 1 }],
  });
  const scheduled = await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  return { confirmed: scheduled, flour, offering };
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

async function collect(
  encargoId: string,
  amount: number,
  occurredAt = "2026-09-18T15:00:00.000Z"
) {
  const shift = await openShift(0);
  return await caja.encargos.recordPayment({
    operationId: crypto.randomUUID(),
    encargoId,
    amount,
    paymentMethod: "efectivo",
    collectionChannel: "pickup",
    cashShiftId: shift.id,
    occurredAt,
  });
}

describe.serial("unprepared encargo cancellation and refunds", () => {
  test("cancels the whole unprepared encargo and releases unused reservations", async () => {
    const { confirmed, flour } = await confirmScheduled("Cancelación total");
    const before = await admin.inventory.detail({ id: flour.id });
    expect(before.reservedQuantity).toBe("20.000000");
    await collect(confirmed.id, 4000, "2026-09-12T15:00:00.000Z");
    const cancelled = await admin.encargos.cancelUnprepared({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      refundAmount: 4000,
      reason: "El cliente no podrá recoger",
    });
    expect(cancelled.cancellation.status).toBe("cancelled");
    expect(cancelled.agreement.lines).toHaveLength(1);
    expect(
      cancelled.reservations.every((row) => row.status === "released")
    ).toBe(true);
    expect(cancelled.refundAuthorization).toMatchObject({
      amount: 4000,
      retainedAmount: 0,
      status: "pending",
      reason: "El cliente no podrá recoger",
    });
    const after = await admin.inventory.detail({ id: flour.id });
    expect(after.physicalQuantity).toBe(before.physicalQuantity);
    expect(after.reservedQuantity).toBe("0.000000");
    const listed = await caja.encargos.list();
    const row = listed.find((entry) => entry.id === confirmed.id);
    expect(row?.cancellation.status).toBe("cancelled");
    expect(row?.refundAuthorization?.status).toBe("pending");
    expect(row?.payment.balance).toBe(0);
    await closeShift(4000);
  });

  test("zero, partial and full refunds keep original payments and retention", async () => {
    const retained = await confirmScheduled("Retención total", 8000);
    const shift = await openShift(0);
    await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: retained.confirmed.id,
      amount: 8000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
      occurredAt: "2026-09-13T16:00:00.000Z",
    });
    const keep = await admin.encargos.cancelUnprepared({
      operationId: crypto.randomUUID(),
      encargoId: retained.confirmed.id,
      refundAmount: 0,
      reason: "Se retiene el adelanto",
    });
    expect(keep.refundAuthorization).toMatchObject({
      amount: 0,
      retainedAmount: 8000,
      status: "executed",
    });
    expect(keep.payment.events.map((event) => event.kind)).toEqual(["payment"]);
    expect(keep.payment).toMatchObject({
      collectedAmount: 8000,
      refundedAmount: 0,
      retainedAmount: 8000,
      paidAmount: 8000,
    });
    const liveRetention = await caja.cashShifts.getCurrent();
    expect(liveRetention?.summary.cashSales).toBe(8000);
    const day = await caja.orders.getDailySummary({ date: "2026-09-13" });
    expect(day.totalSales).toBe(8000);

    const partial = await confirmScheduled("Devolución parcial", 10_000);
    await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: partial.confirmed.id,
      amount: 6000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
      occurredAt: "2026-09-14T17:00:00.000Z",
    });
    const authorized = await admin.encargos.cancelUnprepared({
      operationId: crypto.randomUUID(),
      encargoId: partial.confirmed.id,
      refundAmount: 2000,
      reason: "Devolver solo parte del adelanto",
    });
    expect(authorized.cancellation.status).toBe("cancelled");
    expect(authorized.refundAuthorization?.status).toBe("pending");
    expect(authorized.payment).toMatchObject({
      collectedAmount: 6000,
      refundedAmount: 0,
      retainedAmount: 4000,
    });
    expect(
      authorized.reservations.every((row) => row.status === "released")
    ).toBe(true);
    const executeOp = crypto.randomUUID();
    const executeInput = {
      operationId: executeOp,
      authorizationId: required(authorized.refundAuthorization).id,
      amount: 2000,
      paymentMethod: "efectivo" as const,
      collectionChannel: "pickup" as const,
      cashShiftId: shift.id,
      occurredAt: "2026-09-21T10:00:00.000Z",
    };
    const executed = await caja.encargos.executeRefund(executeInput);
    expect(await caja.encargos.executeRefund(executeInput)).toEqual(executed);
    expect(executed.refundAuthorization?.status).toBe("executed");
    expect(executed.payment.events.map((event) => event.kind)).toEqual([
      "payment",
      "refund",
    ]);
    expect(executed.payment).toMatchObject({
      collectedAmount: 6000,
      refundedAmount: 2000,
      retainedAmount: 4000,
      paidAmount: 4000,
    });
    const original = await db
      .select()
      .from(encargoPayment)
      .where(eq(encargoPayment.encargoId, partial.confirmed.id));
    expect(original.filter((row) => row.kind === "payment")).toHaveLength(1);
    expect(original.find((row) => row.kind === "payment")?.amount).toBe(6000);

    const full = await confirmScheduled("Devolución completa", 5000);
    await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: full.confirmed.id,
      amount: 5000,
      paymentMethod: "tarjeta",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
      occurredAt: "2026-09-15T18:00:00.000Z",
    });
    const fullAuth = await admin.encargos.cancelUnprepared({
      operationId: crypto.randomUUID(),
      encargoId: full.confirmed.id,
      refundAmount: 5000,
      reason: "Devolver todo",
    });
    const fullyPaid = await caja.encargos.executeRefund({
      operationId: crypto.randomUUID(),
      authorizationId: required(fullAuth.refundAuthorization).id,
      amount: 5000,
      paymentMethod: "tarjeta",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
      occurredAt: "2026-09-22T11:00:00.000Z",
    });
    expect(fullyPaid.payment).toMatchObject({
      collectedAmount: 5000,
      refundedAmount: 5000,
      retainedAmount: 0,
      paidAmount: 0,
    });
    const current = await caja.cashShifts.getCurrent();
    expect(current?.summary.cashSales).toBe(12_000);
    expect(current?.summary.cardSales).toBe(0);
    const refundDay = await caja.orders.getDailySummary({ date: "2026-09-21" });
    expect(refundDay.totalSales).toBe(-2000);
    const fullRefundDay = await caja.orders.getDailySummary({
      date: "2026-09-22",
    });
    expect(fullRefundDay.totalSales).toBe(-5000);
    await closeShift(12_000);
  });

  test("pending execution stays distinct and a refund decision does not move stock", async () => {
    const { confirmed, flour } = await confirmScheduled("Pendiente de caja");
    const before = await admin.inventory.detail({ id: flour.id });
    await collect(confirmed.id, 3000, "2026-09-20T12:00:00.000Z");
    const cancelled = await admin.encargos.cancelUnprepared({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      refundAmount: 3000,
      reason: "Pendiente de devolver en caja",
    });
    expect(cancelled.cancellation.status).toBe("cancelled");
    expect(cancelled.refundAuthorization?.status).toBe("pending");
    const afterCancel = await admin.inventory.detail({ id: flour.id });
    expect(afterCancel.reservedQuantity).toBe("0.000000");
    expect(afterCancel.physicalQuantity).toBe(before.physicalQuantity);
    const replaced = await admin.encargos.authorizeRefund({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 1000,
      reason: "Retener más dinero",
    });
    expect(replaced.refundAuthorization).toMatchObject({
      amount: 1000,
      retainedAmount: 2000,
      status: "pending",
    });
    expect(
      replaced.refundAuthorizations.some((row) => row.status === "superseded")
    ).toBe(true);
    const afterDecision = await admin.inventory.detail({ id: flour.id });
    expect(afterDecision.physicalQuantity).toBe(before.physicalQuantity);
    expect(afterDecision.reservedQuantity).toBe("0.000000");
    await expect(
      caja.encargos.executeRefund({
        operationId: crypto.randomUUID(),
        authorizationId: required(cancelled.refundAuthorization).id,
        amount: 3000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "La autorización ya no está vigente",
    });
    const shift = await openShift(0);
    await caja.encargos.executeRefund({
      operationId: crypto.randomUUID(),
      authorizationId: required(replaced.refundAuthorization).id,
      amount: 1000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
    });
    await closeShift(2000);
  });

  test("unauthorized roles, changed amounts and concurrent over-refunds are rejected", async () => {
    const { confirmed } = await confirmScheduled("Restricciones devolución");
    const shift = await openShift(0);
    await caja.encargos.recordPayment({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 4000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
    });
    await expect(
      caja.encargos.cancelUnprepared({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        refundAmount: 4000,
        reason: "Caja no autoriza",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      mesera.encargos.authorizeRefund({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 4000,
        reason: "Mesera no autoriza",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const authorized = await admin.encargos.cancelUnprepared({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      refundAmount: 4000,
      reason: "Devolver el adelanto",
    });
    const authorizationId = required(authorized.refundAuthorization).id;
    await expect(
      mesera.encargos.executeRefund({
        operationId: crypto.randomUUID(),
        authorizationId,
        amount: 4000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: shift.id,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      cocina.encargos.executeRefund({
        operationId: crypto.randomUUID(),
        authorizationId,
        amount: 4000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: shift.id,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caja.encargos.executeRefund({
        operationId: crypto.randomUUID(),
        authorizationId,
        amount: 1000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: shift.id,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "La autorización no coincide con el monto",
    });
    const firstOp = crypto.randomUUID();
    const secondOp = crypto.randomUUID();
    const payload = {
      authorizationId,
      amount: 4000,
      paymentMethod: "efectivo" as const,
      collectionChannel: "pickup" as const,
      cashShiftId: shift.id,
    };
    const outcomes = await Promise.allSettled([
      caja.encargos.executeRefund({ ...payload, operationId: firstOp }),
      caja.encargos.executeRefund({ ...payload, operationId: secondOp }),
    ]);
    const accepted = outcomes.filter((row) => row.status === "fulfilled");
    const rejected = outcomes.filter((row) => row.status === "rejected");
    expect(accepted).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    await expect(
      caja.encargos.executeRefund({
        operationId: crypto.randomUUID(),
        ...payload,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "La autorización ya fue ejecutada",
    });
    await expect(
      admin.encargos.cancelUnprepared({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        refundAmount: 1,
        reason: "Ya cancelado",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await closeShift(0);
  });

  test("started preparation is rejected and retries stay atomic", async () => {
    const { confirmed } = await confirmScheduled("Ya iniciado");
    const line = required(confirmed.agreement.lines[0]);
    await cocina.encargos.startPreparation({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      orderItemId: line.orderItemId,
    });
    await expect(
      admin.encargos.cancelUnprepared({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        refundAmount: 0,
        reason: "Ya hay consumo",
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message:
        "El encargo ya tiene preparación o producción; use el flujo de disposición",
    });
    const ready = await confirmScheduled("Reintento cancelación");
    const operationId = crypto.randomUUID();
    const input = {
      operationId,
      encargoId: ready.confirmed.id,
      refundAmount: 0,
      reason: "Cancelar y reintentar",
    };
    const first = await admin.encargos.cancelUnprepared(input);
    expect(await admin.encargos.cancelUnprepared(input)).toEqual(first);
    await expect(
      admin.encargos.cancelUnprepared({
        ...input,
        refundAmount: 1,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const over = await confirmScheduled("Sobre devolución");
    await collect(over.confirmed.id, 2000, "2026-09-23T12:00:00.000Z");
    await expect(
      admin.encargos.cancelUnprepared({
        operationId: crypto.randomUUID(),
        encargoId: over.confirmed.id,
        refundAmount: 10_000,
        reason: "Más de lo cobrado",
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "El monto de devolución supera lo cobrado",
    });
    const current = await caja.cashShifts.getCurrent();
    if (current) {
      await closeShift(current.summary.expectedCash);
    }
  });
});
