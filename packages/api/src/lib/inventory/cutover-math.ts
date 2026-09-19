import type { OfferingInventoryPolicy } from "./recipes";

export const kitchenCounterNoteText =
  "El contador de cocina no representa insumos. La apertura física se registra en inventario y no se copia desde este contador.";
export const alreadyDebitedBlocker =
  "Resuelve los pedidos ya descontados del contador anterior antes de activar. No se cancelan automáticamente ni se vuelven a descontar.";
export const snapshotRestoreNote =
  "Restaurar una copia anterior de la base de datos no es un rollback de la aplicación. Los movimientos nuevos deben conservarse.";

export type CutoverTracking =
  | "untracked"
  | "legacy_tracked"
  | "direct_stock"
  | "recipe";

export function trackingOf(
  policy: OfferingInventoryPolicy,
  stockCount: number | null
): CutoverTracking {
  if (policy === "direct_stock") {
    return "direct_stock";
  }
  if (policy === "recipe") {
    return "recipe";
  }
  if (policy === "untracked" || stockCount === null) {
    return "untracked";
  }
  return "legacy_tracked";
}

export function kitchenCounterNotes(input: {
  fulfillmentMode: "kitchen_required" | "ready_to_serve";
  legacyStockCount: number | null;
  mappedItemIsRecipeIngredient: boolean;
}): string[] {
  const notes: string[] = [];
  if (input.mappedItemIsRecipeIngredient) {
    notes.push(
      "Este artículo entra como insumo de receta. No infieras que el contador de cocina representa esa cantidad."
    );
  }
  if (input.legacyStockCount !== null) {
    notes.push(kitchenCounterNoteText);
  }
  return notes;
}

export function missingOpeningBlocker(input: {
  hasOpeningReceipt: boolean;
  legacyStockCount: number | null;
  tracking: CutoverTracking;
}): string | null {
  if (input.tracking !== "direct_stock") {
    return null;
  }
  if (
    input.legacyStockCount !== null &&
    input.legacyStockCount > 0 &&
    !input.hasOpeningReceipt
  ) {
    return "Registra la apertura física del artículo. El contador anterior no se copia ni se inventa.";
  }
  return null;
}
