import { db } from "@alina/db";
import {
  encargo,
  encargoAgreementLine,
  encargoHandoverEvent,
  encargoPayment,
  encargoRefundAuthorization,
  order,
  orderItem,
  product,
  production,
  productStockMapping,
  recipe,
  stockItem,
  stockLot,
  stockMovement,
  stockReservation,
} from "@alina/db/schema";
import { businessDate } from "@alina/db/store-time";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { projectBalances } from "./balance";
import { Exact, signedCostString, signedQuantityString } from "./decimal";
import { aggregateDemand } from "./demand";
import type { RecipeRevisionDemand } from "./demand";
import { estimateMaterials } from "./estimate";
import type { MaterialEstimate } from "./estimate";
import { loadRevisionDemand } from "./recipes";
import {
  addMovementToBucket,
  bogotaPeriodBounds,
  classifyMovementReason,
  emptyBucket,
  historicalMaterialMargin,
  inventoryReportInput,
} from "./report-math";
import type {
  InventoryReportInput,
  MovementBucketName,
  ReportBucket,
} from "./report-math";
import type { InventoryReader } from "./stock-item";

const CURRENT_ESTIMATE_DISCLAIMER =
  "Estimación con la receta y los costos actuales. No es el margen histórico de materiales ni la utilidad total del negocio.";
const REPORT_DISCLAIMER =
  "El margen sobre materiales no incluye mano de obra, arriendo ni gastos de operación. Los cobros, devoluciones y retenciones son eventos de caja, no ventas de producto.";

export interface UsageRow {
  canonicalUnit: "g" | "ml" | "unit";
  conversionOutputs: ReportBucket;
  conversionSources: ReportBucket;
  itemId: string;
  itemName: string;
  observedUsage: ReportBucket;
  opening: ReportBucket;
  ownConsumption: ReportBucket;
  productionInputs: ReportBucket;
  productionOutputs: ReportBucket;
  receipts: ReportBucket;
  remaining: ReportBucket;
  returnsAndCorrections: ReportBucket;
  sales: ReportBucket;
  theoreticalUse: ReportBucket;
  unexplainedVariance: ReportBucket;
  usageVariance: ReportBucket;
  waste: ReportBucket;
}

export interface HistoricalMarginLine {
  agreedSaleAmount: string;
  agreementRevisionId: string | null;
  completedAt: Date | null;
  conversionId: string | null;
  encargoId: string | null;
  fulfillmentOccurredAt: Date;
  itemId: string;
  itemName: string;
  lotId: string | null;
  marginOverMaterials: string | null;
  modifiersIncludedOnce: true;
  orderId: string | null;
  orderItemId: string | null;
  postedMaterialCost: string | null;
  productionId: string | null;
  purpose: "margen_historico_materiales";
  quantity: string;
  saleMovementId: string;
  status: "complete" | "incomplete";
  unitPrice: number | null;
}

export interface CurrentEstimateRow {
  currentCatalogPrice: number;
  currentSellingAmount: number;
  disclaimer: string;
  estimate: MaterialEstimate | null;
  productId: string;
  productName: string;
  purpose: "estimacion_actual_receta";
  recipeRevisionId: string | null;
  soldQuantity: number;
}

export interface MonetaryEventRow {
  amount: number;
  cashShiftId: string | null;
  encargoId: string;
  id: string;
  isProductSale: false;
  kind: "collection" | "refund" | "retention";
  occurredAt: Date;
  purpose: "evento_de_caja";
  referenceId: string | null;
}

export interface FulfillmentEventRow {
  encargoId: string;
  id: string;
  isProductSale: boolean;
  kind: "dispatch" | "complete";
  occurredAt: Date;
  purpose: "cumplimiento";
}

export interface InventoryReport {
  asOf: string;
  currentEstimates: CurrentEstimateRow[];
  disclaimer: string;
  fulfillmentEvents: FulfillmentEventRow[];
  historicalMargins: HistoricalMarginLine[];
  monetaryEvents: MonetaryEventRow[];
  period: { dateFrom: string; dateTo: string };
  usage: UsageRow[];
}

type MovementRow = typeof stockMovement.$inferSelect;

interface ItemAccumulator {
  conversionOutputs: ReportBucket;
  conversionSources: ReportBucket;
  item: typeof stockItem.$inferSelect;
  observedUsage: ReportBucket;
  opening: ReportBucket;
  ownConsumption: ReportBucket;
  productionInputs: ReportBucket;
  productionOutputs: ReportBucket;
  receipts: ReportBucket;
  remaining: ReportBucket;
  returnsAndCorrections: ReportBucket;
  sales: ReportBucket;
  theoreticalUse: ReportBucket;
  unexplainedVariance: ReportBucket;
  usageVariance: ReportBucket;
  waste: ReportBucket;
}

function startAccumulator(
  item: typeof stockItem.$inferSelect
): ItemAccumulator {
  return {
    conversionOutputs: emptyBucket(),
    conversionSources: emptyBucket(),
    item,
    observedUsage: emptyBucket(),
    opening: emptyBucket(),
    ownConsumption: emptyBucket(),
    productionInputs: emptyBucket(),
    productionOutputs: emptyBucket(),
    receipts: emptyBucket(),
    remaining: emptyBucket(),
    returnsAndCorrections: emptyBucket(),
    sales: emptyBucket(),
    theoreticalUse: emptyBucket(),
    unexplainedVariance: emptyBucket(),
    usageVariance: emptyBucket(),
    waste: emptyBucket(),
  };
}

function bucketOf(
  acc: ItemAccumulator,
  name: MovementBucketName
): ReportBucket {
  return acc[name];
}

function setBucket(
  acc: ItemAccumulator,
  name: MovementBucketName,
  bucket: ReportBucket
) {
  acc[name] = bucket;
}

function applyMovement(
  acc: ItemAccumulator,
  movement: MovementRow,
  opening: boolean
) {
  if (opening) {
    acc.opening = addMovementToBucket(acc.opening, movement);
    return;
  }
  const name = classifyMovementReason(movement.reason);
  if (!name) {
    return;
  }
  setBucket(acc, name, addMovementToBucket(bucketOf(acc, name), movement));
  if (movement.reason === "production_input" || movement.reason === "sale") {
    acc.observedUsage = addMovementToBucket(acc.observedUsage, {
      ...movement,
      quantity: new Exact(movement.quantity).abs().toFixed(6),
      value:
        movement.value === null
          ? null
          : new Exact(movement.value).abs().toFixed(10),
    });
  }
}

function addTheoretical(acc: ItemAccumulator, quantity: string) {
  acc.theoreticalUse = addMovementToBucket(acc.theoreticalUse, {
    conversionId: null,
    correctionId: null,
    id: `theoretical:${acc.item.id}:${acc.theoreticalUse.movementIds.length}`,
    lotId: null,
    orderItemId: null,
    productionId: null,
    quantity,
    receiptId: null,
    removalId: null,
    value: "0.0000000000",
  });
}

// Buckets that roll forward into the remaining balance, in summation order.
const REMAINING_BUCKET_KEYS = [
  "receipts",
  "productionOutputs",
  "conversionOutputs",
  "returnsAndCorrections",
  "productionInputs",
  "conversionSources",
  "sales",
  "waste",
  "ownConsumption",
  "unexplainedVariance",
] as const;

function finishUsage(acc: ItemAccumulator): UsageRow {
  const flows = REMAINING_BUCKET_KEYS.map((key) => acc[key]);
  let remainingQty = new Exact(acc.opening.quantity);
  for (const bucket of flows) {
    remainingQty = remainingQty.add(bucket.quantity);
  }
  const remainingIncomplete = [acc.opening, ...flows].some(
    (bucket) => bucket.status === "incomplete"
  );
  let remainingValue: string | null = null;
  if (!remainingIncomplete) {
    let total = new Exact(acc.opening.value ?? "0");
    for (const bucket of flows) {
      total = total.add(bucket.value ?? "0");
    }
    remainingValue = signedCostString(total);
  }
  acc.remaining = {
    ...emptyBucket(),
    quantity: signedQuantityString(remainingQty),
    status: remainingIncomplete ? "incomplete" : "complete",
    value: remainingValue,
  };
  const usageVarianceQty = new Exact(acc.observedUsage.quantity).sub(
    acc.theoreticalUse.quantity
  );
  acc.usageVariance = {
    ...emptyBucket(),
    quantity: signedQuantityString(usageVarianceQty),
    status: "complete",
    value: "0.0000000000",
  };
  return {
    canonicalUnit: acc.item.canonicalUnit,
    conversionOutputs: acc.conversionOutputs,
    conversionSources: acc.conversionSources,
    itemId: acc.item.id,
    itemName: acc.item.name,
    observedUsage: acc.observedUsage,
    opening: acc.opening,
    ownConsumption: acc.ownConsumption,
    productionInputs: acc.productionInputs,
    productionOutputs: acc.productionOutputs,
    receipts: acc.receipts,
    remaining: acc.remaining,
    returnsAndCorrections: acc.returnsAndCorrections,
    sales: acc.sales,
    theoreticalUse: acc.theoreticalUse,
    unexplainedVariance: acc.unexplainedVariance,
    usageVariance: acc.usageVariance,
    waste: acc.waste,
  };
}

async function itemIdsForProduct(
  tx: InventoryReader,
  productId: string
): Promise<string[]> {
  const ids = new Set<string>();
  const [mapping] = await tx
    .select()
    .from(productStockMapping)
    .where(eq(productStockMapping.productId, productId));
  if (mapping) {
    ids.add(mapping.itemId);
  }
  const [pointer] = await tx
    .select()
    .from(recipe)
    .where(eq(recipe.productId, productId));
  if (!pointer) {
    return [...ids];
  }
  const loaded = await loadRevisionDemand(tx, pointer.currentRevisionId);
  if (!loaded) {
    return [...ids];
  }
  ids.add(loaded.demand.outputItemId);
  for (const component of loaded.demand.components) {
    ids.add(component.itemId);
  }
  return [...ids];
}

const theoreticalFromProductions = (
  productions: (typeof production.$inferSelect)[],
  demands: Map<string, RecipeRevisionDemand>,
  accByItem: Map<string, ItemAccumulator>
) => {
  for (const row of productions) {
    const revisionDemand = demands.get(row.recipeRevisionId);
    if (!revisionDemand) {
      continue;
    }
    const demand = aggregateDemand(
      [
        {
          productId: row.productId,
          quantity: Number(row.quantity),
          modifierIds: row.modifierIds,
        },
      ],
      new Map([[row.productId, revisionDemand]])
    );
    for (const line of demand) {
      const acc = accByItem.get(line.itemId);
      if (acc) {
        addTheoretical(acc, line.quantity);
      }
    }
  }
};

function theoreticalFromDirectSales(
  saleRows: {
    itemId: string;
    quantity: string;
  }[],
  accByItem: Map<string, ItemAccumulator>
) {
  for (const sale of saleRows) {
    const acc = accByItem.get(sale.itemId);
    if (!acc) {
      continue;
    }
    addTheoretical(acc, new Exact(sale.quantity).abs().toFixed(6));
  }
}

function agreedAmountForSale(
  unitPrice: number | null,
  quantity: string,
  quantityPerUnit: string
): string {
  if (unitPrice === null) {
    return "0";
  }
  const productQty = new Exact(quantity).abs().div(quantityPerUnit);
  return new Exact(unitPrice).mul(productQty).toDecimalPlaces(0).toString();
}

const buildHistoricalMargins = (
  sales: MovementRow[],
  items: Map<string, typeof stockItem.$inferSelect>,
  snapshot: ReportSnapshot
): HistoricalMarginLine[] => {
  const lookup: MarginLookup = {
    agreementByOrderItem: new Map(
      snapshot.agreementLines.map((row) => [row.orderItemId, row])
    ),
    encargoByOrderId: new Map(
      snapshot.encargos.map((row) => [row.orderId, row])
    ),
    items,
    lineById: new Map(snapshot.soldLines.map((row) => [row.id, row])),
    mappingByProduct: new Map(
      snapshot.mappings.map((row) => [row.productId, row])
    ),
    orderById: new Map(snapshot.orders.map((row) => [row.id, row])),
  };
  return sales
    .map((sale) => historicalMarginLine(sale, lookup))
    .toSorted(
      (left, right) =>
        left.fulfillmentOccurredAt.getTime() -
        right.fulfillmentOccurredAt.getTime()
    );
};

interface MarginLookup {
  agreementByOrderItem: Map<string, typeof encargoAgreementLine.$inferSelect>;
  encargoByOrderId: Map<string, typeof encargo.$inferSelect>;
  items: Map<string, typeof stockItem.$inferSelect>;
  lineById: Map<string, typeof orderItem.$inferSelect>;
  mappingByProduct: Map<string, typeof productStockMapping.$inferSelect>;
  orderById: Map<string, typeof order.$inferSelect>;
}

function historicalMarginLine(
  sale: MovementRow,
  lookup: MarginLookup
): HistoricalMarginLine {
  const item = lookup.items.get(sale.itemId);
  const { agreement, encargoRow, line, mapping, orderRow } = saleContext(
    sale,
    lookup
  );
  const unitPrice = agreement?.unitPrice ?? line?.unitPrice ?? null;
  const posted = absPostedCost(sale.value);
  const agreed = agreedAmountForSale(
    unitPrice,
    sale.quantity,
    mapping?.quantityPerUnit ?? "1"
  );
  const margin = historicalMaterialMargin(agreed, posted);
  return {
    agreedSaleAmount: agreed,
    agreementRevisionId: agreement?.revisionId ?? null,
    completedAt: encargoRow?.completedAt ?? null,
    conversionId: sale.conversionId,
    encargoId: encargoRow?.id ?? null,
    fulfillmentOccurredAt: sale.effectiveAt,
    itemId: sale.itemId,
    itemName: item?.name ?? sale.itemId,
    lotId: sale.lotId,
    marginOverMaterials: margin.marginOverMaterials,
    modifiersIncludedOnce: true,
    orderId: orderRow?.id ?? null,
    orderItemId: sale.orderItemId,
    postedMaterialCost: posted,
    productionId: sale.productionId,
    purpose: "margen_historico_materiales",
    quantity: new Exact(sale.quantity).abs().toFixed(6),
    saleMovementId: sale.id,
    status: margin.status,
    unitPrice,
  };
}

function saleContext(sale: MovementRow, lookup: MarginLookup) {
  const line = sale.orderItemId
    ? lookup.lineById.get(sale.orderItemId)
    : undefined;
  const orderRow = line ? lookup.orderById.get(line.orderId) : undefined;
  return {
    agreement: sale.orderItemId
      ? lookup.agreementByOrderItem.get(sale.orderItemId)
      : undefined,
    encargoRow: orderRow ? lookup.encargoByOrderId.get(orderRow.id) : undefined,
    line,
    mapping: line ? lookup.mappingByProduct.get(line.productId) : undefined,
    orderRow,
  };
}

function absPostedCost(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  return new Exact(value).abs().toFixed(10);
}

const currentEstimate = (
  target: typeof product.$inferSelect,
  soldQuantity: number,
  revisionDemand: RecipeRevisionDemand,
  snapshot: ReportSnapshot,
  items: Map<string, typeof stockItem.$inferSelect>,
  asOf: string
): MaterialEstimate => {
  const demand = aggregateDemand(
    [{ productId: target.id, quantity: soldQuantity, modifierIds: [] }],
    new Map([[target.id, revisionDemand]])
  );
  const componentItems = demand.flatMap((row) => {
    const item = items.get(row.itemId);
    return item ? [item] : [];
  });
  const balances = projectBalances(
    componentItems,
    snapshot.lots,
    snapshot.reservations,
    asOf,
    true
  );
  return estimateMaterials(
    demand,
    new Map(
      balances.map((balance) => [
        balance.id,
        {
          averageCost: balance.valuation?.averageCost ?? null,
          status: balance.valuation?.status ?? "incomplete",
        },
      ])
    ),
    String(target.price * soldQuantity)
  );
};

const buildCurrentEstimates = (
  snapshot: ReportSnapshot,
  demands: Map<string, RecipeRevisionDemand>,
  items: Map<string, typeof stockItem.$inferSelect>,
  asOf: string
): CurrentEstimateRow[] => {
  const soldByProduct = new Map<string, number>();
  for (const line of snapshot.soldLines) {
    soldByProduct.set(
      line.productId,
      (soldByProduct.get(line.productId) ?? 0) + line.quantity
    );
  }
  const productById = new Map(snapshot.products.map((row) => [row.id, row]));
  const recipeByProduct = new Map(
    snapshot.recipes.map((row) => [row.productId, row])
  );
  const estimates: CurrentEstimateRow[] = [];
  for (const [productId, soldQuantity] of soldByProduct) {
    const target = productById.get(productId);
    if (!target) {
      continue;
    }
    const pointer = recipeByProduct.get(productId);
    const revisionDemand = pointer
      ? demands.get(pointer.currentRevisionId)
      : undefined;
    if (pointer && !revisionDemand) {
      continue;
    }
    estimates.push({
      currentCatalogPrice: target.price,
      currentSellingAmount: target.price * soldQuantity,
      disclaimer: CURRENT_ESTIMATE_DISCLAIMER,
      estimate: revisionDemand
        ? currentEstimate(
            target,
            soldQuantity,
            revisionDemand,
            snapshot,
            items,
            asOf
          )
        : null,
      productId,
      productName: target.name,
      purpose: "estimacion_actual_receta",
      recipeRevisionId: pointer?.currentRevisionId ?? null,
      soldQuantity,
    });
  }
  return estimates.toSorted((left, right) =>
    left.productName.localeCompare(right.productName)
  );
};

const buildMonetaryEvents = (snapshot: ReportSnapshot): MonetaryEventRow[] => {
  const events: MonetaryEventRow[] = [];
  for (const row of snapshot.payments) {
    events.push({
      amount: row.amount,
      cashShiftId: row.cashShiftId,
      encargoId: row.encargoId,
      id: row.id,
      isProductSale: false,
      kind: row.kind === "refund" ? "refund" : "collection",
      occurredAt: row.occurredAt,
      purpose: "evento_de_caja",
      referenceId: row.authorizationId,
    });
  }
  for (const row of snapshot.authorizations) {
    if (row.retainedAmount <= 0) {
      continue;
    }
    events.push({
      amount: row.retainedAmount,
      cashShiftId: null,
      encargoId: row.encargoId,
      id: row.id,
      isProductSale: false,
      kind: "retention",
      occurredAt: row.authorizedAt,
      purpose: "evento_de_caja",
      referenceId: row.id,
    });
  }
  return events.toSorted(
    (left, right) => left.occurredAt.getTime() - right.occurredAt.getTime()
  );
};

const buildFulfillmentEvents = (
  snapshot: ReportSnapshot
): FulfillmentEventRow[] =>
  snapshot.handovers
    .map((row) => ({
      encargoId: row.encargoId,
      id: row.id,
      isProductSale: row.kind === "complete",
      kind: row.kind,
      occurredAt: row.occurredAt,
      purpose: "cumplimiento" as const,
    }))
    .toSorted(
      (left, right) => left.occurredAt.getTime() - right.occurredAt.getTime()
    );

function usageWasTouched(row: UsageRow): boolean {
  return (
    row.receipts.movementIds.length +
      row.productionInputs.movementIds.length +
      row.productionOutputs.movementIds.length +
      row.conversionSources.movementIds.length +
      row.conversionOutputs.movementIds.length +
      row.sales.movementIds.length +
      row.waste.movementIds.length +
      row.ownConsumption.movementIds.length +
      row.returnsAndCorrections.movementIds.length +
      row.unexplainedVariance.movementIds.length >
    0
  );
}

function finishUsageRows(accByItem: Map<string, ItemAccumulator>): UsageRow[] {
  return [...accByItem.values()]
    .map((acc) => finishUsage(acc))
    .filter((row) => usageWasTouched(row))
    .toSorted((left, right) => left.itemName.localeCompare(right.itemName));
}

function accumulateMovements(
  movements: MovementRow[],
  items: Map<string, typeof stockItem.$inferSelect>,
  start: Date,
  endExclusive: Date
) {
  const accByItem = new Map<string, ItemAccumulator>();
  for (const item of items.values()) {
    accByItem.set(item.id, startAccumulator(item));
  }
  for (const movement of movements) {
    const acc = accByItem.get(movement.itemId);
    if (!acc) {
      continue;
    }
    const opening = movement.effectiveAt < start;
    const inPeriod =
      movement.effectiveAt >= start && movement.effectiveAt < endExclusive;
    if (opening || inPeriod) {
      applyMovement(acc, movement, opening);
    }
  }
  return accByItem;
}

function emptyReport(
  parsed: InventoryReportInput,
  asOf: string
): InventoryReport {
  return {
    asOf,
    currentEstimates: [],
    disclaimer: REPORT_DISCLAIMER,
    fulfillmentEvents: [],
    historicalMargins: [],
    monetaryEvents: [],
    period: { dateFrom: parsed.dateFrom, dateTo: parsed.dateTo },
    usage: [],
  };
}

// The period's report data, read in one batch so usage, margins, estimates and
// cash events all describe the same moment (ADR 0006: read-only snapshots use
// db.batch). Sets that depend on the period's sales are subqueries of the same
// statements rather than follow-up reads.
const readReportSnapshot = async (
  movementFilter: SQL | undefined,
  start: Date,
  endExclusive: Date
) => {
  const periodSaleLineIds = () =>
    db
      .select({ id: stockMovement.orderItemId })
      .from(stockMovement)
      .where(
        and(
          movementFilter,
          eq(stockMovement.reason, "sale"),
          gte(stockMovement.effectiveAt, start)
        )
      );
  const soldLineColumn = <T extends SQLiteColumn>(column: T) =>
    db
      .select({ value: column })
      .from(orderItem)
      .where(inArray(orderItem.id, periodSaleLineIds()));
  const [
    movements,
    items,
    productions,
    soldLines,
    orders,
    encargos,
    agreementLines,
    mappings,
    products,
    recipes,
    lots,
    reservations,
    payments,
    authorizations,
    handovers,
  ] = await db.batch([
    db.select().from(stockMovement).where(movementFilter),
    db.select().from(stockItem),
    db
      .select()
      .from(production)
      .where(
        and(
          gte(production.recordedAt, start),
          lt(production.recordedAt, endExclusive)
        )
      ),
    db
      .select()
      .from(orderItem)
      .where(inArray(orderItem.id, periodSaleLineIds())),
    db
      .select()
      .from(order)
      .where(inArray(order.id, soldLineColumn(orderItem.orderId))),
    db
      .select()
      .from(encargo)
      .where(inArray(encargo.orderId, soldLineColumn(orderItem.orderId))),
    db
      .select()
      .from(encargoAgreementLine)
      .where(
        inArray(
          encargoAgreementLine.revisionId,
          db
            .select({ id: encargo.currentRevisionId })
            .from(encargo)
            .where(inArray(encargo.orderId, soldLineColumn(orderItem.orderId)))
        )
      ),
    db.select().from(productStockMapping),
    db
      .select()
      .from(product)
      .where(inArray(product.id, soldLineColumn(orderItem.productId))),
    db
      .select()
      .from(recipe)
      .where(inArray(recipe.productId, soldLineColumn(orderItem.productId))),
    db.select().from(stockLot),
    db
      .select()
      .from(stockReservation)
      .where(eq(stockReservation.status, "active")),
    db
      .select()
      .from(encargoPayment)
      .where(
        and(
          gte(encargoPayment.occurredAt, start),
          lt(encargoPayment.occurredAt, endExclusive)
        )
      ),
    db
      .select()
      .from(encargoRefundAuthorization)
      .where(
        and(
          gte(encargoRefundAuthorization.authorizedAt, start),
          lt(encargoRefundAuthorization.authorizedAt, endExclusive)
        )
      ),
    db
      .select()
      .from(encargoHandoverEvent)
      .where(
        and(
          gte(encargoHandoverEvent.occurredAt, start),
          lt(encargoHandoverEvent.occurredAt, endExclusive)
        )
      ),
  ]);
  return {
    agreementLines,
    authorizations,
    encargos,
    handovers,
    items,
    lots,
    mappings,
    movements,
    orders,
    payments,
    productions,
    products,
    recipes,
    reservations,
    soldLines,
  };
};

type ReportSnapshot = Awaited<ReturnType<typeof readReportSnapshot>>;

// Recipe revisions never change once written, so reading them after the
// snapshot cannot disagree with it.
const loadRevisionDemands = async (revisionIds: Iterable<string>) => {
  const demands = new Map<string, RecipeRevisionDemand>();
  for (const revisionId of new Set(revisionIds)) {
    const loaded = await loadRevisionDemand(db, revisionId);
    if (loaded) {
      demands.set(revisionId, loaded.demand);
    }
  }
  return demands;
};

export async function inventoryReport(
  input: InventoryReportInput
): Promise<InventoryReport> {
  const parsed = inventoryReportInput.parse(input);
  const { start, endExclusive } = bogotaPeriodBounds(
    parsed.dateFrom,
    parsed.dateTo
  );
  // A product filter covers the items its current mapping and recipe use
  const productItemIds = parsed.productId
    ? await itemIdsForProduct(db, parsed.productId)
    : null;
  if (productItemIds && productItemIds.length === 0) {
    return emptyReport(parsed, businessDate());
  }
  const snapshot = await readReportSnapshot(
    and(
      lt(stockMovement.effectiveAt, endExclusive),
      parsed.itemId ? eq(stockMovement.itemId, parsed.itemId) : undefined,
      productItemIds ? inArray(stockMovement.itemId, productItemIds) : undefined
    ),
    start,
    endExclusive
  );
  const asOf = businessDate();
  const items = new Map(snapshot.items.map((row) => [row.id, row]));
  const movedItemIds = new Set(snapshot.movements.map((row) => row.itemId));
  const accByItem = accumulateMovements(
    snapshot.movements,
    new Map([...items].filter(([id]) => movedItemIds.has(id))),
    start,
    endExclusive
  );
  const periodSales = snapshot.movements.filter(
    (row) =>
      row.reason === "sale" &&
      row.effectiveAt >= start &&
      row.effectiveAt < endExclusive
  );
  const demands = await loadRevisionDemands([
    ...snapshot.productions.map((row) => row.recipeRevisionId),
    ...snapshot.recipes.map((row) => row.currentRevisionId),
  ]);
  theoreticalFromProductions(snapshot.productions, demands, accByItem);
  theoreticalFromDirectSales(periodSales, accByItem);
  return {
    asOf,
    currentEstimates: buildCurrentEstimates(snapshot, demands, items, asOf),
    disclaimer: REPORT_DISCLAIMER,
    fulfillmentEvents: buildFulfillmentEvents(snapshot),
    historicalMargins: buildHistoricalMargins(periodSales, items, snapshot),
    monetaryEvents: buildMonetaryEvents(snapshot),
    period: { dateFrom: parsed.dateFrom, dateTo: parsed.dateTo },
    usage: finishUsageRows(accByItem),
  };
}
