import { z } from "zod";

import { Exact, signedCostString, signedQuantityString } from "./decimal";

export const MOVEMENT_BUCKETS = {
  receipt: "receipts",
  production_input: "productionInputs",
  production_output: "productionOutputs",
  portion_conversion_source: "conversionSources",
  portion_conversion_output: "conversionOutputs",
  sale: "sales",
  waste: "waste",
  own_consumption: "ownConsumption",
  removal_correction: "returnsAndCorrections",
  stock_count_correction: "unexplainedVariance",
  stock_lot_dates_correction: "returnsAndCorrections",
  stock_valuation_correction: "returnsAndCorrections",
} as const;

export type MovementBucketName =
  (typeof MOVEMENT_BUCKETS)[keyof typeof MOVEMENT_BUCKETS];

const MAX_REPORT_DAYS = 90;
const BOGOTA_OFFSET = "-05:00";
const BOGOTA_OFFSET_MS = -5 * 3_600_000;

export function classifyMovementReason(
  reason: string
): MovementBucketName | null {
  if (reason in MOVEMENT_BUCKETS) {
    return MOVEMENT_BUCKETS[reason as keyof typeof MOVEMENT_BUCKETS];
  }
  return null;
}

export function bogotaPeriodBounds(dateFrom: string, dateTo: string) {
  const start = new Date(`${dateFrom}T00:00:00${BOGOTA_OFFSET}`);
  const endExclusive = new Date(`${dateTo}T00:00:00${BOGOTA_OFFSET}`);
  endExclusive.setTime(endExclusive.getTime() + 86_400_000);
  return { start, endExclusive };
}

// Bogota has no DST, so the store's clock is UTC shifted by a fixed offset.
export function bogotaHour(instant: Date): number {
  return new Date(instant.getTime() + BOGOTA_OFFSET_MS).getUTCHours();
}

export const inventoryReportInput = z
  .object({
    dateFrom: z.string().date(),
    dateTo: z.string().date(),
    itemId: z.string().uuid().optional(),
    productId: z.string().uuid().optional(),
  })
  .superRefine((data, ctx) => {
    const from = new Date(`${data.dateFrom}T00:00:00${BOGOTA_OFFSET}`);
    const to = new Date(`${data.dateTo}T00:00:00${BOGOTA_OFFSET}`);
    if (from > to) {
      ctx.addIssue({
        code: "custom",
        input: data.dateFrom,
        message: "dateFrom debe ser anterior o igual a dateTo",
        path: ["dateFrom"],
      });
    }
    const diffDays = (to.getTime() - from.getTime()) / 86_400_000;
    if (diffDays > MAX_REPORT_DAYS) {
      ctx.addIssue({
        code: "custom",
        input: data.dateTo,
        message: "El rango de fechas no puede exceder 90 días",
        path: ["dateTo"],
      });
    }
  });

export type InventoryReportInput = z.infer<typeof inventoryReportInput>;

export interface ReportBucket {
  conversionIds: string[];
  correctionIds: string[];
  lotIds: string[];
  movementIds: string[];
  orderItemIds: string[];
  productionIds: string[];
  quantity: string;
  receiptIds: string[];
  removalIds: string[];
  status: "complete" | "incomplete";
  value: string | null;
}

export function emptyBucket(): ReportBucket {
  return {
    correctionIds: [],
    conversionIds: [],
    lotIds: [],
    movementIds: [],
    orderItemIds: [],
    productionIds: [],
    quantity: "0.000000",
    receiptIds: [],
    removalIds: [],
    status: "complete",
    value: "0.0000000000",
  };
}

function cloneBucket(bucket: ReportBucket): ReportBucket {
  return {
    correctionIds: [...bucket.correctionIds],
    conversionIds: [...bucket.conversionIds],
    lotIds: [...bucket.lotIds],
    movementIds: [...bucket.movementIds],
    orderItemIds: [...bucket.orderItemIds],
    productionIds: [...bucket.productionIds],
    quantity: bucket.quantity,
    receiptIds: [...bucket.receiptIds],
    removalIds: [...bucket.removalIds],
    status: bucket.status,
    value: bucket.value,
  };
}

function addUnique(values: string[], id: string | null) {
  if (id && !values.includes(id)) {
    values.push(id);
  }
}

export function addMovementToBucket(
  bucket: ReportBucket,
  movement: {
    conversionId: string | null;
    correctionId: string | null;
    id: string;
    lotId: string | null;
    orderItemId: string | null;
    productionId: string | null;
    quantity: string;
    receiptId: string | null;
    removalId: string | null;
    value: string | null;
  }
): ReportBucket {
  const next = cloneBucket(bucket);
  next.quantity = signedQuantityString(
    new Exact(next.quantity).add(movement.quantity)
  );
  addUnique(next.movementIds, movement.id);
  addUnique(next.lotIds, movement.lotId);
  addUnique(next.correctionIds, movement.correctionId);
  addUnique(next.productionIds, movement.productionId);
  addUnique(next.conversionIds, movement.conversionId);
  addUnique(next.orderItemIds, movement.orderItemId);
  addUnique(next.receiptIds, movement.receiptId);
  addUnique(next.removalIds, movement.removalId);
  if (movement.value === null || next.status === "incomplete") {
    next.status = "incomplete";
    next.value = null;
    return next;
  }
  next.value = signedCostString(
    new Exact(next.value ?? "0").add(movement.value)
  );
  return next;
}

export function historicalMaterialMargin(
  agreedSaleAmount: string,
  postedCost: string | null
): { marginOverMaterials: string | null; status: "complete" | "incomplete" } {
  if (postedCost === null) {
    return { marginOverMaterials: null, status: "incomplete" };
  }
  return {
    marginOverMaterials: new Exact(agreedSaleAmount).sub(postedCost).toString(),
    status: "complete",
  };
}
