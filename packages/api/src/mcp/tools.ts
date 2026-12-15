import { z } from "zod";

import { Exact } from "../lib/inventory/decimal";
import { encargoStageOf } from "../lib/inventory/encargos";
import type { EncargoSnapshot } from "../lib/inventory/encargos";
import { encargoStages } from "../lib/inventory/validation";
import type { appRouter } from "../routers";
import { amountToCents, centsToAmount, moneyAmount } from "./money";

/** The API as the delegating person: every tool goes through its procedures */
export type AgentCaller = ReturnType<typeof appRouter.createCaller>;

/**
 * Hints an MCP client uses to decide what it may run without asking the
 * person. Every tool states all of them.
 */
export interface AgentToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: false;
}

interface AgentToolSpec<Input extends z.ZodObject, Output extends z.ZodObject> {
  /** English snake_case in the glossary's terms, e.g. `confirm_encargo` */
  name: string;
  title: string;
  description: string;
  input: Input;
  /** Always carries ids; money and quantities as exact decimal strings */
  output: Output;
  annotations: AgentToolAnnotations;
  /** Orchestrates existing procedures; holds no business rules */
  run: (
    caller: AgentCaller,
    input: z.output<Input>
  ) => Promise<z.input<Output>>;
  /** Short text shown next to the structured content */
  summarize: (output: z.output<Output>) => string;
}

/** A catalog entry as the MCP server registers it */
export interface AgentTool {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  output: z.ZodObject;
  annotations: AgentToolAnnotations;
  call: (
    caller: AgentCaller,
    args: unknown
  ) => Promise<{ structuredContent: Record<string, unknown>; text: string }>;
}

/**
 * Declares a tool. Its result is parsed with `output`, so `run` can return
 * procedure rows as they are and only the declared fields reach the agent.
 */
export const defineTool = <
  Input extends z.ZodObject,
  Output extends z.ZodObject,
>(
  spec: AgentToolSpec<Input, Output>
): AgentTool => ({
  name: spec.name,
  title: spec.title,
  description: spec.description,
  input: spec.input,
  output: spec.output,
  annotations: spec.annotations,
  call: async (caller, args) => {
    const output = spec.output.parse(
      await spec.run(caller, spec.input.parse(args))
    );
    return { structuredContent: output, text: spec.summarize(output) };
  },
});

/** A read that changes nothing and can be repeated freely */
export const readOnly: AgentToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const categorySchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
});

export const listCategories = defineTool({
  name: "list_categories",
  title: "List categories",
  description:
    "List the catalog's product categories in menu order, inactive ones included. Use a category's id to find or assign its products.",
  input: z.object({}),
  output: z.object({ categories: z.array(categorySchema) }),
  annotations: readOnly,
  run: async (caller) => ({ categories: await caller.categories.list() }),
  summarize: ({ categories }) => {
    if (categories.length === 0) {
      return "No categories.";
    }
    const names = categories.map((category) =>
      category.isActive ? category.name : `${category.name} (inactive)`
    );
    const noun = categories.length === 1 ? "category" : "categories";
    return `${categories.length} ${noun}: ${names.join(", ")}.`;
  },
});

// Encargos (advance orders). Refunds, cancelling prepared encargos, kitchen
// preparation steps, dispatch and handover stay outside the agent surface.

/** A write retried with the same operation_id returns its first result */
const idempotentWrite = (destructive: boolean): AgentToolAnnotations => ({
  readOnlyHint: false,
  destructiveHint: destructive,
  idempotentHint: true,
  openWorldHint: false,
});

const operationId = z
  .string()
  .describe(
    "A UUID you generate once for this intended operation. Send the same operation_id when you retry it, and a new one for a different operation."
  );
const encargoId = z.string().describe("The encargo's id");
const isoDate = (what: string) => z.string().describe(`${what} as YYYY-MM-DD`);

const encargoLine = z.object({
  product_id: z.string().describe("The product's id"),
  quantity: z.number().int().describe("Units of the product"),
  option_ids: z
    .array(z.string())
    .optional()
    .describe("Ids of the chosen product options (modifiers)"),
  agreed_unit_price: moneyAmount
    .optional()
    .describe(
      "Price agreed with the customer for one unit, options included, as a decimal string. Omit it to use the catalog price."
    ),
  notes: z.string().optional().describe("Notes for this line"),
});
type EncargoLineArgs = z.output<typeof encargoLine>;

const toLineInput = (line: EncargoLineArgs) => ({
  productId: line.product_id,
  quantity: line.quantity,
  notes: line.notes,
  modifiers: line.option_ids?.map((modifierId) => ({ modifierId })),
  agreedUnitPrice:
    line.agreed_unit_price === undefined
      ? undefined
      : amountToCents(line.agreed_unit_price),
});

const revisionArgs = z.object({
  encargo_id: encargoId,
  expected_revision_id: z
    .string()
    .describe("The encargo's current revisionId, as get_encargo shows it"),
  lines: z
    .array(
      encargoLine.extend({
        order_item_id: z
          .string()
          .optional()
          .describe(
            "The orderItemId of the current line this one keeps or changes; omit it for a new line"
          ),
      })
    )
    .describe(
      "Every line of the new agreement. A current line left out is cancelled."
    ),
  reason: z.string().optional().describe("Why the agreement changes"),
});

const toRevisionInput = (args: z.output<typeof revisionArgs>) => ({
  encargoId: args.encargo_id,
  expectedRevisionId: args.expected_revision_id,
  reason: args.reason,
  lines: args.lines.map((line) => ({
    ...toLineInput(line),
    orderItemId: line.order_item_id,
  })),
});

const encargoStatus = z
  .enum(encargoStages)
  .describe(
    "pending (not scheduled yet), scheduled, in_progress, ready, dispatched, completed (handed over) or cancelled"
  );

const encargoView = z.object({
  id: z.string(),
  orderId: z.string(),
  status: encargoStatus,
  customerName: z.string(),
  customerPhone: z.string(),
  fulfillmentDate: z.string(),
  fulfillmentChannel: z.enum(["pickup", "delivery"]),
  deliveryAddress: z.string().nullable(),
  deliveryDetails: z.string().nullable(),
  notes: z.string().nullable(),
  confirmedAt: z.string(),
  revisionId: z.string(),
  revisionNumber: z.number().int(),
  preparation: z.object({
    status: z.enum(["pending", "scheduled", "in_progress", "ready"]),
    plannedPreparationDate: z.string().nullable(),
    covered: z
      .boolean()
      .describe("Whether reserved stock covers every requirement"),
  }),
  cancellationReason: z.string().nullable(),
  lines: z.array(
    z.object({
      orderItemId: z.string(),
      productId: z.string(),
      productName: z.string(),
      quantity: z.number().int(),
      unitPrice: z.string(),
      lineTotal: z.string(),
      options: z.array(
        z.object({
          modifierId: z.string().nullable(),
          name: z.string(),
          priceDelta: z.string(),
        })
      ),
    })
  ),
  payment: z.object({
    status: z.enum(["unpaid", "partial", "paid"]),
    totalAmount: z.string(),
    paidAmount: z.string(),
    refundedAmount: z.string(),
    balance: z.string(),
    payments: z.array(
      z.object({
        id: z.string(),
        kind: z.enum(["payment", "refund"]),
        amount: z.string(),
        paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]),
        collectionChannel: z.enum(["pickup", "delivery"]),
        occurredAt: z.string(),
        reference: z.string().nullable(),
      })
    ),
  }),
  shortages: z
    .array(
      z.object({
        itemId: z.string(),
        itemName: z.string(),
        requiredQuantity: z.string(),
        availableQuantity: z.string(),
        shortageQuantity: z.string(),
      })
    )
    .describe("Stock items the encargo needs more of than is available"),
});

const toEncargoView = (
  encargo: EncargoSnapshot
): z.input<typeof encargoView> => ({
  ...encargo,
  status: encargoStageOf(encargo),
  confirmedAt: encargo.confirmation.at.toISOString(),
  revisionId: encargo.agreement.revisionId,
  revisionNumber: encargo.agreement.revisionNumber,
  cancellationReason: encargo.cancellation.reason,
  lines: encargo.agreement.lines.map((line) => ({
    ...line,
    unitPrice: centsToAmount(line.unitPrice),
    lineTotal: centsToAmount(line.unitPrice * line.quantity),
    options: line.options.map((option) => ({
      ...option,
      priceDelta: centsToAmount(option.priceDelta),
    })),
  })),
  payment: {
    status: encargo.payment.status,
    totalAmount: centsToAmount(encargo.payment.totalAmount),
    paidAmount: centsToAmount(encargo.payment.paidAmount),
    refundedAmount: centsToAmount(encargo.payment.refundedAmount),
    balance: centsToAmount(encargo.payment.balance),
    payments: encargo.payment.events.map((event) => ({
      ...event,
      amount: centsToAmount(event.amount),
      occurredAt: event.occurredAt.toISOString(),
    })),
  },
  shortages: encargo.requirements.filter((requirement) =>
    new Exact(requirement.shortageQuantity).gt(0)
  ),
});

const summarizeEncargo = (encargo: z.output<typeof encargoView>) => {
  const shortages =
    encargo.shortages.length === 0
      ? ""
      : ` Short of ${encargo.shortages.map((item) => item.itemName).join(", ")}.`;
  return `Encargo ${encargo.id} for ${encargo.customerName} on ${encargo.fulfillmentDate} (${encargo.fulfillmentChannel}), ${encargo.status}: total ${encargo.payment.totalAmount}, paid ${encargo.payment.paidAmount}, balance ${encargo.payment.balance}.${shortages}`;
};

/** A tool whose procedure answers with the encargo it touched */
const encargoTool = <Input extends z.ZodObject>(spec: {
  name: string;
  title: string;
  description: string;
  input: Input;
  annotations: AgentToolAnnotations;
  run: (
    caller: AgentCaller,
    input: z.output<Input>
  ) => Promise<EncargoSnapshot>;
}) =>
  defineTool({
    ...spec,
    output: encargoView,
    run: async (caller, input) => toEncargoView(await spec.run(caller, input)),
    summarize: summarizeEncargo,
  });

export const findEncargos = defineTool({
  name: "find_encargos",
  title: "Find encargos",
  description:
    "Find encargos by status, fulfillment date range and customer, latest fulfillment date first. Every filter is optional. Use get_encargo for an encargo's lines, payments and shortages.",
  input: z.object({
    status: encargoStatus.optional(),
    fulfillment_from: isoDate("Earliest fulfillment date").optional(),
    fulfillment_to: isoDate("Latest fulfillment date").optional(),
    customer: z
      .string()
      .optional()
      .describe(
        "Part of the customer's name (accents and case ignored) or phone"
      ),
  }),
  output: z.object({
    encargos: z.array(
      z.object({
        id: z.string(),
        customerName: z.string(),
        customerPhone: z.string(),
        fulfillmentDate: z.string(),
        fulfillmentChannel: z.enum(["pickup", "delivery"]),
        status: encargoStatus,
        covered: z.boolean(),
        payment: z.object({
          status: z.enum(["unpaid", "partial", "paid"]),
          totalAmount: z.string(),
          paidAmount: z.string(),
          balance: z.string(),
        }),
      })
    ),
  }),
  annotations: readOnly,
  run: async (caller, input) => {
    const rows = await caller.encargos.list({
      status: input.status,
      fulfillmentFrom: input.fulfillment_from,
      fulfillmentTo: input.fulfillment_to,
      customer: input.customer,
    });
    return {
      encargos: rows.map((row) => ({
        ...row,
        status: encargoStageOf(row),
        covered: row.preparation.covered,
        payment: {
          status: row.payment.status,
          totalAmount: centsToAmount(row.payment.totalAmount),
          paidAmount: centsToAmount(row.payment.paidAmount),
          balance: centsToAmount(row.payment.balance),
        },
      })),
    };
  },
  summarize: ({ encargos }) => {
    if (encargos.length === 0) {
      return "No encargos match.";
    }
    const noun = encargos.length === 1 ? "encargo" : "encargos";
    const rows = encargos.map(
      (row) =>
        `${row.fulfillmentDate} ${row.customerName} (${row.status}, balance ${row.payment.balance})`
    );
    return `${encargos.length} ${noun}: ${rows.join("; ")}.`;
  },
});

export const getEncargo = encargoTool({
  name: "get_encargo",
  title: "Get encargo",
  description:
    "Show an encargo in full: customer and delivery information, the current agreement's lines and revision, payments, balance and stock shortages.",
  input: z.object({ encargo_id: encargoId }),
  annotations: readOnly,
  run: async (caller, input) =>
    await caller.encargos.detail({ id: input.encargo_id }),
});

export const confirmEncargo = encargoTool({
  name: "confirm_encargo",
  title: "Confirm encargo",
  description:
    "Confirm a new encargo for a customer: there is no draft, so the encargo exists as soon as this succeeds. Confirming records the stock it requires and any shortage; stock is reserved later, when its preparation is scheduled. Ask the person to approve the details first.",
  input: z.object({
    operation_id: operationId,
    customer_name: z.string(),
    customer_phone: z.string(),
    fulfillment_date: isoDate("The agreed fulfillment date"),
    fulfillment_channel: z.enum(["pickup", "delivery"]),
    delivery_address: z
      .string()
      .optional()
      .describe("Required when fulfillment_channel is delivery"),
    delivery_details: z.string().optional(),
    notes: z.string().optional(),
    lines: z.array(encargoLine),
  }),
  annotations: idempotentWrite(false),
  run: async (caller, input) =>
    await caller.encargos.confirm({
      operationId: input.operation_id,
      customerName: input.customer_name,
      customerPhone: input.customer_phone,
      fulfillmentDate: input.fulfillment_date,
      fulfillmentChannel: input.fulfillment_channel,
      deliveryAddress: input.delivery_address,
      deliveryDetails: input.delivery_details,
      notes: input.notes,
      items: input.lines.map(toLineInput),
    }),
});

const optionalAmount = (cents: number | null) =>
  cents === null ? null : centsToAmount(cents);

export const quoteEncargoRevision = defineTool({
  name: "quote_encargo_revision",
  title: "Quote encargo revision",
  description:
    "Preview a change to an encargo's agreement without applying it: the line changes, the new total and remaining balance, and the stock shortages. Show it to the person, then apply it with revise_encargo.",
  input: revisionArgs,
  output: z.object({
    encargoId: z.string(),
    baseRevisionId: z.string(),
    changes: z.array(
      z.object({
        kind: z.enum([
          "unchanged",
          "added",
          "increased",
          "reduced",
          "cancelled",
          "replaced",
        ]),
        orderItemId: z.string().nullable(),
        productId: z.string(),
        productName: z.string(),
        quantityBefore: z.number().int().nullable(),
        quantityAfter: z.number().int().nullable(),
        unitPriceBefore: z.string().nullable(),
        unitPriceAfter: z.string().nullable(),
      })
    ),
    payment: z.object({
      previousTotal: z.string(),
      nextTotal: z.string(),
      paidAmount: z.string(),
      remainingDue: z.string(),
      excessAmount: z.string().describe("What was paid beyond the new total"),
    }),
    shortages: z.array(
      z.object({
        itemId: z.string(),
        itemName: z.string(),
        requiredQuantity: z.string(),
        shortageQuantity: z.string(),
      })
    ),
  }),
  annotations: readOnly,
  run: async (caller, input) => {
    const { quote } = await caller.encargos.quoteRevision(
      toRevisionInput(input)
    );
    return {
      encargoId: input.encargo_id,
      baseRevisionId: quote.baseRevisionId,
      changes: quote.changes.map((change) => ({
        ...change,
        unitPriceBefore: optionalAmount(change.unitPriceBefore),
        unitPriceAfter: optionalAmount(change.unitPriceAfter),
      })),
      payment: {
        previousTotal: centsToAmount(quote.payment.previousTotal),
        nextTotal: centsToAmount(quote.payment.nextTotal),
        paidAmount: centsToAmount(quote.payment.paidAmount),
        remainingDue: centsToAmount(quote.payment.remainingDue),
        excessAmount: centsToAmount(quote.payment.excessAmount),
      },
      shortages: quote.shortages,
    };
  },
  summarize: ({ changes, payment, shortages }) => {
    const changed = changes.filter((change) => change.kind !== "unchanged");
    const lines = changed.map(
      (change) => `${change.productName} ${change.kind}`
    );
    const short =
      shortages.length === 0
        ? ""
        : ` Short of ${shortages.map((item) => item.itemName).join(", ")}.`;
    return `Total ${payment.previousTotal} -> ${payment.nextTotal}, remaining due ${payment.remainingDue}. Changes: ${lines.join(", ") || "none"}.${short}`;
  },
});

export const reviseEncargo = encargoTool({
  name: "revise_encargo",
  title: "Revise encargo",
  description:
    "Apply a change to an encargo's agreement as a new revision, with the same lines you quoted with quote_encargo_revision. Fails if the encargo changed since expected_revision_id.",
  input: revisionArgs.extend({ operation_id: operationId }),
  annotations: idempotentWrite(false),
  run: async (caller, input) =>
    await caller.encargos.revise({
      ...toRevisionInput(input),
      operationId: input.operation_id,
    }),
});

export const recordEncargoPayment = encargoTool({
  name: "record_encargo_payment",
  title: "Record encargo payment",
  description:
    "Record a payment the customer made toward an encargo: an advance payment or a payment toward the balance. It goes into the open cash shift and cannot exceed the balance.",
  input: z.object({
    operation_id: operationId,
    encargo_id: encargoId,
    amount: moneyAmount,
    payment_method: z.enum(["efectivo", "tarjeta", "transferencia"]),
    collection_channel: z
      .enum(["pickup", "delivery"])
      .describe("Where it was collected: at the store or on delivery"),
    collector_name: z
      .string()
      .optional()
      .describe("Who collected it; required for delivery"),
    reference: z.string().optional().describe("Transfer or voucher reference"),
    occurred_at: z
      .string()
      .optional()
      .describe("When it was paid, as an ISO date-time; defaults to now"),
  }),
  annotations: idempotentWrite(false),
  run: async (caller, input) =>
    await caller.encargos.recordPayment({
      operationId: input.operation_id,
      encargoId: input.encargo_id,
      amount: amountToCents(input.amount),
      paymentMethod: input.payment_method,
      collectionChannel: input.collection_channel,
      collectorName: input.collector_name,
      reference: input.reference,
      occurredAt: input.occurred_at,
    }),
});

export const scheduleEncargo = encargoTool({
  name: "schedule_encargo",
  title: "Schedule encargo",
  description:
    "Schedule an encargo's preparation. This reserves the stock it requires; preparation.covered tells whether stock covers it.",
  input: z.object({
    operation_id: operationId,
    encargo_id: encargoId,
    planned_preparation_date: isoDate(
      "When it will be prepared, no later than the fulfillment date; defaults to the fulfillment date"
    ).optional(),
  }),
  annotations: idempotentWrite(false),
  run: async (caller, input) =>
    await caller.encargos.schedule({
      operationId: input.operation_id,
      encargoId: input.encargo_id,
      plannedPreparationDate: input.planned_preparation_date,
    }),
});

export const cancelUnpreparedEncargo = encargoTool({
  name: "cancel_unprepared_encargo",
  title: "Cancel unprepared encargo",
  description:
    "Cancel an encargo whose preparation has not started, releasing its reserved stock. refund_amount authorizes returning that much of what was collected; the refund itself is paid out in Alina. Ask the person for explicit approval.",
  input: z.object({
    operation_id: operationId,
    encargo_id: encargoId,
    reason: z.string().describe("Why it is cancelled"),
    refund_amount: moneyAmount.describe(
      'Amount of the collected payments to return, as a decimal string; "0" keeps everything collected'
    ),
  }),
  annotations: idempotentWrite(true),
  run: async (caller, input) =>
    await caller.encargos.cancelUnprepared({
      operationId: input.operation_id,
      encargoId: input.encargo_id,
      reason: input.reason,
      refundAmount: amountToCents(input.refund_amount),
    }),
});

/** The curated tools agents see, in the order `tools/list` returns them */
export const agentTools: readonly AgentTool[] = [
  listCategories,
  findEncargos,
  getEncargo,
  confirmEncargo,
  quoteEncargoRevision,
  reviseEncargo,
  recordEncargoPayment,
  scheduleEncargo,
  cancelUnpreparedEncargo,
];
