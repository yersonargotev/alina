import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { costInput, Exact, quantityInput, quantityString } from "./decimal";

/** Whether the customer picks the encargo up or it is delivered */
export const fulfillmentChannel = z.enum(["pickup", "delivery"]);
export const paymentMethod = z.enum(["efectivo", "tarjeta", "transferencia"]);
/** How much of an encargo's total has been paid */
export const encargoPaymentStatus = z.enum(["unpaid", "partial", "paid"]);
export const encargoPreparationStatus = z.enum([
  "pending",
  "scheduled",
  "in_progress",
  "ready",
]);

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

const recipeRole = z.enum(["ingredient", "packaging", "prepared_component"]);

export const recipeComponentInput = z.object({
  itemId: z.string().min(1),
  quantity: quantityInput,
  role: recipeRole,
});

export const recipeOptionEffectInput = z
  .object({
    modifierId: z.uuid(),
    kind: z.enum(["extra", "remove", "substitute"]),
    targetItemId: z.string().min(1).nullable(),
    itemId: z.string().min(1).nullable(),
    quantity: quantityInput.nullable(),
    role: recipeRole.nullable(),
  })
  .superRefine((effect, context) => {
    if (effect.kind === "remove") {
      if (!effect.targetItemId) {
        context.addIssue({
          code: "custom",
          message: "La eliminación requiere el insumo a quitar",
        });
      }
      return;
    }
    if (!(effect.itemId && effect.quantity && effect.role)) {
      context.addIssue({
        code: "custom",
        message: "El extra o la sustitución requieren artículo y cantidad",
      });
    }
    if (effect.kind === "substitute" && !effect.targetItemId) {
      context.addIssue({
        code: "custom",
        message: "La sustitución requiere el insumo a reemplazar",
      });
    }
  });

export const recipePublishInput = z.object({
  operationId: z.uuid(),
  productId: z.uuid(),
  yieldQuantity: quantityInput,
  outputItemId: z.string().min(1),
  components: z.array(recipeComponentInput).min(1).max(200),
  optionEffects: z.array(recipeOptionEffectInput).max(200),
});
export type RecipePublishInput = z.infer<typeof recipePublishInput>;

export const inventoryPolicyInput = z.object({
  productId: z.uuid(),
  policy: z.enum(["untracked", "recipe"]),
});
export type InventoryPolicyInput = z.infer<typeof inventoryPolicyInput>;

export const recipeDemandInput = z.object({
  lines: z
    .array(
      z.object({
        productId: z.uuid(),
        quantity: z.number().int().positive(),
        modifierIds: z.array(z.uuid()),
      })
    )
    .min(1)
    .max(200),
});
export type RecipeDemandInput = z.infer<typeof recipeDemandInput>;

export const productionLotInput = z.object({
  label: z.string().trim().min(1).max(200),
  quantity: quantityInput,
  receivedDate: z.iso.date(),
  expiryDate: z.iso.date().nullable(),
});

export const productionInputLot = z.object({
  itemId: z.string().min(1),
  lotId: z.string().min(1),
});

export const productionStartInput = z.object({
  operationId: z.uuid(),
  productId: z.uuid(),
  recipeRevisionId: z.uuid().optional(),
  quantity: z.number().int().positive(),
  modifierIds: z.array(z.uuid()),
  inputLots: z.array(productionInputLot).max(500).optional(),
  assignedOrderItemId: z.uuid().optional(),
});
export const preparedDispositionInput = z.object({
  orderItemId: z.uuid(),
  allocations: z
    .array(
      z.object({
        destination: z.enum(["another_sale", "waste", "own_consumption"]),
        quantity: quantityInput,
        lotId: z.uuid().nullable().optional(),
      })
    )
    .min(1)
    .max(50),
});
export type PreparedDispositionInput = z.infer<typeof preparedDispositionInput>;
export type ProductionStartInput = z.infer<typeof productionStartInput>;

export const productionCompleteInput = z.object({
  operationId: z.uuid(),
  productionId: z.uuid(),
  outputQuantity: quantityInput,
  lots: z.array(productionLotInput).max(500),
});
export type ProductionCompleteInput = z.infer<typeof productionCompleteInput>;

export const completedProductionInput = productionStartInput.extend({
  outputQuantity: quantityInput,
  lots: z.array(productionLotInput).max(500),
});
export type CompletedProductionInput = z.infer<typeof completedProductionInput>;

export const portionPolicyInput = z.object({
  operationId: z.uuid(),
  sourceItemId: z.string().min(1),
  outputItemId: z.string().min(1),
  configuredYield: quantityInput,
  sourceProductId: z.uuid().nullable().optional(),
  outputProductId: z.uuid().nullable().optional(),
});
export type PortionPolicyInput = z.infer<typeof portionPolicyInput>;

export const portionConversionInput = z.object({
  operationId: z.uuid(),
  sourceItemId: z.string().min(1),
  sourceLotId: z.string().min(1).nullable(),
  outputItemId: z.string().min(1).optional(),
  sourceQuantity: quantityInput,
  actualYield: quantityInput,
  lossQuantity: quantityInput.optional(),
  modifierIds: z.array(z.uuid()).optional(),
  sourceProductId: z.uuid().nullable().optional(),
  outputProductId: z.uuid().nullable().optional(),
});
export type PortionConversionInput = z.infer<typeof portionConversionInput>;

export const encargoLineInput = z.object({
  productId: z.uuid(),
  quantity: z.number().int().min(1),
  notes: z.string().trim().max(500).optional(),
  modifiers: z.array(z.object({ modifierId: z.uuid() })).optional(),
  agreedUnitPrice: z.number().int().min(0).optional(),
});

export const encargoRevisionLineInput = encargoLineInput.extend({
  orderItemId: z.uuid().optional(),
});

export const encargoQuoteInput = z.object({
  encargoId: z.uuid(),
  expectedRevisionId: z.uuid(),
  lines: z.array(encargoRevisionLineInput).min(1).max(200),
  dispositions: z.array(preparedDispositionInput).max(200).default([]),
  retainedAmount: z.number().int().min(0).max(999_999_999).default(0),
  reason: z.string().trim().min(1).max(1000).optional(),
});
export type EncargoQuoteInput = z.infer<typeof encargoQuoteInput>;

export const encargoReviseInput = encargoQuoteInput.extend({
  operationId: z.uuid(),
});
export type EncargoReviseInput = z.infer<typeof encargoReviseInput>;

/** Where an encargo is in its life: preparation, then handover, or cancelled */
export const encargoStages = [
  "pending",
  "scheduled",
  "in_progress",
  "ready",
  "dispatched",
  "completed",
  "cancelled",
] as const;
export type EncargoStage = (typeof encargoStages)[number];

export const encargoListInput = z
  .object({
    stage: z.enum(encargoStages).optional(),
    fulfillmentFrom: z.iso.date().optional(),
    fulfillmentTo: z.iso.date().optional(),
    /** Part of the customer's name (accents and case ignored) or phone */
    customer: z.string().trim().max(200).optional(),
  })
  .optional();
export type EncargoListInput = z.infer<typeof encargoListInput>;

export const encargoConfirmInput = z
  .object({
    operationId: z.uuid(),
    customerName: z.string().trim().min(1).max(200),
    customerPhone: z.string().trim().min(7).max(30),
    fulfillmentDate: z.iso.date(),
    fulfillmentChannel,
    deliveryAddress: z.string().trim().max(500).optional(),
    deliveryDetails: z.string().trim().max(1000).optional(),
    notes: z.string().trim().max(1000).optional(),
    items: z.array(encargoLineInput).min(1).max(200),
  })
  .superRefine((input, context) => {
    if (input.fulfillmentChannel !== "delivery") {
      return;
    }
    if (!input.deliveryAddress) {
      context.addIssue({
        code: "custom",
        message: "La dirección de entrega es obligatoria",
        path: ["deliveryAddress"],
      });
    }
  });
export type EncargoConfirmInput = z.infer<typeof encargoConfirmInput>;

export const encargoPaymentInput = z
  .object({
    operationId: z.uuid(),
    encargoId: z.uuid(),
    amount: z.number().int().min(1).max(999_999_999),
    paymentMethod,
    collectionChannel: fulfillmentChannel,
    occurredAt: z.iso.datetime().optional(),
    cashShiftId: z.uuid().optional(),
    collectorName: z.string().trim().min(1).max(200).optional(),
    collectorUserId: z.uuid().optional(),
    reference: z.string().trim().max(200).optional(),
  })
  .superRefine((input, context) => {
    if (input.collectionChannel !== "delivery") {
      return;
    }
    if (!input.collectorName) {
      context.addIssue({
        code: "custom",
        message: "Identifique a quien recauda el cobro a domicilio",
        path: ["collectorName"],
      });
    }
  });
export type EncargoPaymentInput = z.infer<typeof encargoPaymentInput>;

export const encargoScheduleInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  plannedPreparationDate: z.iso.date().optional(),
});
export type EncargoScheduleInput = z.infer<typeof encargoScheduleInput>;

export const encargoRevalidateInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
});
export type EncargoRevalidateInput = z.infer<typeof encargoRevalidateInput>;

export const encargoStartPreparationInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  orderItemId: z.uuid(),
});
export type EncargoStartPreparationInput = z.infer<
  typeof encargoStartPreparationInput
>;

export const encargoCompletePreparationInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  orderItemId: z.uuid(),
  outputQuantity: quantityInput.optional(),
  lots: z.array(productionLotInput).max(500).optional(),
});
export type EncargoCompletePreparationInput = z.infer<
  typeof encargoCompletePreparationInput
>;

export const encargoRecordProductionInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  orderItemId: z.uuid(),
  outputQuantity: quantityInput,
  lots: z.array(productionLotInput).max(500),
});
export type EncargoRecordProductionInput = z.infer<
  typeof encargoRecordProductionInput
>;

export const encargoCancelUnpreparedInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  refundAmount: z.number().int().min(0).max(999_999_999),
  reason: z.string().trim().min(1).max(1000),
});
export type EncargoCancelUnpreparedInput = z.infer<
  typeof encargoCancelUnpreparedInput
>;

export const encargoCancelPreparedInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  refundAmount: z.number().int().min(0).max(999_999_999),
  reason: z.string().trim().min(1).max(1000),
  dispositions: z.array(preparedDispositionInput).max(200).default([]),
});
export type EncargoCancelPreparedInput = z.infer<
  typeof encargoCancelPreparedInput
>;

export const encargoAuthorizeRefundInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  amount: z.number().int().min(0).max(999_999_999),
  reason: z.string().trim().min(1).max(1000),
});
export type EncargoAuthorizeRefundInput = z.infer<
  typeof encargoAuthorizeRefundInput
>;

export const encargoExecuteRefundInput = z
  .object({
    operationId: z.uuid(),
    authorizationId: z.uuid(),
    amount: z.number().int().min(1).max(999_999_999),
    paymentMethod,
    collectionChannel: fulfillmentChannel,
    occurredAt: z.iso.datetime().optional(),
    cashShiftId: z.uuid().optional(),
    collectorName: z.string().trim().min(1).max(200).optional(),
    collectorUserId: z.uuid().optional(),
    reference: z.string().trim().max(200).optional(),
  })
  .superRefine((input, context) => {
    if (input.collectionChannel !== "delivery") {
      return;
    }
    if (!input.collectorName) {
      context.addIssue({
        code: "custom",
        message: "Identifique a quien entrega la devolución a domicilio",
        path: ["collectorName"],
      });
    }
  });
export type EncargoExecuteRefundInput = z.infer<
  typeof encargoExecuteRefundInput
>;

export const encargoDispatchInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  expectedRevisionId: z.uuid(),
  notes: z.string().trim().max(1000).optional(),
});
export type EncargoDispatchInput = z.infer<typeof encargoDispatchInput>;

export const encargoCompleteHandoverInput = z.object({
  operationId: z.uuid(),
  encargoId: z.uuid(),
  expectedRevisionId: z.uuid(),
  notes: z.string().trim().max(1000).optional(),
});
export type EncargoCompleteHandoverInput = z.infer<
  typeof encargoCompleteHandoverInput
>;
