import { expect, test } from "bun:test";

import { z } from "zod";

if (!process.env.ALINA_PROCEDURE_TEST?.startsWith("alina-procedure-")) {
  throw new Error("Run this suite through integration/run.ts");
}

const { appRouter } = await import("../src/routers");
const { connectAgent } = await import("./mcp-harness");
const { testSession, required } = await import("./sessions");

type Agent = Awaited<ReturnType<typeof connectAgent>>;

const encargoSchema = z.object({
  id: z.string(),
  status: z.string(),
  customerName: z.string(),
  fulfillmentDate: z.string(),
  revisionId: z.string(),
  revisionNumber: z.number(),
  preparation: z.object({ status: z.string(), covered: z.boolean() }),
  lines: z.array(
    z.object({
      orderItemId: z.string(),
      productId: z.string(),
      quantity: z.number(),
      unitPrice: z.string(),
      lineTotal: z.string(),
    })
  ),
  payment: z.object({
    status: z.string(),
    totalAmount: z.string(),
    paidAmount: z.string(),
    balance: z.string(),
    payments: z.array(
      z.object({
        kind: z.string(),
        amount: z.string(),
        paymentMethod: z.string(),
      })
    ),
  }),
  shortages: z.array(
    z.object({
      itemId: z.string(),
      requiredQuantity: z.string(),
      availableQuantity: z.string(),
      shortageQuantity: z.string(),
    })
  ),
});
const quoteSchema = z.object({
  encargoId: z.string(),
  baseRevisionId: z.string(),
  changes: z.array(z.object({ kind: z.string(), productId: z.string() })),
  payment: z.object({
    previousTotal: z.string(),
    nextTotal: z.string(),
    paidAmount: z.string(),
    remainingDue: z.string(),
  }),
});
const foundSchema = z.object({
  encargos: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      payment: z.object({ balance: z.string() }),
    })
  ),
});
const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

const call = async (agent: Agent, name: string, args: object) =>
  await agent.client.callTool({ name, arguments: { ...args } });

const succeeded = async <T>(
  schema: z.ZodType<T>,
  agent: Agent,
  name: string,
  args: object
) => {
  const result = await call(agent, name, args);
  if (result.isError) {
    throw new TypeError(`${name} failed: ${JSON.stringify(result.content)}`);
  }
  return schema.parse(result.structuredContent);
};

const refused = async (agent: Agent, name: string, args: object) => {
  const result = await call(agent, name, args);
  expect(result.isError).toBe(true);
  return errorSchema.parse(result.structuredContent).error;
};

/** A cake (with a filling option) whose recipe needs more milk than is stocked */
const cakeOnTheMenu = async (agent: Agent) => {
  const admin = appRouter.createCaller({
    session: testSession({ id: agent.user.id, name: "Admin", role: "admin" }),
  });
  const category = required(
    await admin.categories.create({ name: `Agente ${crypto.randomUUID()}` })
  );
  const cake = required(
    await admin.products.create({
      name: "Torta de agente",
      price: 4000,
      categoryId: category.id,
      fulfillmentMode: "kitchen_required",
    })
  );
  const group = required(
    await admin.products.createModifierGroup({
      productId: cake.id,
      name: "Relleno",
    })
  );
  const arequipe = required(
    await admin.products.createModifier({
      groupId: required(group.id),
      name: "Arequipe",
      priceDelta: 500,
    })
  );
  const stock = async (name: string) =>
    await admin.inventory.create({
      name: `${name} ${crypto.randomUUID()}`,
      canonicalUnit: "unit",
      increment: "0.5",
      lowStockThreshold: "0",
      lotTracked: false,
      expiryTracked: false,
      expiryAlertDays: 0,
      purchaseUnits: [{ name: "unit", factor: "1" }],
    });
  const milk = await stock("Leche de agente");
  const output = await stock("Torta de agente terminada");
  await admin.inventory.receive({
    operationId: crypto.randomUUID(),
    itemId: milk.id,
    purchaseUnit: "unit",
    quantity: "3",
    totalCost: "3",
    source: "Agente",
    lots: [],
  });
  await admin.inventory.publishRecipe({
    operationId: crypto.randomUUID(),
    productId: cake.id,
    yieldQuantity: "1",
    outputItemId: output.id,
    components: [{ itemId: milk.id, quantity: "2.5", role: "ingredient" }],
    optionEffects: [],
  });
  return { admin, cake, arequipe, milk };
};

const confirmation = (productId: string, fulfillmentDate = "2032-05-14") => ({
  operation_id: crypto.randomUUID(),
  customer_name: "Lucía Méndez",
  customer_phone: "3157778899",
  fulfillment_date: fulfillmentDate,
  fulfillment_channel: "pickup",
  lines: [{ product_id: productId, quantity: 2 }],
});

test("the encargo tools are listed with their hints and the excluded operations are absent", async () => {
  const agent = await connectAgent("admin");
  const { tools } = await agent.client.listTools();
  const hints = Object.fromEntries(
    tools.map((tool) => [tool.name, tool.annotations])
  );

  const reads = ["find_encargos", "get_encargo", "quote_encargo_revision"];
  for (const name of reads) {
    expect(hints[name]).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    });
  }
  const writes = [
    "confirm_encargo",
    "revise_encargo",
    "record_encargo_payment",
    "schedule_encargo",
  ];
  for (const name of writes) {
    expect(hints[name]).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
  }
  expect(hints.cancel_unprepared_encargo).toMatchObject({
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
  });
  for (const tool of tools.filter((entry) =>
    [...reads, ...writes, "cancel_unprepared_encargo"].includes(entry.name)
  )) {
    expect(tool.outputSchema).toMatchObject({ type: "object" });
  }
  const operationIds = tools
    .filter((tool) =>
      [...writes, "cancel_unprepared_encargo"].includes(tool.name)
    )
    .map((tool) => tool.inputSchema);
  for (const schema of operationIds) {
    expect(schema.required).toContain("operation_id");
  }
  expect(tools.map((tool) => tool.name)).not.toEqual(
    expect.arrayContaining([
      expect.stringMatching(
        /refund|dispatch|handover|preparation|production|revalidate|cancel_prepared/
      ),
    ])
  );
  await agent.client.close();
});

test("a mesera confirms an encargo once, however often the call is retried", async () => {
  const mesera = await connectAgent("mesera");
  const { cake, arequipe, milk } = await cakeOnTheMenu(mesera);
  const request = {
    ...confirmation(cake.id, "2032-04-20"),
    lines: [
      {
        product_id: cake.id,
        quantity: 2,
        option_ids: [arequipe.id],
        notes: "Feliz cumpleaños",
      },
    ],
  };

  const confirmed = await succeeded(
    encargoSchema,
    mesera,
    "confirm_encargo",
    request
  );
  const retried = await succeeded(
    encargoSchema,
    mesera,
    "confirm_encargo",
    request
  );

  expect(retried.id).toBe(confirmed.id);
  expect(confirmed).toMatchObject({
    status: "pending",
    customerName: "Lucía Méndez",
    fulfillmentDate: "2032-04-20",
    lines: [
      {
        productId: cake.id,
        quantity: 2,
        unitPrice: "45.00",
        lineTotal: "90.00",
      },
    ],
    payment: {
      status: "unpaid",
      totalAmount: "90.00",
      paidAmount: "0.00",
      balance: "90.00",
    },
    shortages: [
      {
        itemId: milk.id,
        requiredQuantity: "5.000000",
        availableQuantity: "3.000000",
        shortageQuantity: "2.000000",
      },
    ],
  });
  const found = await succeeded(foundSchema, mesera, "find_encargos", {
    customer: "lucia mendez",
    fulfillment_from: "2032-04-20",
    fulfillment_to: "2032-04-20",
  });
  expect(found.encargos.map((row) => row.id)).toEqual([confirmed.id]);
  await mesera.client.close();
});

test("caja quotes and applies a revision, takes an advance, and the encargo shows the new agreement", async () => {
  const caja = await connectAgent("caja");
  const { cake } = await cakeOnTheMenu(caja);
  const cashier = appRouter.createCaller({
    session: testSession({ id: caja.user.id, name: "Caja", role: "caja" }),
  });
  if (!(await cashier.cashShifts.getCurrent())) {
    await cashier.cashShifts.open({ openingCash: 0 });
  }
  const confirmed = await succeeded(
    encargoSchema,
    caja,
    "confirm_encargo",
    confirmation(cake.id)
  );
  const [line] = confirmed.lines;
  const revision = {
    encargo_id: confirmed.id,
    expected_revision_id: confirmed.revisionId,
    lines: [
      {
        order_item_id: required(line).orderItemId,
        product_id: cake.id,
        quantity: 3,
        agreed_unit_price: "38.50",
      },
    ],
    reason: "El cliente pidió una torta más",
  };

  const quote = await succeeded(
    quoteSchema,
    caja,
    "quote_encargo_revision",
    revision
  );
  expect(quote).toMatchObject({
    encargoId: confirmed.id,
    baseRevisionId: confirmed.revisionId,
    // The two units already agreed keep their price; only the third is 38.50
    changes: [
      { kind: "unchanged", productId: cake.id },
      { kind: "increased", productId: cake.id },
    ],
    payment: {
      previousTotal: "80.00",
      nextTotal: "118.50",
      paidAmount: "0.00",
      remainingDue: "118.50",
    },
  });
  const revised = await succeeded(encargoSchema, caja, "revise_encargo", {
    ...revision,
    operation_id: crypto.randomUUID(),
  });
  expect(revised.revisionNumber).toBe(2);
  const paid = await succeeded(encargoSchema, caja, "record_encargo_payment", {
    operation_id: crypto.randomUUID(),
    encargo_id: confirmed.id,
    amount: "40",
    payment_method: "transferencia",
    collection_channel: "pickup",
    reference: "Adelanto por WhatsApp",
  });
  expect(paid.payment).toMatchObject({ status: "partial", balance: "78.50" });

  const shown = await succeeded(encargoSchema, caja, "get_encargo", {
    encargo_id: confirmed.id,
  });
  expect(shown).toMatchObject({
    revisionId: revised.revisionId,
    revisionNumber: 2,
    payment: {
      status: "partial",
      totalAmount: "118.50",
      paidAmount: "40.00",
      balance: "78.50",
      payments: [
        { kind: "payment", amount: "40.00", paymentMethod: "transferencia" },
      ],
    },
  });
  expect(
    shown.lines.map(({ quantity, unitPrice, lineTotal }) => ({
      quantity,
      unitPrice,
      lineTotal,
    }))
  ).toEqual(
    expect.arrayContaining([
      { quantity: 2, unitPrice: "40.00", lineTotal: "80.00" },
      { quantity: 1, unitPrice: "38.50", lineTotal: "38.50" },
    ])
  );
  await cashier.cashShifts.close({ closingCash: 0 });
  await caja.client.close();
});

test("cocina schedules an encargo and an admin cancels an unprepared one", async () => {
  const cocina = await connectAgent("cocina");
  const owner = await connectAgent("admin");
  const { cake } = await cakeOnTheMenu(owner);
  const scheduledOne = await succeeded(
    encargoSchema,
    owner,
    "confirm_encargo",
    confirmation(cake.id, "2032-06-01")
  );
  const cancelledOne = await succeeded(
    encargoSchema,
    owner,
    "confirm_encargo",
    confirmation(cake.id, "2032-06-02")
  );

  const scheduled = await succeeded(encargoSchema, cocina, "schedule_encargo", {
    operation_id: crypto.randomUUID(),
    encargo_id: scheduledOne.id,
    planned_preparation_date: "2032-05-31",
  });
  expect(scheduled.preparation.status).toBe("scheduled");
  expect(scheduled.preparation.covered).toBe(false);
  const cancelled = await succeeded(
    encargoSchema,
    owner,
    "cancel_unprepared_encargo",
    {
      operation_id: crypto.randomUUID(),
      encargo_id: cancelledOne.id,
      refund_amount: "0",
      reason: "El cliente canceló la fiesta",
    }
  );
  expect(cancelled.status).toBe("cancelled");

  const june = { fulfillment_from: "2032-06-01", fulfillment_to: "2032-06-30" };
  const byStatus = async (status: string) =>
    (
      await succeeded(foundSchema, cocina, "find_encargos", { ...june, status })
    ).encargos.map((row) => row.id);
  expect(await byStatus("scheduled")).toEqual([scheduledOne.id]);
  expect(await byStatus("cancelled")).toEqual([cancelledOne.id]);
  expect(await byStatus("pending")).toEqual([]);
  await cocina.client.close();
  await owner.client.close();
});

test("roles are refused with the API's Spanish messages", async () => {
  const mesera = await connectAgent("mesera");
  const cocina = await connectAgent("cocina");
  const { cake } = await cakeOnTheMenu(mesera);
  const confirmed = await succeeded(
    encargoSchema,
    mesera,
    "confirm_encargo",
    confirmation(cake.id)
  );

  expect(
    await refused(mesera, "record_encargo_payment", {
      operation_id: crypto.randomUUID(),
      encargo_id: confirmed.id,
      amount: "10.00",
      payment_method: "efectivo",
      collection_channel: "pickup",
    })
  ).toEqual({
    code: "FORBIDDEN",
    message: "Rol 'mesera' no tiene acceso. Requiere: admin, caja",
  });
  expect(
    await refused(cocina, "confirm_encargo", confirmation(cake.id))
  ).toEqual({
    code: "FORBIDDEN",
    message: "Rol 'cocina' no tiene acceso. Requiere: admin, mesera, caja",
  });
  expect(
    await refused(mesera, "cancel_unprepared_encargo", {
      operation_id: crypto.randomUUID(),
      encargo_id: confirmed.id,
      refund_amount: "0",
      reason: "No debe poder",
    })
  ).toMatchObject({ code: "FORBIDDEN" });
  expect(
    await refused(mesera, "get_encargo", { encargo_id: crypto.randomUUID() })
  ).toEqual({ code: "NOT_FOUND", message: "Encargo no encontrado" });
  await mesera.client.close();
  await cocina.client.close();
});
