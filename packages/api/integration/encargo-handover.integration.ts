import { afterAll, beforeAll, describe, expect, test } from "bun:test";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { db } = await import("@alina/db");
const { stockMovement, user } = await import("@alina/db/schema");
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

const adminId = "19000000-0000-4000-8000-000000000019";
const cajaId = "19000000-0000-4000-8000-00000000001a";
const meseraId = "19000000-0000-4000-8000-00000000001b";
const cocinaId = "19000000-0000-4000-8000-00000000001c";

function callerFor(
  role: "admin" | "mesera" | "cocina" | "caja",
  userId: string
) {
  return appRouter.createCaller({
    session: {
      user: {
        id: userId,
        name: `Entrega ${role}`,
        email: `${role}-entrega@example.test`,
        emailVerified: true,
        role,
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      session: {
        id: `entrega-${role}`,
        userId,
        token: `entrega-${role}`,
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
      name: "Entrega admin",
      email: "entrega-admin@example.test",
      role: "admin",
    },
    {
      id: cajaId,
      name: "Entrega caja",
      email: "entrega-caja@example.test",
      role: "caja",
    },
    {
      id: meseraId,
      name: "Entrega mesera",
      email: "entrega-mesera@example.test",
      role: "mesera",
    },
    {
      id: cocinaId,
      name: "Entrega cocina",
      email: "entrega-cocina@example.test",
      role: "cocina",
    },
  ]);
});

async function catalog(
  name: string,
  price = 4000,
  fulfillmentMode: "kitchen_required" | "ready_to_serve" = "kitchen_required"
) {
  const category = required(
    await admin.categories.create({ name: `Entrega ${name}` })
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
  totalCost: string,
  lots: {
    expiryDate: string | null;
    label: string;
    quantity: string;
    receivedDate: string;
  }[] = []
) {
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId,
    purchaseUnit: "unit",
    quantity,
    totalCost,
    source: "Entrega fixture",
    lots,
  });
}

async function recipeOffering(
  name: string,
  price: number,
  outputOptions: { expiryTracked?: boolean; lotTracked?: boolean } = {}
) {
  const offering = await catalog(name, price);
  const flour = await item(`${name} harina`);
  const output = await item(`${name} salida`, outputOptions);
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
    ...(channel === "delivery"
      ? { collectorName: "Recaudador domicilio" }
      : {}),
    ...(occurredAt ? { occurredAt } : {}),
  });
}

async function confirmRecipe(
  name: string,
  quantity: number,
  price = 4000,
  channel: "pickup" | "delivery" = "pickup",
  outputOptions: { expiryTracked?: boolean; lotTracked?: boolean } = {}
) {
  const recipe = await recipeOffering(name, price, outputOptions);
  const confirmed = await mesera.encargos.confirm({
    operationId: crypto.randomUUID(),
    customerName: name,
    customerPhone: "3100000019",
    fulfillmentDate: daysFromToday(30),
    fulfillmentChannel: channel,
    ...(channel === "delivery" ? { deliveryAddress: "Calle 1 #2-3" } : {}),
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
  outputQuantity: string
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
  });
}

async function saleMovements(itemId: string) {
  return await db
    .select()
    .from(stockMovement)
    .where(eq(stockMovement.itemId, itemId));
}

describe.serial("paid pickup and home handover", () => {
  test("pickup rejects unpaid completion, records the remainder, and consumes assigned output once", async () => {
    const { confirmed, flour, line, output } = await confirmRecipe(
      "Recoger pagado",
      1
    );
    await finishLine(confirmed.id, line.orderItemId, "1");
    const flourAfterPrep = await admin.inventory.detail({ id: flour.id });
    await collect(confirmed.id, 1500);
    await expect(
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "El encargo tiene saldo pendiente",
    });
    await expect(
      caja.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      mesera.encargos.recordPayment({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        amount: 2500,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const paid = await collect(confirmed.id, 2500);
    expect(paid.payment.balance).toBe(0);
    const operationId = crypto.randomUUID();
    const payload = {
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
    };
    const first = await mesera.encargos.completeHandover({
      ...payload,
      operationId,
    });
    const retry = await mesera.encargos.completeHandover({
      ...payload,
      operationId,
    });
    expect(first.handover.status).toBe("completed");
    expect(retry.handover.status).toBe("completed");
    expect(retry.handover.events.map((row) => row.kind)).toEqual(["complete"]);
    await expect(
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        ...payload,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "El encargo ya fue entregado al cliente",
    });
    await expect(
      mesera.orders.markDelivered({
        operationId: crypto.randomUUID(),
        orderId: confirmed.orderId,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const outputDetail = await admin.inventory.detail({ id: output.id });
    expect(outputDetail.physicalQuantity).toBe("0.000000");
    expect(
      outputDetail.movements.filter((row) => row.reason === "sale")
    ).toHaveLength(1);
    expect(
      (await admin.inventory.detail({ id: flour.id })).physicalQuantity
    ).toBe(flourAfterPrep.physicalQuantity);
    expect(
      (await saleMovements(flour.id)).filter((row) => row.reason === "sale")
    ).toHaveLength(0);
  });

  test("home dispatch is not receipt and mesera completes after caja records the collection", async () => {
    const { confirmed, line, output } = await confirmRecipe(
      "Domicilio cobrado",
      1,
      4000,
      "delivery"
    );
    await finishLine(confirmed.id, line.orderItemId, "1");
    await expect(
      mesera.encargos.dispatch({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
      })
    ).resolves.toMatchObject({
      handover: { status: "dispatched" },
      payment: { balance: 4000 },
    });
    const dispatched = await mesera.encargos.detail({ id: confirmed.id });
    expect(dispatched.handover.status).toBe("dispatched");
    expect(dispatched.handover.events.map((row) => row.kind)).toEqual([
      "dispatch",
    ]);
    expect(
      (await admin.inventory.detail({ id: output.id })).physicalQuantity
    ).toBe("1.000000");
    await expect(
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
      })
    ).rejects.toMatchObject({
      message: "El encargo tiene saldo pendiente",
    });
    const occurredAt = new Date().toISOString();
    const collected = await collect(confirmed.id, 4000, "delivery", occurredAt);
    expect(collected.payment.events[0]).toMatchObject({
      amount: 4000,
      collectionChannel: "delivery",
      collectorName: "Recaudador domicilio",
      source: "caja",
    });
    const completed = await mesera.encargos.completeHandover({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
    });
    expect(completed.handover.status).toBe("completed");
    expect(completed.handover.events.map((row) => row.kind)).toEqual([
      "dispatch",
      "complete",
    ]);
    expect(completed.payment.balance).toBe(0);
    expect(
      (await admin.inventory.detail({ id: output.id })).physicalQuantity
    ).toBe("0.000000");
  });

  test("retained settlement is not credit for remaining lines and cancelled qty is not handed over", async () => {
    const { confirmed, flour, line, offering, output } = await confirmRecipe(
      "Retención no es abono",
      2
    );
    await finishLine(confirmed.id, line.orderItemId, "2");
    await collect(confirmed.id, 8000);
    const flourAfterPrep = await admin.inventory.detail({ id: flour.id });
    const revised = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: confirmed.id,
      expectedRevisionId: confirmed.agreement.revisionId,
      retainedAmount: 4000,
      reason: "Retener el excedente de la pieza cancelada",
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
    expect(revised.payment).toMatchObject({
      retainedAmount: 4000,
      allocatedAmount: 4000,
      balance: 0,
      totalAmount: 4000,
      paidAmount: 8000,
    });
    const completed = await mesera.encargos.completeHandover({
      operationId: crypto.randomUUID(),
      encargoId: revised.id,
      expectedRevisionId: revised.agreement.revisionId,
    });
    expect(completed.payment).toMatchObject({
      retainedAmount: 4000,
      allocatedAmount: 4000,
      balance: 0,
    });
    expect(completed.handover.status).toBe("completed");
    expect(completed.agreement.lines[0]?.quantity).toBe(1);
    const leftover = await admin.inventory.detail({ id: output.id });
    expect(leftover.physicalQuantity).toBe("0.000000");
    expect(
      leftover.movements.filter((row) => row.reason === "sale")
    ).toHaveLength(1);
    expect(
      leftover.movements.filter((row) => row.reason === "waste")
    ).toHaveLength(1);
    expect(
      (await admin.inventory.detail({ id: flour.id })).physicalQuantity
    ).toBe(flourAfterPrep.physicalQuantity);
  });

  test("stale revision and table-order delivery cannot bypass paid handover", async () => {
    const { confirmed, line } = await confirmRecipe("Revisión vigente", 1);
    await finishLine(confirmed.id, line.orderItemId, "1");
    await collect(confirmed.id, 4000);
    await expect(
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({
      message: "La cotización ya no está vigente",
    });
    await expect(
      mesera.encargos.dispatch({
        operationId: crypto.randomUUID(),
        encargoId: confirmed.id,
        expectedRevisionId: confirmed.agreement.revisionId,
      })
    ).rejects.toMatchObject({
      message: "El despacho aplica solo a domicilio",
    });
  });

  test("handover racing payment, refund, revision, cancellation, and expiry keeps one valid outcome", async () => {
    const unpaid = await confirmRecipe("Carrera cobro", 1);
    await finishLine(unpaid.confirmed.id, unpaid.line.orderItemId, "1");
    const payOp = crypto.randomUUID();
    const completeUnpaidOp = crypto.randomUUID();
    const unpaidShift = await openShift();
    const unpaidRace = await Promise.allSettled([
      caja.encargos.recordPayment({
        operationId: payOp,
        encargoId: unpaid.confirmed.id,
        amount: 4000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: unpaidShift.id,
      }),
      mesera.encargos.completeHandover({
        operationId: completeUnpaidOp,
        encargoId: unpaid.confirmed.id,
        expectedRevisionId: unpaid.confirmed.agreement.revisionId,
      }),
    ]);
    const unpaidAccepted = unpaidRace.filter(
      (row) => row.status === "fulfilled"
    );
    expect(unpaidAccepted.length).toBeGreaterThanOrEqual(1);
    const afterPay = await mesera.encargos.detail({
      id: unpaid.confirmed.id,
    });
    if (afterPay.handover.status !== "completed") {
      expect(afterPay.payment.balance).toBe(0);
      await mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: unpaid.confirmed.id,
        expectedRevisionId: unpaid.confirmed.agreement.revisionId,
      });
    }
    expect(
      (await mesera.encargos.detail({ id: unpaid.confirmed.id })).handover
        .status
    ).toBe("completed");

    const refundCase = await confirmRecipe("Carrera devolución", 2);
    await finishLine(refundCase.confirmed.id, refundCase.line.orderItemId, "2");
    await collect(refundCase.confirmed.id, 8000);
    const reduced = await caja.encargos.revise({
      operationId: crypto.randomUUID(),
      encargoId: refundCase.confirmed.id,
      expectedRevisionId: refundCase.confirmed.agreement.revisionId,
      lines: [
        {
          orderItemId: refundCase.line.orderItemId,
          productId: refundCase.offering.id,
          quantity: 1,
        },
      ],
      dispositions: [
        {
          orderItemId: refundCase.line.orderItemId,
          allocations: [{ destination: "another_sale", quantity: "1" }],
        },
      ],
    });
    const authorized = await admin.encargos.authorizeRefund({
      operationId: crypto.randomUUID(),
      encargoId: reduced.id,
      amount: 4000,
      reason: "Devolver excedente antes de entregar",
    });
    await expect(
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: reduced.id,
        expectedRevisionId: reduced.agreement.revisionId,
      })
    ).rejects.toMatchObject({
      message: "Hay una devolución pendiente de ejecutar",
    });
    const refundShift = await openShift();
    const refundRace = await Promise.allSettled([
      caja.encargos.executeRefund({
        operationId: crypto.randomUUID(),
        authorizationId: required(authorized.refundAuthorization).id,
        amount: 4000,
        paymentMethod: "efectivo",
        collectionChannel: "pickup",
        cashShiftId: refundShift.id,
      }),
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: reduced.id,
        expectedRevisionId: reduced.agreement.revisionId,
      }),
    ]);
    expect(
      refundRace.filter((row) => row.status === "fulfilled").length
    ).toBeGreaterThanOrEqual(1);
    const afterRefund = await mesera.encargos.detail({ id: reduced.id });
    if (afterRefund.handover.status === "completed") {
      expect(afterRefund.payment.balance).toBe(0);
      expect(afterRefund.agreement.lines[0]?.quantity).toBe(1);
    } else {
      expect(afterRefund.payment.refundedAmount).toBe(4000);
      expect(afterRefund.payment.balance).toBe(0);
      await mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: reduced.id,
        expectedRevisionId: reduced.agreement.revisionId,
      });
    }

    const reviseCase = await confirmRecipe("Carrera revisión", 2);
    await finishLine(reviseCase.confirmed.id, reviseCase.line.orderItemId, "2");
    await collect(reviseCase.confirmed.id, 8000);
    const reviseOp = crypto.randomUUID();
    const completeReviseOp = crypto.randomUUID();
    const reviseRace = await Promise.allSettled([
      caja.encargos.revise({
        operationId: reviseOp,
        encargoId: reviseCase.confirmed.id,
        expectedRevisionId: reviseCase.confirmed.agreement.revisionId,
        lines: [
          {
            orderItemId: reviseCase.line.orderItemId,
            productId: reviseCase.offering.id,
            quantity: 1,
          },
        ],
        dispositions: [
          {
            orderItemId: reviseCase.line.orderItemId,
            allocations: [{ destination: "another_sale", quantity: "1" }],
          },
        ],
      }),
      mesera.encargos.completeHandover({
        operationId: completeReviseOp,
        encargoId: reviseCase.confirmed.id,
        expectedRevisionId: reviseCase.confirmed.agreement.revisionId,
      }),
    ]);
    expect(
      reviseRace.filter((row) => row.status === "fulfilled").length
    ).toBeGreaterThanOrEqual(1);
    const afterRevise = await mesera.encargos.detail({
      id: reviseCase.confirmed.id,
    });
    if (afterRevise.handover.status === "completed") {
      expect(afterRevise.agreement.lines[0]?.quantity).toBe(2);
    } else {
      expect(afterRevise.agreement.lines[0]?.quantity).toBe(1);
      expect(afterRevise.payment.balance).toBe(0);
      const completed = await mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: reviseCase.confirmed.id,
        expectedRevisionId: afterRevise.agreement.revisionId,
      });
      expect(completed.agreement.lines[0]?.quantity).toBe(1);
    }

    const cancelCase = await confirmRecipe("Carrera cancelación", 1);
    await finishLine(cancelCase.confirmed.id, cancelCase.line.orderItemId, "1");
    await collect(cancelCase.confirmed.id, 4000);
    const cancelOp = crypto.randomUUID();
    const completeCancelOp = crypto.randomUUID();
    const cancelRace = await Promise.allSettled([
      admin.encargos.cancelPrepared({
        operationId: cancelOp,
        encargoId: cancelCase.confirmed.id,
        refundAmount: 0,
        reason: "Cancelar durante la entrega",
        dispositions: [
          {
            orderItemId: cancelCase.line.orderItemId,
            allocations: [{ destination: "waste", quantity: "1" }],
          },
        ],
      }),
      mesera.encargos.completeHandover({
        operationId: completeCancelOp,
        encargoId: cancelCase.confirmed.id,
        expectedRevisionId: cancelCase.confirmed.agreement.revisionId,
      }),
    ]);
    expect(cancelRace.filter((row) => row.status === "fulfilled")).toHaveLength(
      1
    );

    const expiryCase = await confirmRecipe(
      "Carrera vencimiento",
      1,
      4000,
      "pickup",
      { expiryTracked: true, lotTracked: true }
    );
    await cocina.encargos.startPreparation({
      operationId: crypto.randomUUID(),
      encargoId: expiryCase.confirmed.id,
      orderItemId: expiryCase.line.orderItemId,
    });
    const prepared = await cocina.encargos.completePreparation({
      operationId: crypto.randomUUID(),
      encargoId: expiryCase.confirmed.id,
      orderItemId: expiryCase.line.orderItemId,
      outputQuantity: "1",
      lots: [
        {
          label: "Sale ya vencido",
          quantity: "1",
          receivedDate: daysFromToday(-10),
          expiryDate: daysFromToday(40),
        },
      ],
    });
    await collect(expiryCase.confirmed.id, 4000);
    const assigned = required(
      prepared.reservations.find(
        (row) => row.itemId === expiryCase.output.id && row.status === "active"
      )
    );
    const stock = await admin.inventory.detail({ id: expiryCase.output.id });
    await admin.inventory.correctStock({
      operationId: crypto.randomUUID(),
      kind: "lot_dates",
      itemId: expiryCase.output.id,
      lotId: required(assigned.lotId),
      receivedDate: daysFromToday(-10),
      expiryDate: daysFromToday(-1),
      version: required(stock.correctionVersion),
      source: "etiqueta",
      reason: "vence antes de entregar",
    });
    const expiryRace = await Promise.allSettled([
      cocina.encargos.revalidate({
        operationId: crypto.randomUUID(),
        encargoId: expiryCase.confirmed.id,
      }),
      mesera.encargos.completeHandover({
        operationId: crypto.randomUUID(),
        encargoId: expiryCase.confirmed.id,
        expectedRevisionId: expiryCase.confirmed.agreement.revisionId,
      }),
    ]);
    const expiryDetail = await mesera.encargos.detail({
      id: expiryCase.confirmed.id,
    });
    if (expiryDetail.handover.status === "completed") {
      expect(
        expiryRace.filter((row) => row.status === "fulfilled").length
      ).toBeGreaterThanOrEqual(1);
    } else {
      await expect(
        mesera.encargos.completeHandover({
          operationId: crypto.randomUUID(),
          encargoId: expiryCase.confirmed.id,
          expectedRevisionId: expiryCase.confirmed.agreement.revisionId,
        })
      ).rejects.toMatchObject({
        message: "Stock elegible insuficiente para entregar",
      });
    }
  });
});
