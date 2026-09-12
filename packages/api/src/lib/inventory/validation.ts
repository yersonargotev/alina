import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { costInput, Exact, quantityInput, quantityString } from "./decimal";
export const configuration = z.object({
  name: z.string().trim().min(1).max(200),
  canonicalUnit: z.enum(["g", "ml", "unit"]),
  increment: quantityInput,
  lowStockThreshold: quantityInput,
  lotTracked: z.boolean(),
  expiryTracked: z.boolean(),
  expiryAlertDays: z.number().int().min(0).max(3650),
  purchaseUnits: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        factor: quantityInput,
      })
    )
    .min(1)
    .max(50),
});
export function invalid(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}
function validateConfiguration(input: z.infer<typeof configuration>) {
  if (new Exact(input.increment).lte(0)) {
    invalid("El incremento debe ser positivo");
  }
  if (input.expiryTracked && !input.lotTracked) {
    invalid("El vencimiento requiere lotes");
  }
  const names = new Set<string>();
  const standardUnits: Record<string, { unit: string; factor: string }> = {
    g: { unit: "g", factor: "1" },
    kg: { unit: "g", factor: "1000" },
    ml: { unit: "ml", factor: "1" },
    l: { unit: "ml", factor: "1000" },
    unit: { unit: "unit", factor: "1" },
  };
  for (const unit of input.purchaseUnits) {
    if (names.has(unit.name)) {
      invalid("Las unidades deben tener nombres únicos");
    }
    names.add(unit.name);
    if (new Exact(unit.factor).lte(0)) {
      invalid("El factor debe ser positivo");
    }
    const standard = standardUnits[unit.name.toLowerCase()];
    if (
      standard &&
      (standard.unit !== input.canonicalUnit ||
        !new Exact(unit.factor).eq(standard.factor))
    ) {
      invalid("Conversión incompatible con la unidad canónica");
    }
  }
}

export const receiptInput = z.object({
  operationId: z.uuid(),
  itemId: z.string().min(1),
  purchaseUnit: z.string().min(1).max(100),
  quantity: quantityInput,
  totalCost: costInput.nullable(),
  source: z.string().trim().min(1).max(500),
  lots: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(200),
        quantity: quantityInput,
        receivedDate: z.iso.date(),
        expiryDate: z.iso.date().nullable(),
      })
    )
    .max(500),
});
export type ReceiptInput = z.infer<typeof receiptInput>;

export const removalInput = z.object({
  operationId: z.uuid(),
  itemId: z.string().min(1),
  lotId: z.string().min(1).nullable(),
  quantity: quantityInput,
  reason: z.enum(["waste", "own_consumption"]),
});
export type RemovalInput = z.infer<typeof removalInput>;

export const removalCorrectionInput = z.object({
  operationId: z.uuid(),
  removalId: z.string().min(1),
});
export type RemovalCorrectionInput = z.infer<typeof removalCorrectionInput>;

export function prepareConfiguration(input: z.infer<typeof configuration>) {
  validateConfiguration(input);
  return {
    ...input,
    purchaseUnits: input.purchaseUnits.map((unit) => ({
      ...unit,
      factor: quantityString(new Exact(unit.factor)),
    })),
  };
}
