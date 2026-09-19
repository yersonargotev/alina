import { beforeAll, describe, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { encargoPayment, stockMovement, user } = await import(
  "@alina/db/schema"
);
const { eq } = await import("drizzle-orm");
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

const adminId = "18000000-0000-4000-8000-000000000018";
const cajaId = "18000000-0000-4000-8000-000000000019";
const meseraId = "18000000-0000-4000-8000-00000000001a";
const cocinaId = "18000000-0000-4000-8000-00000000001b";

function callerFor(
  role: "admin" | "mesera" | "cocina" | "caja",
  userId: string
) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Preparados ${role}`,
        email: `${role}-preparados@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `preparados-${role}`,
        userId,
        token: `preparados-${role}`,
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
      name: "Preparados admin",
      email: "preparados-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Preparados caja",
      email: "preparados-caja@example.test",
      role: "caja",
    },
    {
      id: meseraId,
      name: "Preparados mesera",
      email: "preparados-mesera@example.test",
      role: "mesera",
    },
    {
      id: cocinaId,
      name: "Preparados cocina",
      email: "preparados-cocina@example.test",
      role: "cocina",
    },
  ]);
});

async function catalog(name: string, price = 4000) {
  const category = required(
    await admin.categories.create({ name: `Preparados ${name}` })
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
  totalCost: string,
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
    source: "Preparados fixture",
    lots,
  });
}

async function recipeOffering(
  name: string,
  price: number,
  options: { expiryTracked?: boolean; lotTracked?: boolean } = {}
) {
  const offering = await catalog(name, price);
  const flour = await item(`${name} harina`);
  const output = await item(`${name} salida`, options);
  await receive(flour.id, "500", "1000");
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: offering.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: flour.id, quantity: "10", role: "ingredient" }],
    optionEffects: [],
  });
  return { flour, offering, output };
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
  });
}

async function confirmPrepared(
  name: string,
  quantity: number,
  price = 4000,
  outputOptions: { expiryTracked?: boolean; lotTracked?: boolean } = {}
) {
  const recipe = await recipeOffering(name, price, outputOptions);
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: name,
    customerPhone: "3100000018",
    fulfillmentDate: daysFromToday(30),
    fulfillmentChannel: "pickup",
    items: [{ productId: recipe.offering.id, quantity }],
  });
  await cocina.encargos.schedule({
    operationId: crypto.randomUUID(),
    encargoId: confirmed.id,
  });
  const line = required(confirmed.agreement.lines[0]);
  return { ...recipe, confirmed, line };
}

async function finishLine(
  encargoId: string,
  orderItemId: string,
  outputQuantity: string,
  lots: Array<{
    expiryDate: string | null;
    label: string;
    quantity: string;
    receivedDate: string;
  }> = []
) {
  await cocina.encargos.startPreparation({
    operationId: crypto.randomUUID(),
    encargoId,
    orderItemId,
  });
  return await cocina.encargos.completePreparation({
    operationId: crypto.randomUUID(),
    encargoId,
    orderItemId,
    outputQuantity,
    lots,
  });
}

describe.serial("prepared revisions and mixed disposition", () => {
  test("mixed destinations reconcile to affected output and keep the rest", async () => {
    const { confirmed, flour, line, offering, output } = await confirmPrepared(
      "Destinos mixtos",
      3
    );
    await finishLine(confirmed.id, line.orderItemId, "3");
    const flourAfterPrep = await admin.inventory.detail({ id: flour.id });
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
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
          allocations: [
            { destination: "another_sale" as const, quantity: "1" },
            { destination: "waste" as const, quantity: "1" },
          ],
        },
      ],
    });
    expect(revised.agreement.lines).toHaveLength(1);
    expect(revised.agreement.lines[0]).toMatchObject({
      quantity: 1,
      unitPrice: 4000,
    });
    expect(
      revised.reservations.filter(
        (row) => row.itemId === output.id && row.status === "active"
      )
    ).toMatchObject([{ quantity: "1.000000" }]);
    expect(
      revised.dispositions.map((row) => row.destination).toSorted()
    ).toEqual(["another_sale", "waste"]);
    const leftover = await admin.inventory.detail({ id: output.id });
    expect(leftover.physicalQuantity).toBe("2.000000");
    expect(
      leftover.movements.filter((row) => row.reason === "waste")
    ).toHaveLength(1);
    expect(
      leftover.movements.filter((row) => row.reason === "production_output")
    ).toHaveLength(1);
    expect(
      leftover.movements.filter((row) => row.reason === "receipt")
    ).toHaveLength(0);
    expect(
      (await admin.inventory.detail({ id: flour.id })).physicalQuantity
    ).toBe(flourAfterPrep.physicalQuantity);
    expect(
      leftover.movements.filter((row) => row.reason === "production_input")
    ).toHaveLength(0);
  });

  test("in-progress cancellation records consumed loss without fictional output", async () => {
    const { confirmed, flour, line, output } = await confirmPrepared(
      "En curso",
      2
    );
    await cocina.encargos.startPreparation({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      orderItemId: line.orderItemId,
    });
    const flourBefore = await admin.inventory.detail({ id: flour.id });
    const cancelled = await admin.encargos.cancelPrepared({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      refundAmount: 0,
      reason: "Cliente desistió durante la preparación",
      dispositions: [],
    });
    expect(cancelled.cancellation.status).toBe("cancelled");
    expect(
      cancelled.dispositions.some((row) => row.destination === "consumed_loss")
    ).toBe(true);
    expect(
      cancelled.productions.some(
        (row) => row.status === "completed" && row.outputQuantity === "0.000000"
      )
    ).toBe(true);
    expect(
      (await admin.inventory.detail({ id: output.id })).physicalQuantity
    ).toBe("0.000000");
    expect(
      (await admin.inventory.detail({ id: flour.id })).physicalQuantity
    ).toBe(flourBefore.physicalQuantity);
    const movements = await db
      .select()
      .from(stockMovement)
      .where(eq(stockMovement.itemId, flour.id));
    expect(movements.filter((row) => row.reason === "waste")).toHaveLength(0);
  });

  test("partial output cannot invent recoverable products", async () => {
    const { confirmed, line, offering, output } = await confirmPrepared(
      "Salida parcial",
      3
    );
    await finishLine(confirmed.id, line.orderItemId, "1");
    await expect(
      caja.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
        lines: [
          {
            productId: offering.id,
            quantity: 1,
            agreedUnitPrice: 4000,
          },
        ],
        dispositions: [
          {
            orderItemId: line.orderItemId,
            allocations: [{ destination: "waste" as const, quantity: "3" }],
          },
        ],
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Los destinos no coinciden con la cantidad preparada afectada",
    });
    const cancelled = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          productId: offering.id,
          quantity: 1,
          agreedUnitPrice: 4000,
        },
      ],
      dispositions: [
        {
          orderItemId: line.orderItemId,
          allocations: [{ destination: "waste" as const, quantity: "1" }],
        },
      ],
    });
    expect(
      (await admin.inventory.detail({ id: output.id })).physicalQuantity
    ).toBe("0.000000");
    expect(cancelled.agreement.lines).toHaveLength(1);
    expect(cancelled.agreement.lines[0]?.quantity).toBe(1);
  });

  test("amount reduction credits remaining quantities and retains cancellation money separately", async () => {
    const { confirmed, line, offering } = await confirmPrepared(
      "Retención revisada",
      2,
      5000
    );
    await collect(confirmed.id, 10_000);
    await finishLine(confirmed.id, line.orderItemId, "2");
    const reduced = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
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
          allocations: [
            { destination: "own_consumption" as const, quantity: "1" },
          ],
        },
      ],
      retainedAmount: 3000,
      reason: "Retener parte de la cancelación y acreditar el resto",
    });
    expect(reduced.payment).toMatchObject({
      totalAmount: 5000,
      paidAmount: 10_000,
      allocatedAmount: 5000,
      retainedAmount: 3000,
      excessAmount: 2000,
      balance: 0,
    });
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
      reason: "Devolver solo el excedente",
    });
    expect(authorized.payment).toMatchObject({
      retainedAmount: 3000,
      excessAmount: 0,
      allocatedAmount: 5000,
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
      refundedAmount: 2000,
      paidAmount: 8000,
      retainedAmount: 3000,
      allocatedAmount: 5000,
    });
    const rows = await db
      .select()
      .from(encargoPayment)
      .where(eq(encargoPayment.encargoId, confirmed.id));
    expect(rows.filter((row) => row.kind === "payment")).toHaveLength(1);
    expect(rows.filter((row) => row.kind === "refund")).toHaveLength(1);
  });

  test("expired output cannot be retained for another sale", async () => {
    const { confirmed, line, output } = await confirmPrepared(
      "Vencido",
      1,
      4000,
      { expiryTracked: true, lotTracked: true }
    );
    const completed = await finishLine(confirmed.id, line.orderItemId, "1", [
      {
        label: "Listo ayer",
        quantity: "1",
        receivedDate: daysFromToday(-2),
        expiryDate: daysFromToday(-1),
      },
    ]);
    const lot = required(
      completed.reservations.find((row) => row.itemId === output.id)
    );
    await expect(
      admin.encargos.cancelPrepared({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        refundAmount: 0,
        reason: "Producto vencido",
        dispositions: [
          {
            orderItemId: line.orderItemId,
            allocations: [
              {
                destination: "another_sale" as const,
                quantity: "1",
                lotId: lot.lotId,
              },
            ],
          },
        ],
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "El producto retenido no es elegible para otra venta",
    });
    const wasted = await admin.encargos.cancelPrepared({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      refundAmount: 0,
      reason: "Producto vencido a desperdicio",
      dispositions: [
        {
          orderItemId: line.orderItemId,
          allocations: [
            {
              destination: "waste" as const,
              quantity: "1",
              lotId: lot.lotId,
            },
          ],
        },
      ],
    });
    expect(wasted.dispositions.some((row) => row.destination === "waste")).toBe(
      true
    );
    expect(
      (await admin.inventory.detail({ id: output.id })).physicalQuantity
    ).toBe("0.000000");
  });

  test("concurrency, failures and identical or conflicting retries", async () => {
    const { confirmed, line, offering } = await confirmPrepared(
      "Reintentos",
      2
    );
    await finishLine(confirmed.id, line.orderItemId, "2");
    const payload = {
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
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
          allocations: [{ destination: "waste" as const, quantity: "1" }],
        },
      ],
    };
    const first = await caja.encargos.revise(payload);
    expect(await caja.encargos.revise(payload)).toEqual(first);
    await expect(
      caja.encargos.revise({
        ...payload,
        dispositions: [
          {
            orderItemId: line.orderItemId,
            allocations: [
              { destination: "another_sale" as const, quantity: "1" },
            ],
          },
        ],
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Operación con otros datos",
    });
    await expect(
      caja.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
        lines: payload.lines,
        dispositions: payload.dispositions,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "La cotización ya no está vigente",
    });
    await expect(
      caja.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: first.agreement.revisionId,
        lines: [
          {
            productId: offering.id,
            quantity: 1,
            agreedUnitPrice: 4000,
          },
        ],
        dispositions: [
          {
            orderItemId: required(first.agreement.lines[0]).orderItemId,
            allocations: [{ destination: "waste" as const, quantity: "2" }],
          },
        ],
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Los destinos no coinciden con la cantidad preparada afectada",
    });
  });

  test("roles through revise, cancel, refund and cocina history", async () => {
    const bun = await catalog("Pan ajeno", 800);
    const { confirmed, line, offering } = await confirmPrepared(
      "Roles mixtos",
      1
    );
    const mixed = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: line.orderItemId,
          productId: offering.id,
          quantity: 1,
        },
        { productId: bun.id, quantity: 2 },
      ],
    });
    const bunLine = required(
      mixed.agreement.lines.find((row) => row.productId === bun.id)
    );
    await finishLine(mixed.id, line.orderItemId, "1");
    await expect(
      cocina.encargos.revise({
        operationId: crypto.randomUUID(),
        encargoId: mixed.id,
        expectedRevisionId: mixed.agreement.revisionId,
        lines: mixed.agreement.lines.map((row) => ({
          orderItemId: row.orderItemId,
          productId: row.productId,
          quantity: row.quantity,
        })),
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      mesera.encargos.cancelPrepared({
        operationId: crypto.randomUUID(),
        encargoId: mixed.id,
        refundAmount: 0,
        reason: "Mesera no cancela",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const cut = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: mixed.id,
      expectedRevisionId: mixed.agreement.revisionId,
      lines: [
        {
          orderItemId: line.orderItemId,
          productId: offering.id,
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
      cut.agreement.lines.find((row) => row.productId === offering.id)
    ).toMatchObject({ quantity: 1 });
    expect(
      cut.agreement.lines.find((row) => row.productId === bun.id)
    ).toMatchObject({ quantity: 1 });
    const cancelled = await admin.encargos.cancelPrepared({
      operationId: crypto.randomUUID(),
      encargoId: mixed.id,
      refundAmount: 0,
      reason: "Admin cancela con disposición",
      dispositions: [
        {
          orderItemId: line.orderItemId,
          allocations: [
            { destination: "another_sale" as const, quantity: "1" },
          ],
        },
      ],
    });
    const cocinaView = await cocina.encargos.detail({ id: mixed.id });
    expect(cocinaView.dispositions).toHaveLength(1);
    expect(cocinaView.dispositions[0]?.destination).toBe("another_sale");
    expect(
      cancelled.payment.events.every((row) => row.kind === "payment")
    ).toBe(true);
  });
});
