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
  stockMovement,
} from "@alina/db/schema";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { businessDate, stockBalances } from "./balance";
import { Exact, signedCostString, signedQuantityString } from "./decimal";
import { aggregateDemand } from "./demand";
import { estimateMaterials, type MaterialEstimate } from "./estimate";
import type { InventoryTransaction } from "./operations";
import { loadRevisionDemand } from "./recipes";
import {
  addMovementToBucket,
  bogotaPeriodBounds,
  classifyMovementReason,
  emptyBucket,
  historicalMaterialMargin,
  type InventoryReportInput,
  inventoryReportInput,
  type MovementBucketName,
  type ReportBucket,
} from "./report-math";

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

function finishUsage(acc: ItemAccumulator): UsageRow {
  const remainingQty = new Exact(acc.opening.quantity)
    .add(acc.receipts.quantity)
    .add(acc.productionOutputs.quantity)
    .add(acc.conversionOutputs.quantity)
    .add(acc.returnsAndCorrections.quantity)
    .add(acc.productionInputs.quantity)
    .add(acc.conversionSources.quantity)
    .add(acc.sales.quantity)
    .add(acc.waste.quantity)
    .add(acc.ownConsumption.quantity)
    .add(acc.unexplainedVariance.quantity);
  const remainingIncomplete =
    acc.opening.status === "incomplete" ||
    acc.receipts.status === "incomplete" ||
    acc.productionOutputs.status === "incomplete" ||
    acc.conversionOutputs.status === "incomplete" ||
    acc.returnsAndCorrections.status === "incomplete" ||
    acc.productionInputs.status === "incomplete" ||
    acc.conversionSources.status === "incomplete" ||
    acc.sales.status === "incomplete" ||
    acc.waste.status === "incomplete" ||
    acc.ownConsumption.status === "incomplete" ||
    acc.unexplainedVariance.status === "incomplete";
  let remainingValue: string | null = null;
  if (!remainingIncomplete) {
    remainingValue = signedCostString(
      new Exact(acc.opening.value ?? "0")
        .add(acc.receipts.value ?? "0")
        .add(acc.productionOutputs.value ?? "0")
        .add(acc.conversionOutputs.value ?? "0")
        .add(acc.returnsAndCorrections.value ?? "0")
        .add(acc.productionInputs.value ?? "0")
        .add(acc.conversionSources.value ?? "0")
        .add(acc.sales.value ?? "0")
        .add(acc.waste.value ?? "0")
        .add(acc.ownConsumption.value ?? "0")
        .add(acc.unexplainedVariance.value ?? "0")
    );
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
  tx: InventoryTransaction,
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

async function loadItems(
  tx: InventoryTransaction,
  ids: string[]
): Promise<Map<string, typeof stockItem.$inferSelect>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select()
    .from(stockItem)
    .where(inArray(stockItem.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

async function theoreticalFromProductions(
  tx: InventoryTransaction,
  start: Date,
  endExclusive: Date,
  accByItem: Map<string, ItemAccumulator>
) {
  const rows = await tx
    .select()
    .from(production)
    .where(
      and(
        gte(production.recordedAt, start),
        lt(production.recordedAt, endExclusive)
      )
    );
  for (const row of rows) {
    const loaded = await loadRevisionDemand(tx, row.recipeRevisionId);
    if (!loaded) {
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
      new Map([[row.productId, loaded.demand]])
    );
    for (const line of demand) {
      const acc = accByItem.get(line.itemId);
      if (acc) {
        addTheoretical(acc, line.quantity);
      }
    }
  }
}

function theoreticalFromDirectSales(
  saleRows: Array<{
    itemId: string;
    quantity: string;
  }>,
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

async function buildHistoricalMargins(
  tx: InventoryTransaction,
  sales: MovementRow[],
  items: Map<string, typeof stockItem.$inferSelect>
): Promise<HistoricalMarginLine[]> {
  const orderItemIds = [
    ...new Set(
      sales
        .map((row) => row.orderItemId)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  const lines = orderItemIds.length
    ? await tx
        .select()
        .from(orderItem)
        .where(inArray(orderItem.id, orderItemIds))
    : [];
  const orders = lines.length
    ? await tx
        .select()
        .from(order)
        .where(
          inArray(
            order.id,
            lines.map((row) => row.orderId)
          )
        )
    : [];
  const encargos = orders.length
    ? await tx
        .select()
        .from(encargo)
        .where(
          inArray(
            encargo.orderId,
            orders.map((row) => row.id)
          )
        )
    : [];
  const agreementLines = encargos.length
    ? await tx
        .select()
        .from(encargoAgreementLine)
        .where(
          inArray(
            encargoAgreementLine.revisionId,
            encargos.map((row) => row.currentRevisionId)
          )
        )
    : [];
  const mappings = await tx.select().from(productStockMapping);
  const lineById = new Map(lines.map((row) => [row.id, row]));
  const orderById = new Map(orders.map((row) => [row.id, row]));
  const encargoByOrderId = new Map(encargos.map((row) => [row.orderId, row]));
  const agreementByOrderItem = new Map(
    agreementLines.map((row) => [row.orderItemId, row])
  );
  const mappingByProduct = new Map(mappings.map((row) => [row.productId, row]));
  const result = sales.map((sale) =>
    historicalMarginLine(sale, {
      agreementByOrderItem,
      encargoByOrderId,
      items,
      lineById,
      mappingByProduct,
      orderById,
    })
  );
  return result.toSorted(
    (left, right) =>
      left.fulfillmentOccurredAt.getTime() -
      right.fulfillmentOccurredAt.getTime()
  );
}

function historicalMarginLine(
  sale: MovementRow,
  lookup: {
    agreementByOrderItem: Map<string, typeof encargoAgreementLine.$inferSelect>;
    encargoByOrderId: Map<string, typeof encargo.$inferSelect>;
    items: Map<string, typeof stockItem.$inferSelect>;
    lineById: Map<string, typeof orderItem.$inferSelect>;
    mappingByProduct: Map<string, typeof productStockMapping.$inferSelect>;
    orderById: Map<string, typeof order.$inferSelect>;
  }
): HistoricalMarginLine {
  const item = lookup.items.get(sale.itemId);
  const line = sale.orderItemId
    ? lookup.lineById.get(sale.orderItemId)
    : undefined;
  const orderRow = line ? lookup.orderById.get(line.orderId) : undefined;
  const encargoRow = orderRow
    ? lookup.encargoByOrderId.get(orderRow.id)
    : undefined;
  const agreement = sale.orderItemId
    ? lookup.agreementByOrderItem.get(sale.orderItemId)
    : undefined;
  const mapping = line
    ? lookup.mappingByProduct.get(line.productId)
    : undefined;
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

function absPostedCost(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  return new Exact(value).abs().toFixed(10);
}

async function buildCurrentEstimates(
  tx: InventoryTransaction,
  sales: MovementRow[],
  asOf: string
): Promise<CurrentEstimateRow[]> {
  const orderItemIds = [
    ...new Set(
      sales
        .map((row) => row.orderItemId)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (orderItemIds.length === 0) {
    return [];
  }
  const lines = await tx
    .select()
    .from(orderItem)
    .where(inArray(orderItem.id, orderItemIds));
  const soldByProduct = new Map<string, number>();
  for (const line of lines) {
    soldByProduct.set(
      line.productId,
      (soldByProduct.get(line.productId) ?? 0) + line.quantity
    );
  }
  const productIds = [...soldByProduct.keys()];
  const products = await tx
    .select()
    .from(product)
    .where(inArray(product.id, productIds));
  const productById = new Map(products.map((row) => [row.id, row]));
  const estimates: CurrentEstimateRow[] = [];
  for (const [productId, soldQuantity] of soldByProduct) {
    const target = productById.get(productId);
    if (!target) {
      continue;
    }
    const [pointer] = await tx
      .select()
      .from(recipe)
      .where(eq(recipe.productId, productId));
    if (!pointer) {
      estimates.push({
        currentCatalogPrice: target.price,
        currentSellingAmount: target.price * soldQuantity,
        disclaimer: CURRENT_ESTIMATE_DISCLAIMER,
        estimate: null,
        productId,
        productName: target.name,
        purpose: "estimacion_actual_receta",
        recipeRevisionId: null,
        soldQuantity,
      });
      continue;
    }
    const loaded = await loadRevisionDemand(tx, pointer.currentRevisionId);
    if (!loaded) {
      continue;
    }
    const demand = aggregateDemand(
      [{ productId, quantity: soldQuantity, modifierIds: [] }],
      new Map([[productId, loaded.demand]])
    );
    const componentItems = await loadItems(
      tx,
      demand.map((row) => row.itemId)
    );
    const balances = await stockBalances(
      tx,
      [...componentItems.values()],
      asOf,
      true
    );
    const estimate = estimateMaterials(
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
    estimates.push({
      currentCatalogPrice: target.price,
      currentSellingAmount: target.price * soldQuantity,
      disclaimer: CURRENT_ESTIMATE_DISCLAIMER,
      estimate,
      productId,
      productName: target.name,
      purpose: "estimacion_actual_receta",
      recipeRevisionId: pointer.currentRevisionId,
      soldQuantity,
    });
  }
  return estimates.toSorted((left, right) =>
    left.productName.localeCompare(right.productName)
  );
}

async function buildMonetaryEvents(
  tx: InventoryTransaction,
  start: Date,
  endExclusive: Date
): Promise<MonetaryEventRow[]> {
  const payments = await tx
    .select()
    .from(encargoPayment)
    .where(
      and(
        gte(encargoPayment.occurredAt, start),
        lt(encargoPayment.occurredAt, endExclusive)
      )
    );
  const authorizations = await tx
    .select()
    .from(encargoRefundAuthorization)
    .where(
      and(
        gte(encargoRefundAuthorization.authorizedAt, start),
        lt(encargoRefundAuthorization.authorizedAt, endExclusive)
      )
    );
  const events: MonetaryEventRow[] = [];
  for (const row of payments) {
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
  for (const row of authorizations) {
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
}

async function buildFulfillmentEvents(
  tx: InventoryTransaction,
  start: Date,
  endExclusive: Date
): Promise<FulfillmentEventRow[]> {
  const rows = await tx
    .select()
    .from(encargoHandoverEvent)
    .where(
      and(
        gte(encargoHandoverEvent.occurredAt, start),
        lt(encargoHandoverEvent.occurredAt, endExclusive)
      )
    );
  return rows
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
}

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

export async function inventoryReport(
  input: InventoryReportInput
): Promise<InventoryReport> {
  const parsed = inventoryReportInput.parse(input);
  const { start, endExclusive } = bogotaPeriodBounds(
    parsed.dateFrom,
    parsed.dateTo
  );
  return await db.transaction(
    async (tx) => {
      const productItemIds = parsed.productId
        ? await itemIdsForProduct(tx, parsed.productId)
        : null;
      if (productItemIds && productItemIds.length === 0) {
        return emptyReport(parsed, businessDate());
      }
      const movementFilters = [lt(stockMovement.effectiveAt, endExclusive)];
      if (parsed.itemId) {
        movementFilters.push(eq(stockMovement.itemId, parsed.itemId));
      }
      if (productItemIds) {
        movementFilters.push(inArray(stockMovement.itemId, productItemIds));
      }
      const movements = await tx
        .select()
        .from(stockMovement)
        .where(and(...movementFilters));
      const itemIds = [...new Set(movements.map((row) => row.itemId))];
      const items = await loadItems(tx, itemIds);
      const accByItem = accumulateMovements(
        movements,
        items,
        start,
        endExclusive
      );
      const periodSales = movements.filter(
        (row) =>
          row.reason === "sale" &&
          row.effectiveAt >= start &&
          row.effectiveAt < endExclusive
      );
      await theoreticalFromProductions(tx, start, endExclusive, accByItem);
      theoreticalFromDirectSales(periodSales, accByItem);
      const usage = finishUsageRows(accByItem);
      const historicalMargins = await buildHistoricalMargins(
        tx,
        periodSales,
        items
      );
      const asOf = businessDate();
      const currentEstimates = await buildCurrentEstimates(
        tx,
        periodSales,
        asOf
      );
      const monetaryEvents = await buildMonetaryEvents(tx, start, endExclusive);
      const fulfillmentEvents = await buildFulfillmentEvents(
        tx,
        start,
        endExclusive
      );
      return {
        asOf,
        currentEstimates,
        disclaimer: REPORT_DISCLAIMER,
        fulfillmentEvents,
        historicalMargins,
        monetaryEvents,
        period: { dateFrom: parsed.dateFrom, dateTo: parsed.dateTo },
        usage,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" }
  );
}
