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

const adminId = "17000000-0000-4000-8000-000000000017";
const cajaId = "17000000-0000-4000-8000-000000000018";
const meseraId = "17000000-0000-4000-8000-000000000019";
const cocinaId = "17000000-0000-4000-8000-000000000020";

function callerFor(
  role: "admin" | "mesera" | "cocina" | "caja",
  userId: string
) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Revisiones ${role}`,
        email: `${role}-revisiones@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `revisiones-${role}`,
        userId,
        token: `revisiones-${role}`,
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
      name: "Revisiones admin",
      email: "revisiones-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Revisiones caja",
      email: "revisiones-caja@example.test",
      role: "caja",
    },
    {
      id: meseraId,
      name: "Revisiones mesera",
      email: "revisiones-mesera@example.test",
      role: "mesera",
    },
    {
      id: cocinaId,
      name: "Revisiones cocina",
      email: "revisiones-cocina@example.test",
      role: "cocina",
    },
  ]);
});

async function catalog(name: string, price = 5000) {
  const category = required(
    await admin.categories.create({ name: `Revisiones ${name}` })
  );
  return required(
    await admin.products.create({
      name,
      price,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
      description: `${name} original`,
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
    source: "Revisiones fixture",
    lots: [],
  });
}

async function recipeOffering(name: string, price: number, flourQty = "20") {
  const offering = await catalog(name, price);
  const flour = await item(`${name} harina`);
  const output = await item(`${name} salida`);
  await receive(flour.id, "200", "400");
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: offering.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: flour.id, quantity: flourQty, role: "ingredient" }],
    optionEffects: [],
  });
  return { flour, offering };
}

async function confirmSimple(
  name: string,
  price: number,
  quantity: number,
  extras: Parameters<typeof mesera.encargos.confirm>[0]["items"][number][] = []
) {
  const offering = await catalog(name, price);
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: name,
    customerPhone: "3100000017",
    fulfillmentDate: "2026-12-01",
    fulfillmentChannel: "pickup",
    items: [{ productId: offering.id, quantity }, ...extras],
  });
  return { confirmed, offering };
}

async function openShift() {
  const current = await caja.cashShifts.getCurrent();
  if (current) {
    return current.shift;
  }
  return await caja.cashShifts.open({ openingCash: 0 });
}

async function collect(encargoId: string, amount: number) {
  const shift = await openShift();
  return await caja.encargos.recordPayment({
    operationId: crypto.randomUUID(),
    encargoId,
    amount,
    paymentMethod: "efectivo",
    collectionChannel: "pickup",
    cashShiftId: shift.id,
    occurredAt: "2026-09-18T15:00:00.000Z",
  });
}

describe.serial("quote revisions and unprepared partial cancellation", () => {
  test("new quantities use reviewable prices while unchanged lines keep the confirmed price", async () => {
    const { confirmed, offering } = await confirmSimple(
      "Precio congelado",
      1000,
      2,
      []
    );
    const first = required(confirmed.agreement.lines[0]);
    await admin.products.update({
      id: offering.id,
      name: offering.name,
      description: offering.description ?? offering.name,
      price: 2500,
      categoryId: offering.categoryId,
      reason: "Lista nueva",
    });
    const quoted = await caja.encargos.quoteRevision({
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: first.orderItemId,
          productId: offering.id,
          quantity: 3,
        },
      ],
    });
    expect(quoted.quote.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "unchanged",
          quantityAfter: 2,
          unitPriceAfter: 1000,
        }),
        expect.objectContaining({
          kind: "increased",
          quantityAfter: 1,
          unitPriceAfter: 2500,
        }),
      ])
    );
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: first.orderItemId,
          productId: offering.id,
          quantity: 3,
          agreedUnitPrice: 2400,
        },
      ],
    });
    expect(revised.agreement.revisionNumber).toBe(2);
    expect(revised.agreement.lines).toHaveLength(2);
    expect(
      revised.agreement.lines.find(
        (line) => line.orderItemId === first.orderItemId
      )
    ).toMatchObject({ quantity: 2, unitPrice: 1000 });
    expect(
      revised.agreement.lines.find(
        (line) => line.orderItemId !== first.orderItemId
      )
    ).toMatchObject({ quantity: 1, unitPrice: 2400 });
    expect(revised.payment.totalAmount).toBe(4400);
    expect(revised.agreement.summary?.payment.previousTotal).toBe(2000);
  });

  test("option and product changes quote the new quantities and keep other lines", async () => {
    const cake = await catalog("Torta opciones", 4000);
    const bun = await catalog("Pan intacto", 500);
    const group = required(
      await admin.products.createModifierGroup({
        productId: cake.id,
        name: "Cobertura",
      })
    );
    const chocolate = required(
      await admin.products.createModifier({
        groupId: required(group.id),
        name: "Chocolate",
        priceDelta: 300,
      })
    );
    const confirmed = await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Cambio de opciones",
      customerPhone: "3100000018",
      fulfillmentDate: "2026-12-02",
      fulfillmentChannel: "pickup",
      items: [
        { productId: cake.id, quantity: 1 },
        { productId: bun.id, quantity: 2 },
      ],
    });
    const cakeLine = required(
      confirmed.agreement.lines.find((line) => line.productId === cake.id)
    );
    const bunLine = required(
      confirmed.agreement.lines.find((line) => line.productId === bun.id)
    );
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: bunLine.orderItemId,
          productId: bun.id,
          quantity: 2,
        },
        {
          productId: cake.id,
          quantity: 1,
          modifiers: [{ modifierId: chocolate.id }],
        },
      ],
    });
    expect(
      revised.agreement.lines.find((line) => line.productId === bun.id)
    ).toMatchObject({ quantity: 2, unitPrice: 500 });
    const nextCake = required(
      revised.agreement.lines.find((line) => line.productId === cake.id)
    );
    expect(nextCake.orderItemId).not.toBe(cakeLine.orderItemId);
    expect(nextCake).toMatchObject({ quantity: 1, unitPrice: 4300 });
    expect(nextCake.options.map((option) => option.name)).toEqual([
      "Chocolate",
    ]);
    expect(revised.payment.totalAmount).toBe(5300);
  });

  test("price increases raise the remaining due without rewriting payments", async () => {
    const { confirmed, offering } = await confirmSimple("Alza", 2000, 1);
    await collect(confirmed.id, 1000);
    const first = required(confirmed.agreement.lines[0]);
    const extra = await catalog("Extra alza", 1500);
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: first.orderItemId,
          productId: offering.id,
          quantity: 1,
        },
        { productId: extra.id, quantity: 1 },
      ],
    });
    expect(revised.payment).toMatchObject({
      totalAmount: 3500,
      paidAmount: 1000,
      collectedAmount: 1000,
      refundedAmount: 0,
      excessAmount: 0,
      allocatedAmount: 1000,
      balance: 2500,
    });
    const payments = await db
      .select()
      .from(encargoPayment)
      .where(eq(encargoPayment.encargoId, confirmed.id));
    expect(payments).toHaveLength(1);
    expect(payments[0]?.amount).toBe(1000);
  });

  test("price reductions and partial cancellations expose excess for authorized refunds", async () => {
    const { confirmed, offering } = await confirmSimple("Excedente", 5000, 2);
    await collect(confirmed.id, 10_000);
    const first = required(confirmed.agreement.lines[0]);
    const reduced = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: first.orderItemId,
          productId: offering.id,
          quantity: 1,
        },
      ],
    });
    expect(reduced.agreement.lines).toHaveLength(1);
    expect(reduced.agreement.lines[0]).toMatchObject({
      quantity: 1,
      unitPrice: 5000,
    });
    expect(reduced.cancellation.status).toBe("active");
    expect(reduced.payment).toMatchObject({
      totalAmount: 5000,
      paidAmount: 10_000,
      collectedAmount: 10_000,
      refundedAmount: 0,
      retainedAmount: 0,
      allocatedAmount: 5000,
      excessAmount: 5000,
      balance: 0,
    });
    expect(reduced.refundAuthorization).toBeNull();
    await expect(
      mesera.encargos.authorizeRefund({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 2000,
        reason: "Mesera no autoriza",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const authorized = await admin.encargos.authorizeRefund({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 2000,
      reason: "Devolver el excedente parcial y retener el resto",
    });
    expect(authorized.refundAuthorization).toMatchObject({
      amount: 2000,
      retainedAmount: 3000,
      status: "pending",
    });
    expect(authorized.payment).toMatchObject({
      allocatedAmount: 5000,
      excessAmount: 0,
      retainedAmount: 3000,
      paidAmount: 10_000,
    });
    const shift = await openShift();
    const executed = await caja.encargos.executeRefund({
      operationId: crypto.randomUUID(),
      authorizationId: required(authorized.refundAuthorization).id,
      amount: 2000,
      paymentMethod: "efectivo",
      collectionChannel: "pickup",
      cashShiftId: shift.id,
    });
    expect(executed.payment).toMatchObject({
      collectedAmount: 10_000,
      refundedAmount: 2000,
      paidAmount: 8000,
      retainedAmount: 3000,
      allocatedAmount: 5000,
      excessAmount: 0,
      balance: 0,
    });
    const rows = await db
      .select()
      .from(encargoPayment)
      .where(eq(encargoPayment.encargoId, confirmed.id));
    expect(rows.filter((row) => row.kind === "payment")).toHaveLength(1);
    expect(rows.find((row) => row.kind === "payment")?.amount).toBe(10_000);
  });

  test("additional scheduled requirements acquire stock and a failed increase keeps the original", async () => {
    const { flour, offering } = await recipeOffering(
      "Reserva extra",
      3000,
      "20"
    );
    const confirmed = await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Más cantidad",
      customerPhone: "3100000019",
      fulfillmentDate: "2026-12-03",
      fulfillmentChannel: "pickup",
      items: [{ productId: offering.id, quantity: 1 }],
    });
    const scheduled = await cocina.encargos.schedule({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
    });
    const before = await admin.inventory.detail({ id: flour.id });
    expect(before.reservedQuantity).toBe("20.000000");
    const first = required(scheduled.agreement.lines[0]);
    const originalRevision = scheduled.agreement.revisionId;
    await expect(
      caja.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: originalRevision,
        lines: [
          {
            orderItemId: first.orderItemId,
            productId: offering.id,
            quantity: 20,
          },
        ],
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Stock elegible insuficiente para reservar la cantidad completa",
    });
    const intact = await caja.encargos.detail({ id: confirmed.id });
    expect(intact.agreement.revisionId).toBe(originalRevision);
    expect(intact.agreement.lines[0]?.quantity).toBe(1);
    const afterFail = await admin.inventory.detail({ id: flour.id });
    expect(afterFail.reservedQuantity).toBe("20.000000");
    const increased = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: originalRevision,
      lines: [
        {
          orderItemId: first.orderItemId,
          productId: offering.id,
          quantity: 2,
        },
      ],
    });
    expect(increased.agreement.lines.map((line) => line.quantity)).toEqual([
      1, 1,
    ]);
    const after = await admin.inventory.detail({ id: flour.id });
    expect(after.reservedQuantity).toBe("40.000000");
    expect(
      increased.reservations.filter((row) => row.status === "active")
    ).toHaveLength(2);
  });

  test("prepared output stays intact while unrelated unprepared quantities can change", async () => {
    const cake = await recipeOffering("Preparado intacto", 4000, "10");
    const bun = await catalog("Pan sin preparar", 800);
    const confirmed = await mesera.encargos.confirm({
      operationId: crypto.randomUUID(),
      customerName: "Mixto",
      customerPhone: "3100000020",
      fulfillmentDate: "2026-12-04",
      fulfillmentChannel: "pickup",
      items: [
        { productId: cake.offering.id, quantity: 1 },
        { productId: bun.id, quantity: 2 },
      ],
    });
    await cocina.encargos.schedule({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
    });
    const cakeLine = required(
      confirmed.agreement.lines.find(
        (line) => line.productId === cake.offering.id
      )
    );
    const bunLine = required(
      confirmed.agreement.lines.find((line) => line.productId === bun.id)
    );
    await cocina.encargos.startPreparation({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      orderItemId: cakeLine.orderItemId,
    });
    await expect(
      caja.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
        lines: [
          {
            orderItemId: bunLine.orderItemId,
            productId: bun.id,
            quantity: 1,
          },
        ],
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Este ítem ya tiene preparación; use el flujo de disposición",
    });
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: cakeLine.orderItemId,
          productId: cake.offering.id,
          quantity: 1,
        },
        {
          orderItemId: bunLine.orderItemId,
          productId: bun.id,
          quantity: 1,
        },
      ],
    });
    expect(
      revised.agreement.lines.find(
        (line) => line.productId === cake.offering.id
      )
    ).toMatchObject({ quantity: 1, unitPrice: 4000 });
    expect(
      revised.agreement.lines.find((line) => line.productId === bun.id)
    ).toMatchObject({ quantity: 1, unitPrice: 800 });
    expect(
      revised.productions.some((row) => row.status === "in_progress")
    ).toBe(true);
  });

  test("stale concurrent revisions, retries and whole-encargo cancellation are rejected", async () => {
    const { confirmed, offering } = await confirmSimple(
      "Concurrencia",
      1200,
      2
    );
    const first = required(confirmed.agreement.lines[0]);
    const payload = {
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: first.orderItemId,
          productId: offering.id,
          quantity: 1,
        },
      ],
    };
    const firstRevision = await caja.encargos.revise(payload);
    expect(await caja.encargos.revise(payload)).toEqual(firstRevision);
    await expect(
      caja.encargos.revise({
        ...payload,
        lines: [
          {
            orderItemId: first.orderItemId,
            productId: offering.id,
            quantity: 2,
          },
        ],
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      caja.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
        lines: payload.lines,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "La cotización ya no está vigente",
    });
    await expect(
      mesera.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: firstRevision.agreement.revisionId,
        lines: payload.lines,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const other = await confirmSimple("Cancelado total", 900, 1);
    await admin.encargos.cancelUnprepared({
      operationId: crypto.randomUUID(),
      encargoId: other.confirmed.id,
      refundAmount: 0,
      reason: "Cancelación completa",
    });
    const otherLine = required(other.confirmed.agreement.lines[0]);
    await expect(
      caja.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: other.confirmed.id,
        expectedRevisionId: other.confirmed.agreement.revisionId,
        lines: [
          {
            orderItemId: otherLine.orderItemId,
            productId: other.offering.id,
            quantity: 1,
          },
        ],
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "El encargo está cancelado",
    });
  });

  test("a later revision supersedes a pending refund instead of inserting a second pending row", async () => {
    const { confirmed, offering } = await confirmSimple(
      "Pendiente único",
      4000,
      2
    );
    await collect(confirmed.id, 8000);
    const first = required(confirmed.agreement.lines[0]);
    const cut = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: first.orderItemId,
          productId: offering.id,
          quantity: 1,
        },
      ],
    });
    const pending = await admin.encargos.authorizeRefund({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      amount: 4000,
      reason: "Devolver el primer excedente",
    });
    expect(pending.refundAuthorization?.status).toBe("pending");
    const again = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: cut.agreement.revisionId,
      lines: [
        {
          productId: offering.id,
          quantity: 1,
          agreedUnitPrice: 1000,
        },
      ],
    });
    expect(
      again.refundAuthorizations.filter((row) => row.status === "pending")
    ).toHaveLength(0);
    expect(
      again.refundAuthorizations.some((row) => row.status === "superseded")
    ).toBe(true);
    expect(again.payment.excessAmount).toBeGreaterThan(0);
    expect(again.refundAuthorization).toBeNull();
  });
});
