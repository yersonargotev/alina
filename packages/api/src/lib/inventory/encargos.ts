import { db } from "@alina/db";
import {
  encargo,
  encargoAgreementLine,
  encargoAgreementRevision,
  encargoPayment,
  encargoRequirement,
  order,
  orderItem,
  orderItemModifier,
  priceHistory,
  product,
  productStockMapping,
  stockItem,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { validateModifiersAndComputePrices } from "../../routers/orders/helpers";
import { stockBalances } from "./balance";
import { Exact, quantityString } from "./decimal";
import {
  aggregateDemand,
  compatibilityIdentity,
  type RecipeRevisionDemand,
} from "./demand";
import { type InventoryTransaction, lockStockItem } from "./operations";
import {
  beginOrderOperation,
  previousOrderOperation,
  recordOrderOperation,
} from "./order-operation";
import { currentRecipeDemand, offeringPolicy } from "./recipes";
import { lockProducts } from "./reservations";
import { type EncargoConfirmInput, invalid } from "./validation";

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
});
export const encargoPaymentEventSnapshot = z.object({
  id: z.string(),
  kind: z.literal("payment"),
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
    status: z.literal("pending"),
  }),
  handover: z.object({
    status: z.literal("pending"),
  }),
  payment: z.object({
    status: z.enum(["unpaid", "partial", "paid"]),
    totalAmount: z.number(),
    paidAmount: z.number(),
    balance: z.number(),
    events: z.array(encargoPaymentEventSnapshot),
  }),
  agreement: z.object({
    revisionId: z.string(),
    revisionNumber: z.number(),
    lines: z.array(agreementLineSnapshot),
  }),
  requirements: z.array(requirementSnapshot),
});
export type EncargoSnapshot = z.infer<typeof encargoSnapshot>;

export function paymentStatus(totalAmount: number, paidAmount: number) {
  if (paidAmount <= 0) {
    return "unpaid" as const;
  }
  if (paidAmount < totalAmount) {
    return "partial" as const;
  }
  return "paid" as const;
}

function paymentProjection(
  totalAmount: number,
  paidAmount: number,
  events: z.infer<typeof encargoPaymentEventSnapshot>[] = []
) {
  return {
    status: paymentStatus(totalAmount, paidAmount),
    totalAmount,
    paidAmount,
    balance: totalAmount - paidAmount,
    events,
  };
}

function toPaymentEvent(
  row: typeof encargoPayment.$inferSelect
): z.infer<typeof encargoPaymentEventSnapshot> {
  return encargoPaymentEventSnapshot.parse({
    id: row.id,
    kind: "payment",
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
  });
}

async function loadProducts(tx: InventoryTransaction, productIds: string[]) {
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

async function latestPriceHistoryIds(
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
    .orderBy(desc(priceHistory.recordedAt), desc(priceHistory.id));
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

async function mappingsByProduct(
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

async function futureDemand(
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
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([itemId, quantity]) => ({
      itemId,
      quantity: quantityString(quantity.toDecimalPlaces(6)),
    }));
}

async function recordRequirements(
  tx: InventoryTransaction,
  revisionId: string,
  fulfillmentDate: string,
  demand: { itemId: string; quantity: string }[]
) {
  if (!demand.length) {
    return [];
  }
  const itemIds = demand.map((row) => row.itemId).sort();
  const items: Awaited<ReturnType<typeof lockStockItem>>[] = [];
  for (const itemId of itemIds) {
    items.push(await lockStockItem(tx, itemId));
  }
  const balances = await stockBalances(tx, items, fulfillmentDate, false);
  const byId = new Map(balances.map((row) => [row.id, row]));
  const names = new Map(items.map((row) => [row.id, row.name]));
  const rows = demand.map((entry) => {
    const available = new Exact(byId.get(entry.itemId)?.availableQuantity ?? 0);
    const required = new Exact(entry.quantity);
    const uncovered = required.sub(available);
    const shortage = uncovered.gt(0) ? uncovered : new Exact(0);
    return {
      revisionId,
      itemId: entry.itemId,
      requiredQuantity: quantityString(required),
      availableQuantity: quantityString(available),
      shortageQuantity: quantityString(shortage),
      allocatedQuantity: quantityString(new Exact(0)),
    };
  });
  await tx.insert(encargoRequirement).values(rows);
  return rows.map((row) => ({
    itemId: row.itemId,
    itemName: names.get(row.itemId) ?? row.itemId,
    requiredQuantity: row.requiredQuantity,
    availableQuantity: row.availableQuantity,
    shortageQuantity: row.shortageQuantity,
    allocatedQuantity: row.allocatedQuantity,
  }));
}

function agreementTotal(lines: Array<{ quantity: number; unitPrice: number }>) {
  return lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
}

function toSnapshot(input: {
  encargo: typeof encargo.$inferSelect;
  events?: z.infer<typeof encargoPaymentEventSnapshot>[];
  lines: z.infer<typeof agreementLineSnapshot>[];
  requirements: z.infer<typeof requirementSnapshot>[];
  revisionNumber: number;
}): EncargoSnapshot {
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
    preparation: { status: input.encargo.preparationStatus },
    handover: { status: input.encargo.handoverStatus },
    payment: paymentProjection(
      agreementTotal(input.lines),
      input.encargo.paidAmount,
      input.events ?? []
    ),
    agreement: {
      revisionId: input.encargo.currentRevisionId,
      revisionNumber: input.revisionNumber,
      lines: input.lines,
    },
    requirements: input.requirements,
  });
}

export async function lockEncargo(tx: InventoryTransaction, id: string) {
  const [row] = await tx
    .select()
    .from(encargo)
    .where(eq(encargo.id, id))
    .for("update");
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Encargo no encontrado",
    });
  }
  return row;
}

export async function projectEncargoTx(
  tx: InventoryTransaction,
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
  const itemIds = requirements.map((entry) => entry.itemId);
  const items = itemIds.length
    ? await tx.select().from(stockItem).where(inArray(stockItem.id, itemIds))
    : [];
  const names = new Map(items.map((item) => [item.id, item.name]));
  return toSnapshot({
    encargo: row,
    events: payments.map(toPaymentEvent),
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
    requirements: requirements.map((entry) => ({
      itemId: entry.itemId,
      itemName: names.get(entry.itemId) ?? entry.itemId,
      requiredQuantity: entry.requiredQuantity,
      availableQuantity: entry.availableQuantity,
      shortageQuantity: entry.shortageQuantity,
      allocatedQuantity: entry.allocatedQuantity,
    })),
    revisionNumber: revision?.revisionNumber ?? 1,
  });
}

export async function projectEncargo(id: string) {
  return await db.transaction(
    async (tx) => {
      const [row] = await tx.select().from(encargo).where(eq(encargo.id, id));
      if (!row) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Encargo no encontrado",
        });
      }
      return await projectEncargoTx(tx, row);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}

export async function listEncargos() {
  return await db.transaction(
    async (tx) => {
      const rows = await tx
        .select()
        .from(encargo)
        .orderBy(desc(encargo.fulfillmentDate), desc(encargo.createdAt));
      return rows.map((row) => ({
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
        preparation: { status: row.preparationStatus },
        handover: { status: row.handoverStatus },
        payment: {
          ...paymentProjection(row.totalAmount, row.paidAmount),
          events: [],
        },
      }));
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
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

function requireCreated<T>(value: T | undefined, message: string): T {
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
  for (let index = 0; index < input.items.length; index++) {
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
  const totalAmount = input.items.reduce((sum, item, index) => {
    const unitPrice = item.agreedUnitPrice ?? itemPrices[index];
    if (unitPrice === undefined) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Error al calcular precio del ítem",
      });
    }
    return sum + unitPrice * item.quantity;
  }, 0);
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
  for (let index = 0; index < input.items.length; index++) {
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
  actorId: string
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
  const requirements = await recordRequirements(
    tx,
    input.operationId,
    input.fulfillmentDate,
    demand
  );
  const snapshot = toSnapshot({
    encargo: { ...encargoRow, totalAmount },
    lines: agreementLines.map((line) => ({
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
    requirements,
    revisionNumber: 1,
  });
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function confirmEncargo(
  input: EncargoConfirmInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await confirmEncargoTx(tx, input, actorId)
  );
}
