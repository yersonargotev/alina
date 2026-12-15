import { db } from "@alina/db";
import {
  encargo,
  encargoAgreementLine,
  encargoAgreementRevision,
  encargoDisposition,
  encargoHandoverEvent,
  encargoPayment,
  encargoRefundAuthorization,
  encargoRequirement,
  order,
  orderItem,
  orderItemModifier,
  priceHistory,
  product,
  production,
  productStockMapping,
  stockItem,
  stockLot,
  stockReservation,
} from "@alina/db/schema";
import type { EncargoRevisionSummary } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { validateModifiersAndComputePrices } from "../../routers/orders/helpers";
import type { EventRecorder } from "../realtime-events";
import { stockBalances } from "./balance";
import { Exact, quantityString } from "./decimal";
import { aggregateDemand, compatibilityIdentity } from "./demand";
import type { RecipeRevisionDemand } from "./demand";
import {
  beginOrderOperation,
  previousOrderOperation,
  recordOrderOperation,
} from "./order-operation";
import { currentRecipeDemand, offeringPolicy } from "./recipes";
import { lockProducts } from "./reservations";
import { lockStockItem } from "./stock-item";
import type { InventoryReader, InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type {
  EncargoConfirmInput,
  EncargoListInput,
  EncargoStage,
} from "./validation";

const optionSnapshot = z.object({
  modifierId: z.string().nullable(),
  name: z.string(),
  priceDelta: z.number(),
});
const agreementLineSnapshot = z.object({
  orderItemId: z.string(),
  productId: z.string(),
  productName: z.string(),
  productDescription: z.string().nullable(),
  quantity: z.number(),
  unitPrice: z.number(),
  currency: z.string(),
  catalogPriceHistoryId: z.string().nullable(),
  recipeRevisionId: z.string().nullable(),
  compatibilityIdentity: z.string().nullable(),
  options: z.array(optionSnapshot),
});
const requirementSnapshot = z.object({
  itemId: z.string(),
  itemName: z.string(),
  requiredQuantity: z.string(),
  availableQuantity: z.string(),
  shortageQuantity: z.string(),
  allocatedQuantity: z.string(),
  consumedQuantity: z.string(),
  state: z.enum(["demand", "needed", "consumed", "settled"]),
});
const reservationSnapshot = z.object({
  id: z.string(),
  orderItemId: z.string(),
  itemId: z.string(),
  itemName: z.string(),
  lotId: z.string().nullable(),
  lotLabel: z.string().nullable(),
  expiryDate: z.string().nullable(),
  quantity: z.string(),
  status: z.enum(["active", "released", "consumed", "shortage"]),
  plannedUseDate: z.string().nullable(),
});
const productionSnapshot = z.object({
  id: z.string(),
  orderItemId: z.string().nullable(),
  productId: z.string(),
  productName: z.string(),
  status: z.enum(["in_progress", "completed"]),
  outputItemId: z.string(),
  outputItemName: z.string(),
  quantity: z.string(),
  outputQuantity: z.string().nullable(),
});
export const encargoPaymentEventSnapshot = z.object({
  id: z.string(),
  kind: z.enum(["payment", "refund"]),
  amount: z.number(),
  paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]),
  occurredAt: z.coerce.date(),
  recordedAt: z.coerce.date(),
  actorId: z.string(),
  source: z.enum(["caja", "admin"]),
  cashShiftId: z.string(),
  collectionChannel: z.enum(["pickup", "delivery"]),
  collectorName: z.string().nullable(),
  collectorUserId: z.string().nullable(),
  reference: z.string().nullable(),
  authorizationId: z.string().nullable().default(null),
});
const refundAuthorizationSnapshot = z.object({
  id: z.string(),
  amount: z.number(),
  retainedAmount: z.number(),
  reason: z.string(),
  status: z.enum(["pending", "executed", "superseded"]),
  authorizedAt: z.coerce.date(),
  authorizedBy: z.string(),
  executedAt: z.coerce.date().nullable(),
  executedBy: z.string().nullable(),
  executionOperationId: z.string().nullable(),
});
const cancellationSnapshot = z.object({
  status: z.enum(["active", "cancelled"]),
  at: z.coerce.date().nullable(),
  by: z.string().nullable(),
  reason: z.string().nullable(),
});
const revisionChangeSnapshot = z.object({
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
  quantityBefore: z.number().nullable(),
  quantityAfter: z.number().nullable(),
  unitPriceBefore: z.number().nullable(),
  unitPriceAfter: z.number().nullable(),
});
export const revisionSummarySnapshot = z.object({
  baseRevisionId: z.string(),
  changes: z.array(revisionChangeSnapshot),
  payment: z.object({
    allocatedAmount: z.number(),
    excessAmount: z.number(),
    nextTotal: z.number(),
    paidAmount: z.number(),
    previousTotal: z.number(),
    remainingDue: z.number(),
    retainedAmount: z.number(),
  }),
  shortages: z.array(
    z.object({
      itemId: z.string(),
      itemName: z.string(),
      requiredQuantity: z.string(),
      shortageQuantity: z.string(),
    })
  ),
  preparedEffects: z
    .array(
      z.object({
        actualOutputQuantity: z.string(),
        affectedOutputQuantity: z.string(),
        consumedLoss: z.boolean(),
        lots: z.array(
          z.object({
            eligible: z.boolean(),
            expiryDate: z.string().nullable(),
            lotId: z.string().nullable(),
            lotLabel: z.string().nullable(),
            quantity: z.string(),
          })
        ),
        orderItemId: z.string(),
        productName: z.string(),
        productionStatus: z.enum(["in_progress", "completed", "none"]),
        remainingQuantity: z.number(),
      })
    )
    .default([]),
});
const dispositionSnapshot = z.object({
  id: z.string(),
  orderItemId: z.string(),
  productionId: z.string().nullable(),
  itemId: z.string(),
  itemName: z.string(),
  lotId: z.string().nullable(),
  lotLabel: z.string().nullable(),
  expiryDate: z.string().nullable(),
  destination: z.enum([
    "another_sale",
    "waste",
    "own_consumption",
    "consumed_loss",
  ]),
  quantity: z.string(),
  removalId: z.string().nullable(),
  actorId: z.string(),
  recordedAt: z.coerce.date(),
});
const handoverEventSnapshot = z.object({
  id: z.string(),
  kind: z.enum(["dispatch", "complete"]),
  actorId: z.string(),
  occurredAt: z.coerce.date(),
  notes: z.string().nullable(),
});
export const encargoSnapshot = z.object({
  id: z.string(),
  orderId: z.string(),
  customerName: z.string(),
  customerPhone: z.string(),
  fulfillmentDate: z.string(),
  fulfillmentChannel: z.enum(["pickup", "delivery"]),
  deliveryAddress: z.string().nullable(),
  deliveryDetails: z.string().nullable(),
  notes: z.string().nullable(),
  confirmation: z.object({
    status: z.literal("confirmed"),
    at: z.coerce.date(),
    by: z.string(),
  }),
  preparation: z.object({
    status: z.enum(["pending", "scheduled", "in_progress", "ready"]),
    scheduledAt: z.coerce.date().nullable(),
    scheduledBy: z.string().nullable(),
    plannedPreparationDate: z.string().nullable(),
    covered: z.boolean(),
  }),
  handover: z.object({
    status: z.enum(["pending", "dispatched", "completed"]),
    dispatchedAt: z.coerce.date().nullable().default(null),
    dispatchedBy: z.string().nullable().default(null),
    completedAt: z.coerce.date().nullable().default(null),
    completedBy: z.string().nullable().default(null),
    events: z.array(handoverEventSnapshot).default([]),
  }),
  payment: z.object({
    status: z.enum(["unpaid", "partial", "paid"]),
    totalAmount: z.number(),
    paidAmount: z.number(),
    collectedAmount: z.number().default(0),
    refundedAmount: z.number().default(0),
    retainedAmount: z.number().default(0),
    allocatedAmount: z.number().default(0),
    excessAmount: z.number().default(0),
    balance: z.number(),
    events: z.array(encargoPaymentEventSnapshot),
  }),
  cancellation: cancellationSnapshot.default({
    status: "active",
    at: null,
    by: null,
    reason: null,
  }),
  refundAuthorization: refundAuthorizationSnapshot.nullable().default(null),
  refundAuthorizations: z.array(refundAuthorizationSnapshot).default([]),
  agreement: z.object({
    revisionId: z.string(),
    revisionNumber: z.number(),
    previousRevisionId: z.string().nullable().default(null),
    lines: z.array(agreementLineSnapshot),
    summary: revisionSummarySnapshot.nullable().default(null),
  }),
  requirements: z.array(requirementSnapshot),
  reservations: z.array(reservationSnapshot),
  productions: z.array(productionSnapshot),
  dispositions: z.array(dispositionSnapshot).default([]),
});
export type EncargoSnapshot = z.infer<typeof encargoSnapshot>;

export function handoverConflict(row: typeof encargo.$inferSelect) {
  if (row.cancelledAt) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "El encargo está cancelado",
    });
  }
  if (row.handoverStatus === "completed") {
    throw new TRPCError({
      code: "CONFLICT",
      message: "El encargo ya fue entregado al cliente",
    });
  }
}

export function assertNotInTransit(row: typeof encargo.$inferSelect) {
  handoverConflict(row);
  if (row.handoverStatus === "dispatched") {
    throw new TRPCError({
      code: "CONFLICT",
      message: "El encargo ya fue despachado",
    });
  }
}

export function assertRevisionCurrent(
  row: typeof encargo.$inferSelect,
  expectedRevisionId: string
) {
  if (row.currentRevisionId !== expectedRevisionId) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "La cotización ya no está vigente",
    });
  }
}

export function paymentStatus(totalAmount: number, paidAmount: number) {
  if (paidAmount <= 0) {
    return "unpaid" as const;
  }
  if (paidAmount < totalAmount) {
    return "partial" as const;
  }
  return "paid" as const;
}

export function monetaryTotals(
  events: { amount: number; kind: "payment" | "refund" }[]
) {
  let collectedAmount = 0;
  let refundedAmount = 0;
  for (const event of events) {
    if (event.kind === "refund") {
      refundedAmount += event.amount;
    } else {
      collectedAmount += event.amount;
    }
  }
  return {
    collectedAmount,
    refundedAmount,
    netAmount: collectedAmount - refundedAmount,
  };
}

export function paymentProjection(
  totalAmount: number,
  events: z.infer<typeof encargoPaymentEventSnapshot>[] = [],
  cancelled = false,
  authorizedRefund = 0,
  retainedAuthorized = 0
) {
  const { collectedAmount, refundedAmount, netAmount } = monetaryTotals(events);
  const pendingRefund = Math.max(authorizedRefund - refundedAmount, 0);
  if (cancelled) {
    return {
      status: paymentStatus(totalAmount, netAmount),
      totalAmount,
      paidAmount: netAmount,
      collectedAmount,
      refundedAmount,
      retainedAmount: collectedAmount - refundedAmount - pendingRefund,
      allocatedAmount: 0,
      excessAmount: 0,
      balance: 0,
      events,
    };
  }
  const available = netAmount - pendingRefund - retainedAuthorized;
  const allocatedAmount = Math.min(Math.max(available, 0), totalAmount);
  return {
    status: paymentStatus(totalAmount, allocatedAmount),
    totalAmount,
    paidAmount: netAmount,
    collectedAmount,
    refundedAmount,
    retainedAmount: retainedAuthorized,
    allocatedAmount,
    excessAmount: Math.max(0, available - totalAmount),
    balance: totalAmount - allocatedAmount,
    events,
  };
}

function toPaymentEvent(
  row: typeof encargoPayment.$inferSelect
): z.infer<typeof encargoPaymentEventSnapshot> {
  return encargoPaymentEventSnapshot.parse({
    id: row.id,
    kind: row.kind,
    amount: row.amount,
    paymentMethod: row.paymentMethod,
    occurredAt: row.occurredAt,
    recordedAt: row.recordedAt,
    actorId: row.actorId,
    source: row.source,
    cashShiftId: row.cashShiftId,
    collectionChannel: row.collectionChannel,
    collectorName: row.collectorName,
    collectorUserId: row.collectorUserId,
    reference: row.reference,
    authorizationId: row.authorizationId,
  });
}

function toRefundAuthorization(
  row: typeof encargoRefundAuthorization.$inferSelect
): z.infer<typeof refundAuthorizationSnapshot> {
  return refundAuthorizationSnapshot.parse({
    id: row.id,
    amount: row.amount,
    retainedAmount: row.retainedAmount,
    reason: row.reason,
    status: row.status,
    authorizedAt: row.authorizedAt,
    authorizedBy: row.authorizedBy,
    executedAt: row.executedAt,
    executedBy: row.executedBy,
    executionOperationId: row.executionOperationId,
  });
}

function currentRefundAuthorization(
  rows: (typeof encargoRefundAuthorization.$inferSelect)[]
) {
  const pending = rows.find((row) => row.status === "pending");
  if (pending) {
    return pending;
  }
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row?.status === "executed") {
      return row;
    }
  }
  return null;
}

function cancellationOf(row: typeof encargo.$inferSelect) {
  if (!row.cancelledAt) {
    return {
      status: "active" as const,
      at: null,
      by: null,
      reason: null,
    };
  }
  return {
    status: "cancelled" as const,
    at: row.cancelledAt,
    by: row.cancelledBy,
    reason: row.cancellationReason,
  };
}

export async function loadProducts(
  tx: InventoryTransaction,
  productIds: string[]
) {
  const rows = await tx
    .select()
    .from(product)
    .where(inArray(product.id, productIds));
  const map = new Map(rows.map((row) => [row.id, row]));
  for (const id of productIds) {
    const target = map.get(id);
    if (!target) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Producto ${id} no encontrado`,
      });
    }
    if (!target.isAvailable) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Producto '${target.name}' no está disponible`,
      });
    }
  }
  return map;
}

export async function latestPriceHistoryIds(
  tx: InventoryTransaction,
  productIds: string[]
) {
  if (!productIds.length) {
    return new Map<string, string>();
  }
  const rows = await tx
    .select()
    .from(priceHistory)
    .where(inArray(priceHistory.productId, productIds))
    .orderBy(desc(priceHistory.recordedAt), desc(priceHistory.sequence));
  const latest = new Map<string, string>();
  for (const row of rows) {
    if (row.modifierId !== null) {
      continue;
    }
    if (!latest.has(row.productId)) {
      latest.set(row.productId, row.id);
    }
  }
  return latest;
}

export async function mappingsByProduct(
  tx: InventoryTransaction,
  productIds: string[]
) {
  if (!productIds.length) {
    return new Map<string, typeof productStockMapping.$inferSelect>();
  }
  const rows = await tx
    .select()
    .from(productStockMapping)
    .where(inArray(productStockMapping.productId, productIds));
  return new Map(rows.map((row) => [row.productId, row]));
}

export async function futureDemand(
  tx: InventoryTransaction,
  lines: EncargoConfirmInput["items"],
  products: Map<string, typeof product.$inferSelect>,
  mappings: Map<string, typeof productStockMapping.$inferSelect>
) {
  const recipeLines: {
    modifierIds: string[];
    productId: string;
    quantity: number;
  }[] = [];
  const revisions = new Map<string, RecipeRevisionDemand>();
  const totals = new Map<string, InstanceType<typeof Exact>>();
  const add = (itemId: string, quantity: InstanceType<typeof Exact>) => {
    totals.set(itemId, (totals.get(itemId) ?? new Exact(0)).add(quantity));
  };
  for (const line of lines) {
    const target = products.get(line.productId);
    if (!target) {
      continue;
    }
    const mapping = mappings.get(line.productId) ?? null;
    const policy = offeringPolicy(target.inventoryPolicy, Boolean(mapping));
    const modifierIds = (line.modifiers ?? []).map((row) => row.modifierId);
    if (policy === "recipe") {
      const demand = await currentRecipeDemand(tx, line.productId);
      if (!demand) {
        invalid(`Falta una receta publicada para '${target.name}'`);
      }
      revisions.set(line.productId, demand);
      recipeLines.push({
        productId: line.productId,
        quantity: line.quantity,
        modifierIds,
      });
      continue;
    }
    if (policy === "direct_stock") {
      if (!mapping) {
        invalid(`'${target.name}' no tiene existencias vinculadas`);
      }
      add(
        mapping.itemId,
        new Exact(line.quantity).mul(mapping.quantityPerUnit)
      );
    }
  }
  if (recipeLines.length) {
    for (const row of aggregateDemand(recipeLines, revisions)) {
      add(row.itemId, new Exact(row.quantity));
    }
  }
  return [...totals]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([itemId, quantity]) => ({
      itemId,
      quantity: quantityString(quantity.toDecimalPlaces(6)),
    }));
}

export async function previewRequirements(
  tx: InventoryTransaction,
  fulfillmentDate: string,
  demand: { itemId: string; quantity: string }[],
  extraAvailable = new Map<string, string>()
) {
  if (!demand.length) {
    return [];
  }
  const itemIds = demand.map((row) => row.itemId).toSorted();
  const items: Awaited<ReturnType<typeof lockStockItem>>[] = [];
  for (const itemId of itemIds) {
    items.push(await lockStockItem(tx, itemId));
  }
  const balances = await stockBalances(tx, items, fulfillmentDate, false);
  const byId = new Map(balances.map((row) => [row.id, row]));
  const names = new Map(items.map((row) => [row.id, row.name]));
  return demand.map((entry) => {
    const available = new Exact(
      byId.get(entry.itemId)?.availableQuantity ?? 0
    ).add(extraAvailable.get(entry.itemId) ?? 0);
    const required = new Exact(entry.quantity);
    const uncovered = required.sub(available);
    const shortage = uncovered.gt(0) ? uncovered : new Exact(0);
    return {
      itemId: entry.itemId,
      itemName: names.get(entry.itemId) ?? entry.itemId,
      requiredQuantity: quantityString(required),
      availableQuantity: quantityString(available),
      shortageQuantity: quantityString(shortage),
      allocatedQuantity: quantityString(new Exact(0)),
      consumedQuantity: quantityString(new Exact(0)),
      state: "demand" as const,
    };
  });
}

export async function recordRequirements(
  tx: InventoryTransaction,
  revisionId: string,
  fulfillmentDate: string,
  demand: { itemId: string; quantity: string }[]
) {
  const views = await previewRequirements(tx, fulfillmentDate, demand);
  if (!views.length) {
    return [];
  }
  await tx.insert(encargoRequirement).values(
    views.map((row) => ({
      revisionId,
      itemId: row.itemId,
      requiredQuantity: row.requiredQuantity,
      availableQuantity: row.availableQuantity,
      shortageQuantity: row.shortageQuantity,
      allocatedQuantity: row.allocatedQuantity,
    }))
  );
  return views;
}

export function agreementTotal(
  lines: { quantity: number; unitPrice: number }[]
) {
  return lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
}

function requirementState(input: {
  allocated: InstanceType<typeof Exact>;
  consumed: InstanceType<typeof Exact>;
  scheduled: boolean;
  shortage: InstanceType<typeof Exact>;
}): z.infer<typeof requirementSnapshot>["state"] {
  if (input.allocated.gt(0) || input.shortage.gt(0)) {
    return "needed";
  }
  if (input.consumed.gt(0)) {
    return "consumed";
  }
  if (input.scheduled) {
    return "settled";
  }
  return "demand";
}

function toHandoverEvents(
  events: (typeof encargoHandoverEvent.$inferSelect)[] | undefined
) {
  return (events ?? []).map((row) => ({
    id: row.id,
    kind: row.kind,
    actorId: row.actorId,
    occurredAt: row.occurredAt,
    notes: row.notes,
  }));
}

function toSnapshot(input: {
  authorizations?: (typeof encargoRefundAuthorization.$inferSelect)[];
  dispositions?: z.infer<typeof dispositionSnapshot>[];
  encargo: typeof encargo.$inferSelect;
  events?: z.infer<typeof encargoPaymentEventSnapshot>[];
  handoverEvents?: (typeof encargoHandoverEvent.$inferSelect)[];
  lines: z.infer<typeof agreementLineSnapshot>[];
  previousRevisionId?: string | null;
  productions: z.infer<typeof productionSnapshot>[];
  requirements: z.infer<typeof requirementSnapshot>[];
  reservations: z.infer<typeof reservationSnapshot>[];
  revisionNumber: number;
  summary?: EncargoRevisionSummary | null;
}): EncargoSnapshot {
  const covered = !input.reservations.some((row) => row.status === "shortage");
  const authorizations = (input.authorizations ?? []).map(
    toRefundAuthorization
  );
  const current = currentRefundAuthorization(input.authorizations ?? []);
  const cancelled = Boolean(input.encargo.cancelledAt);
  return encargoSnapshot.parse({
    id: input.encargo.id,
    orderId: input.encargo.orderId,
    customerName: input.encargo.customerName,
    customerPhone: input.encargo.customerPhone,
    fulfillmentDate: input.encargo.fulfillmentDate,
    fulfillmentChannel: input.encargo.fulfillmentChannel,
    deliveryAddress: input.encargo.deliveryAddress,
    deliveryDetails: input.encargo.deliveryDetails,
    notes: input.encargo.notes,
    confirmation: {
      status: "confirmed",
      at: input.encargo.confirmedAt,
      by: input.encargo.confirmedBy,
    },
    preparation: {
      status: input.encargo.preparationStatus,
      scheduledAt: input.encargo.scheduledAt,
      scheduledBy: input.encargo.scheduledBy,
      plannedPreparationDate: input.encargo.plannedPreparationDate,
      covered,
    },
    handover: {
      status: input.encargo.handoverStatus,
      dispatchedAt: input.encargo.dispatchedAt,
      dispatchedBy: input.encargo.dispatchedBy,
      completedAt: input.encargo.completedAt,
      completedBy: input.encargo.completedBy,
      events: toHandoverEvents(input.handoverEvents),
    },
    payment: paymentProjection(
      agreementTotal(input.lines),
      input.events ?? [],
      cancelled,
      current?.status === "pending" ? current.amount : 0,
      cancelled ? 0 : (current?.retainedAmount ?? 0)
    ),
    cancellation: cancellationOf(input.encargo),
    refundAuthorization: current ? toRefundAuthorization(current) : null,
    refundAuthorizations: authorizations,
    agreement: {
      revisionId: input.encargo.currentRevisionId,
      revisionNumber: input.revisionNumber,
      previousRevisionId: input.previousRevisionId ?? null,
      lines: input.lines,
      summary: input.summary ?? null,
    },
    requirements: input.requirements,
    reservations: input.reservations,
    productions: input.productions,
    dispositions: input.dispositions ?? [],
  });
}

function sumByItem(
  rows: { itemId: string; quantity: string; status: string }[],
  status: string
) {
  const totals = new Map<string, InstanceType<typeof Exact>>();
  for (const row of rows) {
    if (row.status !== status) {
      continue;
    }
    totals.set(
      row.itemId,
      (totals.get(row.itemId) ?? new Exact(0)).add(row.quantity)
    );
  }
  return totals;
}

async function loadEncargoReservations(tx: InventoryReader, orderId: string) {
  const rows = await tx
    .select({
      id: stockReservation.id,
      orderItemId: stockReservation.orderItemId,
      itemId: stockReservation.itemId,
      lotId: stockReservation.lotId,
      quantity: stockReservation.quantity,
      status: stockReservation.status,
      plannedUseDate: stockReservation.plannedUseDate,
      lotLabel: stockLot.label,
      expiryDate: stockLot.expiryDate,
    })
    .from(stockReservation)
    .innerJoin(orderItem, eq(orderItem.id, stockReservation.orderItemId))
    .leftJoin(stockLot, eq(stockLot.id, stockReservation.lotId))
    .where(eq(orderItem.orderId, orderId));
  const itemIds = [...new Set(rows.map((row) => row.itemId))];
  const items = itemIds.length
    ? await tx.select().from(stockItem).where(inArray(stockItem.id, itemIds))
    : [];
  const names = new Map(items.map((item) => [item.id, item.name]));
  return rows.map((row) => ({
    id: row.id,
    orderItemId: row.orderItemId,
    itemId: row.itemId,
    itemName: names.get(row.itemId) ?? row.itemId,
    lotId: row.lotId,
    lotLabel: row.lotLabel ?? null,
    expiryDate: row.expiryDate ?? null,
    quantity: row.quantity,
    status: row.status,
    plannedUseDate: row.plannedUseDate,
  }));
}

async function mapProductionRows(
  tx: InventoryReader,
  rows: (typeof production.$inferSelect)[]
) {
  const productIds = [...new Set(rows.map((row) => row.productId))];
  const outputIds = [...new Set(rows.map((row) => row.outputItemId))];
  const offerings = productIds.length
    ? await tx.select().from(product).where(inArray(product.id, productIds))
    : [];
  const outputs = outputIds.length
    ? await tx.select().from(stockItem).where(inArray(stockItem.id, outputIds))
    : [];
  const productNames = new Map(offerings.map((row) => [row.id, row.name]));
  const outputNames = new Map(outputs.map((row) => [row.id, row.name]));
  return rows.map((row) => ({
    id: row.id,
    orderItemId: row.assignedOrderItemId,
    productId: row.productId,
    productName: productNames.get(row.productId) ?? row.productId,
    status: row.status,
    outputItemId: row.outputItemId,
    outputItemName: outputNames.get(row.outputItemId) ?? row.outputItemId,
    quantity: row.quantity,
    outputQuantity: row.outputQuantity,
  }));
}

async function loadEncargoProductions(
  tx: InventoryReader,
  orderItemIds: string[]
) {
  if (!orderItemIds.length) {
    return [];
  }
  const rows = await tx
    .select()
    .from(production)
    .where(inArray(production.assignedOrderItemId, orderItemIds));
  return await mapProductionRows(tx, rows);
}

export async function projectEncargoTx(
  tx: InventoryReader,
  row: typeof encargo.$inferSelect
) {
  const lines = await tx
    .select()
    .from(encargoAgreementLine)
    .where(eq(encargoAgreementLine.revisionId, row.currentRevisionId));
  const [revision] = await tx
    .select()
    .from(encargoAgreementRevision)
    .where(eq(encargoAgreementRevision.id, row.currentRevisionId));
  const requirements = await tx
    .select()
    .from(encargoRequirement)
    .where(eq(encargoRequirement.revisionId, row.currentRevisionId));
  const payments = await tx
    .select()
    .from(encargoPayment)
    .where(eq(encargoPayment.encargoId, row.id))
    .orderBy(asc(encargoPayment.occurredAt), asc(encargoPayment.recordedAt));
  const authorizations = await tx
    .select()
    .from(encargoRefundAuthorization)
    .where(eq(encargoRefundAuthorization.encargoId, row.id))
    .orderBy(
      asc(encargoRefundAuthorization.authorizedAt),
      asc(encargoRefundAuthorization.sequence)
    );
  const handoverEvents = await tx
    .select()
    .from(encargoHandoverEvent)
    .where(eq(encargoHandoverEvent.encargoId, row.id))
    .orderBy(
      asc(encargoHandoverEvent.occurredAt),
      asc(encargoHandoverEvent.sequence)
    );
  const reservations = await loadEncargoReservations(tx, row.orderId);
  const orderItems = await tx
    .select({ id: orderItem.id })
    .from(orderItem)
    .where(eq(orderItem.orderId, row.orderId));
  const productions = await loadEncargoProductions(
    tx,
    orderItems.map((item) => item.id)
  );
  const dispositionRows = await tx
    .select({
      id: encargoDisposition.id,
      orderItemId: encargoDisposition.orderItemId,
      productionId: encargoDisposition.productionId,
      itemId: encargoDisposition.itemId,
      lotId: encargoDisposition.lotId,
      destination: encargoDisposition.destination,
      quantity: encargoDisposition.quantity,
      removalId: encargoDisposition.removalId,
      actorId: encargoDisposition.actorId,
      recordedAt: encargoDisposition.recordedAt,
      itemName: stockItem.name,
      lotLabel: stockLot.label,
      expiryDate: stockLot.expiryDate,
    })
    .from(encargoDisposition)
    .innerJoin(stockItem, eq(stockItem.id, encargoDisposition.itemId))
    .leftJoin(stockLot, eq(stockLot.id, encargoDisposition.lotId))
    .where(eq(encargoDisposition.encargoId, row.id))
    .orderBy(
      asc(encargoDisposition.recordedAt),
      asc(encargoDisposition.sequence)
    );
  const extraProductionIds = dispositionRows
    .map((entry) => entry.productionId)
    .filter((id): id is string => Boolean(id))
    .filter((id) => !productions.some((known) => known.id === id));
  if (extraProductionIds.length) {
    const extra = await tx
      .select()
      .from(production)
      .where(inArray(production.id, extraProductionIds));
    const mapped = await mapProductionRows(tx, extra);
    for (const entry of mapped) {
      if (!productions.some((known) => known.id === entry.id)) {
        productions.push(entry);
      }
    }
  }
  const dispositions = dispositionRows.map((entry) => ({
    id: entry.id,
    orderItemId: entry.orderItemId,
    productionId: entry.productionId,
    itemId: entry.itemId,
    itemName: entry.itemName,
    lotId: entry.lotId,
    lotLabel: entry.lotLabel ?? null,
    expiryDate: entry.expiryDate ?? null,
    destination: entry.destination,
    quantity: entry.quantity,
    removalId: entry.removalId,
    actorId: entry.actorId,
    recordedAt: entry.recordedAt,
  }));
  const itemIds = [
    ...new Set([
      ...requirements.map((entry) => entry.itemId),
      ...reservations.map((entry) => entry.itemId),
    ]),
  ];
  const items = itemIds.length
    ? await tx.select().from(stockItem).where(inArray(stockItem.id, itemIds))
    : [];
  const names = new Map(items.map((item) => [item.id, item.name]));
  const allocated = sumByItem(reservations, "active");
  const shortage = sumByItem(reservations, "shortage");
  const consumed = sumByItem(reservations, "consumed");
  const scheduled = row.preparationStatus !== "pending";
  const requirementViews = requirements.map((entry) => {
    const consumedQty = consumed.get(entry.itemId) ?? new Exact(0);
    if (!scheduled) {
      return {
        itemId: entry.itemId,
        itemName: names.get(entry.itemId) ?? entry.itemId,
        requiredQuantity: entry.requiredQuantity,
        availableQuantity: entry.availableQuantity,
        shortageQuantity: entry.shortageQuantity,
        allocatedQuantity: entry.allocatedQuantity,
        consumedQuantity: quantityString(consumedQty),
        state: "demand" as const,
      };
    }
    const allocatedQty = allocated.get(entry.itemId) ?? new Exact(0);
    const shortageQty = shortage.get(entry.itemId) ?? new Exact(0);
    return {
      itemId: entry.itemId,
      itemName: names.get(entry.itemId) ?? entry.itemId,
      requiredQuantity: entry.requiredQuantity,
      availableQuantity: entry.availableQuantity,
      shortageQuantity: quantityString(shortageQty),
      allocatedQuantity: quantityString(allocatedQty),
      consumedQuantity: quantityString(consumedQty),
      state: requirementState({
        allocated: allocatedQty,
        consumed: consumedQty,
        scheduled,
        shortage: shortageQty,
      }),
    };
  });
  const known = new Set(requirementViews.map((entry) => entry.itemId));
  for (const reservation of reservations) {
    if (known.has(reservation.itemId) || reservation.status === "released") {
      continue;
    }
    const allocatedQty = allocated.get(reservation.itemId) ?? new Exact(0);
    const shortageQty = shortage.get(reservation.itemId) ?? new Exact(0);
    const consumedQty = consumed.get(reservation.itemId) ?? new Exact(0);
    if (allocatedQty.lte(0) && shortageQty.lte(0) && consumedQty.lte(0)) {
      continue;
    }
    known.add(reservation.itemId);
    requirementViews.push({
      itemId: reservation.itemId,
      itemName: reservation.itemName,
      requiredQuantity: quantityString(allocatedQty.add(shortageQty)),
      availableQuantity: quantityString(allocatedQty),
      shortageQuantity: quantityString(shortageQty),
      allocatedQuantity: quantityString(allocatedQty),
      consumedQuantity: quantityString(consumedQty),
      state: requirementState({
        allocated: allocatedQty,
        consumed: consumedQty,
        scheduled,
        shortage: shortageQty,
      }),
    });
  }
  return toSnapshot({
    authorizations,
    encargo: row,
    events: payments.map(toPaymentEvent),
    handoverEvents,
    lines: lines.map((line) => ({
      orderItemId: line.orderItemId,
      productId: line.productId,
      productName: line.productName,
      productDescription: line.productDescription,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      currency: line.currency,
      catalogPriceHistoryId: line.catalogPriceHistoryId,
      recipeRevisionId: line.recipeRevisionId,
      compatibilityIdentity: line.compatibilityIdentity,
      options: line.options,
    })),
    requirements: requirementViews,
    reservations,
    productions,
    dispositions,
    revisionNumber: revision?.revisionNumber ?? 1,
    previousRevisionId: revision?.baseRevisionId ?? null,
    summary: revision?.summary ?? null,
  });
}

export async function lockEncargo(tx: InventoryTransaction, id: string) {
  const [row] = await tx.select().from(encargo).where(eq(encargo.id, id));
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Encargo no encontrado",
    });
  }
  return row;
}

export async function projectEncargo(id: string) {
  const [row] = await db.select().from(encargo).where(eq(encargo.id, id));
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Encargo no encontrado",
    });
  }
  return await projectEncargoTx(db, row);
}

/** The stage `stageCondition` selects, read from a projected encargo */
export function encargoStageOf(row: {
  cancellation: { status: "active" | "cancelled" };
  handover: { status: "pending" | "dispatched" | "completed" };
  preparation: { status: "pending" | "scheduled" | "in_progress" | "ready" };
}): EncargoStage {
  if (row.cancellation.status === "cancelled") {
    return "cancelled";
  }
  if (row.handover.status !== "pending") {
    return row.handover.status;
  }
  return row.preparation.status;
}

function stageCondition(stage: EncargoStage): SQL | undefined {
  if (stage === "cancelled") {
    return isNotNull(encargo.cancelledAt);
  }
  if (stage === "completed" || stage === "dispatched") {
    return and(isNull(encargo.cancelledAt), eq(encargo.handoverStatus, stage));
  }
  return and(
    isNull(encargo.cancelledAt),
    eq(encargo.handoverStatus, "pending"),
    eq(encargo.preparationStatus, stage)
  );
}

const searchable = (value: string) =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();

export async function listEncargos(filters: EncargoListInput = {}) {
  const { status, fulfillmentFrom, fulfillmentTo } = filters;
  const customer = searchable(filters.customer ?? "");
  const matched = await db
    .select()
    .from(encargo)
    .where(
      and(
        status ? stageCondition(status) : undefined,
        fulfillmentFrom
          ? gte(encargo.fulfillmentDate, fulfillmentFrom)
          : undefined,
        fulfillmentTo ? lte(encargo.fulfillmentDate, fulfillmentTo) : undefined
      )
    )
    .orderBy(desc(encargo.fulfillmentDate), desc(encargo.createdAt));
  const rows = customer
    ? matched.filter(
        (row) =>
          searchable(row.customerName).includes(customer) ||
          row.customerPhone.includes(customer)
      )
    : matched;
  const orderIds = rows.map((row) => row.orderId);
  const encargoIds = rows.map((row) => row.id);
  const shortageByOrder = new Set<string>();
  if (orderIds.length) {
    const open = await db
      .select({
        orderId: orderItem.orderId,
        status: stockReservation.status,
      })
      .from(stockReservation)
      .innerJoin(orderItem, eq(orderItem.id, stockReservation.orderItemId))
      .where(inArray(orderItem.orderId, orderIds));
    for (const row of open) {
      if (row.status === "shortage") {
        shortageByOrder.add(row.orderId);
      }
    }
  }
  const events = encargoIds.length
    ? await db
        .select()
        .from(encargoPayment)
        .where(inArray(encargoPayment.encargoId, encargoIds))
    : [];
  const authorizations = encargoIds.length
    ? await db
        .select()
        .from(encargoRefundAuthorization)
        .where(inArray(encargoRefundAuthorization.encargoId, encargoIds))
    : [];
  const eventsByEncargo = new Map<
    string,
    z.infer<typeof encargoPaymentEventSnapshot>[]
  >();
  for (const event of events) {
    const list = eventsByEncargo.get(event.encargoId) ?? [];
    list.push(toPaymentEvent(event));
    eventsByEncargo.set(event.encargoId, list);
  }
  const authByEncargo = new Map<
    string,
    (typeof encargoRefundAuthorization.$inferSelect)[]
  >();
  for (const row of authorizations) {
    const list = authByEncargo.get(row.encargoId) ?? [];
    list.push(row);
    authByEncargo.set(row.encargoId, list);
  }
  return rows.map((row) => {
    const current = currentRefundAuthorization(authByEncargo.get(row.id) ?? []);
    return {
      id: row.id,
      orderId: row.orderId,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      fulfillmentDate: row.fulfillmentDate,
      fulfillmentChannel: row.fulfillmentChannel,
      confirmation: {
        status: "confirmed" as const,
        at: row.confirmedAt,
      },
      preparation: {
        status: row.preparationStatus,
        covered: !shortageByOrder.has(row.orderId),
      },
      handover: {
        status: row.handoverStatus,
        dispatchedAt: row.dispatchedAt,
        dispatchedBy: row.dispatchedBy,
        completedAt: row.completedAt,
        completedBy: row.completedBy,
        events: [],
      },
      cancellation: cancellationOf(row),
      refundAuthorization: current ? toRefundAuthorization(current) : null,
      payment: {
        ...paymentProjection(
          row.totalAmount,
          eventsByEncargo.get(row.id) ?? [],
          Boolean(row.cancelledAt),
          current?.status === "pending" ? current.amount : 0,
          row.cancelledAt ? 0 : (current?.retainedAmount ?? 0)
        ),
        events: [],
      },
    };
  });
}

export const encargoDemandInput = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((range) => !(range.from && range.to && range.from > range.to), {
    message: "La fecha inicial no puede ser posterior a la final",
  });

const sumInto = (
  totals: Map<string, InstanceType<typeof Exact>>,
  key: string,
  quantity: string | number
) => {
  totals.set(key, (totals.get(key) ?? new Exact(0)).add(quantity));
};

// What open encargos (not cancelled, not handed over) still ask for: their
// products and the stock items their requirements need. Pending demand is
// what neither consumption nor a reservation covers yet; the shortage is the
// part of it the item's available stock cannot cover today.
export async function encargoDemand(range: z.infer<typeof encargoDemandInput>) {
  const rows = await db
    .select()
    .from(encargo)
    .where(
      and(
        isNull(encargo.cancelledAt),
        ne(encargo.handoverStatus, "completed"),
        range.from ? gte(encargo.fulfillmentDate, range.from) : undefined,
        range.to ? lte(encargo.fulfillmentDate, range.to) : undefined
      )
    )
    .orderBy(asc(encargo.fulfillmentDate), asc(encargo.createdAt));
  const snapshots = [];
  for (const row of rows) {
    snapshots.push(await projectEncargoTx(db, row));
  }
  const productNames = new Map<string, string>();
  const productTotals = new Map<string, InstanceType<typeof Exact>>();
  const itemNames = new Map<string, string>();
  const required = new Map<string, InstanceType<typeof Exact>>();
  const consumed = new Map<string, InstanceType<typeof Exact>>();
  const reserved = new Map<string, InstanceType<typeof Exact>>();
  for (const snapshot of snapshots) {
    for (const line of snapshot.agreement.lines) {
      productNames.set(line.productId, line.productName);
      sumInto(productTotals, line.productId, line.quantity);
    }
    for (const requirement of snapshot.requirements) {
      itemNames.set(requirement.itemId, requirement.itemName);
      sumInto(required, requirement.itemId, requirement.requiredQuantity);
      sumInto(consumed, requirement.itemId, requirement.consumedQuantity);
      sumInto(reserved, requirement.itemId, requirement.allocatedQuantity);
    }
  }
  const itemIds = [...required.keys()];
  const items = itemIds.length
    ? await db.select().from(stockItem).where(inArray(stockItem.id, itemIds))
    : [];
  const balances = new Map(
    (await stockBalances(db, items, undefined, false)).map((row) => [
      row.id,
      row,
    ])
  );
  const zero = new Exact(0);
  return {
    encargos: snapshots.map((snapshot) => ({
      id: snapshot.id,
      customerName: snapshot.customerName,
      fulfillmentDate: snapshot.fulfillmentDate,
      preparationStatus: snapshot.preparation.status,
    })),
    products: [...productTotals]
      .map(([productId, quantity]) => ({
        productId,
        productName: productNames.get(productId) ?? productId,
        quantity: quantity.toNumber(),
      }))
      .toSorted((left, right) =>
        left.productName.localeCompare(right.productName)
      ),
    items: itemIds
      .map((itemId) => {
        const balance = balances.get(itemId);
        const requiredQty = required.get(itemId) ?? zero;
        const consumedQty = consumed.get(itemId) ?? zero;
        const reservedQty = reserved.get(itemId) ?? zero;
        const pendingQty = Exact.max(
          requiredQty.sub(consumedQty).sub(reservedQty),
          zero
        );
        const availableQty = Exact.max(
          new Exact(balance?.availableQuantity ?? 0),
          zero
        );
        return {
          itemId,
          itemName: itemNames.get(itemId) ?? itemId,
          unit: balance?.canonicalUnit ?? ("unit" as const),
          requiredQuantity: quantityString(requiredQty),
          consumedQuantity: quantityString(consumedQty),
          reservedQuantity: quantityString(reservedQty),
          pendingQuantity: quantityString(pendingQty),
          availableQuantity: quantityString(availableQty),
          shortageQuantity: quantityString(
            Exact.max(pendingQty.sub(availableQty), zero)
          ),
        };
      })
      .toSorted((left, right) => left.itemName.localeCompare(right.itemName)),
  };
}

type ModifierLookup = Map<
  string,
  { id: string; name: string; priceDelta: number }
>;
interface AgreementLineInsert {
  catalogPriceHistoryId: string | null;
  compatibilityIdentity: string;
  currency: string;
  options: z.infer<typeof optionSnapshot>[];
  orderItemId: string;
  productDescription: string | null;
  productId: string;
  productName: string;
  quantity: number;
  recipeRevisionId: string | null;
  revisionId: string;
  unitPrice: number;
}

export function requireCreated<T>(value: T | undefined, message: string): T {
  if (!value) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message,
    });
  }
  return value;
}

async function insertEncargoOrder(
  tx: InventoryTransaction,
  input: EncargoConfirmInput,
  actorId: string,
  productMap: Map<string, typeof product.$inferSelect>,
  itemPrices: number[],
  modifierMap: ModifierLookup
) {
  const [createdOrder] = await tx
    .insert(order)
    .values({
      tableId: null,
      kind: "encargo",
      waitressId: actorId,
      notes: input.notes,
      totalAmount: 0,
      status: "pending",
    })
    .returning();
  const orderRow = requireCreated(createdOrder, "Error al crear el encargo");
  const itemValues = input.items.map((item, index) => {
    const target = productMap.get(item.productId);
    const catalogPrice = itemPrices[index];
    if (!(target && catalogPrice !== undefined)) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Error al calcular precio del ítem",
      });
    }
    return {
      orderId: orderRow.id,
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.agreedUnitPrice ?? catalogPrice,
      productName: target.name,
      productDescription: target.description,
      notes: item.notes,
      fulfillmentMode: target.fulfillmentMode,
      preparationStatus: "pending" as const,
      deliveryStatus: "pending" as const,
    };
  });
  const orderItems = await tx.insert(orderItem).values(itemValues).returning();
  if (orderItems.length !== input.items.length) {
    throw new Error("Order item insert count mismatch");
  }
  const modifierInserts: {
    modifierId: string;
    name: string;
    orderItemId: string;
    priceDelta: number;
  }[] = [];
  for (let index = 0; index < input.items.length; index += 1) {
    const item = input.items[index];
    const created = orderItems[index];
    if (!(item && created)) {
      throw new Error("Order item insert count mismatch");
    }
    for (const selected of item.modifiers ?? []) {
      const modifier = modifierMap.get(selected.modifierId);
      if (modifier) {
        modifierInserts.push({
          orderItemId: created.id,
          modifierId: modifier.id,
          name: modifier.name,
          priceDelta: modifier.priceDelta,
        });
      }
    }
  }
  if (modifierInserts.length) {
    await tx.insert(orderItemModifier).values(modifierInserts);
  }
  let totalAmount = 0;
  for (const [index, item] of input.items.entries()) {
    const unitPrice = item.agreedUnitPrice ?? itemPrices[index];
    if (unitPrice === undefined) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Error al calcular precio del ítem",
      });
    }
    totalAmount += unitPrice * item.quantity;
  }
  await tx.update(order).set({ totalAmount }).where(eq(order.id, orderRow.id));
  return { orderItems, totalAmount, orderId: orderRow.id };
}

async function buildAgreementLines(
  tx: InventoryTransaction,
  input: EncargoConfirmInput,
  orderItems: (typeof orderItem.$inferSelect)[],
  productMap: Map<string, typeof product.$inferSelect>,
  mappings: Map<string, typeof productStockMapping.$inferSelect>,
  catalogRevisions: Map<string, string>,
  modifierMap: ModifierLookup
): Promise<AgreementLineInsert[]> {
  const agreementLines: AgreementLineInsert[] = [];
  for (let index = 0; index < input.items.length; index += 1) {
    const item = input.items[index];
    const created = orderItems[index];
    const target = item ? productMap.get(item.productId) : undefined;
    if (!(item && created && target)) {
      throw new Error("Agreement line insert count mismatch");
    }
    const mapping = mappings.get(item.productId) ?? null;
    const policy = offeringPolicy(target.inventoryPolicy, Boolean(mapping));
    const modifierIds = (item.modifiers ?? []).map((row) => row.modifierId);
    const recipeDemand =
      policy === "recipe"
        ? await currentRecipeDemand(tx, item.productId)
        : null;
    const options = (item.modifiers ?? []).flatMap((selected) => {
      const modifier = modifierMap.get(selected.modifierId);
      if (!modifier) {
        return [];
      }
      return [
        {
          modifierId: modifier.id,
          name: modifier.name,
          priceDelta: modifier.priceDelta,
        },
      ];
    });
    agreementLines.push({
      revisionId: input.operationId,
      orderItemId: created.id,
      productId: item.productId,
      productName: target.name,
      productDescription: target.description,
      quantity: item.quantity,
      unitPrice: created.unitPrice,
      currency: created.currency,
      catalogPriceHistoryId: catalogRevisions.get(item.productId) ?? null,
      recipeRevisionId: recipeDemand?.revisionId ?? null,
      compatibilityIdentity: compatibilityIdentity(item.productId, modifierIds),
      options,
    });
  }
  return agreementLines;
}

async function confirmEncargoTx(
  tx: InventoryTransaction,
  input: EncargoConfirmInput,
  actorId: string,
  realtime: EventRecorder
) {
  const retry = await beginOrderOperation(tx, input.operationId, input);
  if (retry) {
    return encargoSnapshot.parse(retry);
  }
  const productIds = input.items.map((item) => item.productId);
  const currentProducts = await lockProducts(tx, productIds);
  if (currentProducts.some((row) => !row.isAvailable)) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Producto deshabilitado",
    });
  }
  const productMap = await loadProducts(tx, productIds);
  const { itemPrices, modifierMap } = await validateModifiersAndComputePrices(
    input.items,
    productMap,
    tx
  );
  const mappings = await mappingsByProduct(tx, productIds);
  const catalogRevisions = await latestPriceHistoryIds(tx, productIds);
  const demand = await futureDemand(tx, input.items, productMap, mappings);
  const created = await insertEncargoOrder(
    tx,
    input,
    actorId,
    productMap,
    itemPrices,
    modifierMap
  );
  realtime.order({
    type: "order.created",
    orderId: created.orderId,
    waitressId: actorId,
  });
  const agreementLines = await buildAgreementLines(
    tx,
    input,
    created.orderItems,
    productMap,
    mappings,
    catalogRevisions,
    modifierMap
  );
  const totalAmount = agreementLines.reduce(
    (sum, line) => sum + line.unitPrice * line.quantity,
    0
  );
  await tx
    .update(order)
    .set({ totalAmount })
    .where(eq(order.id, created.orderId));
  const [createdEncargo] = await tx
    .insert(encargo)
    .values({
      orderId: created.orderId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      fulfillmentDate: input.fulfillmentDate,
      fulfillmentChannel: input.fulfillmentChannel,
      deliveryAddress: input.deliveryAddress ?? null,
      deliveryDetails: input.deliveryDetails ?? null,
      notes: input.notes ?? null,
      totalAmount,
      paidAmount: 0,
      currentRevisionId: input.operationId,
      confirmedBy: actorId,
    })
    .returning();
  const encargoRow = requireCreated(
    createdEncargo,
    "Error al registrar el encargo"
  );
  await tx.insert(encargoAgreementRevision).values({
    id: input.operationId,
    encargoId: encargoRow.id,
    revisionNumber: 1,
    payload: JSON.stringify(input),
    totalAmount,
    actorId,
  });
  await tx.insert(encargoAgreementLine).values(agreementLines);
  await recordRequirements(
    tx,
    input.operationId,
    input.fulfillmentDate,
    demand
  );
  const snapshot = await projectEncargoTx(tx, { ...encargoRow, totalAmount });
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function confirmEncargo(
  input: EncargoConfirmInput,
  actorId: string,
  realtime: EventRecorder
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await confirmEncargoTx(tx, input, actorId, realtime)
  );
}
