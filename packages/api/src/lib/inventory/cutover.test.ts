import { describe, expect, it } from "bun:test";

import {
  kitchenCounterNotes,
  kitchenCounterNoteText,
  missingOpeningBlocker,
  trackingOf,
} from "./cutover-math";

describe("cutover classification", () => {
  it("keeps null counters untracked and zero as a tracked leftover", () => {
    expect(trackingOf("legacy", null)).toBe("untracked");
    expect(trackingOf("untracked", null)).toBe("untracked");
    expect(trackingOf("legacy", 0)).toBe("legacy_tracked");
    expect(trackingOf("legacy", 4)).toBe("legacy_tracked");
    expect(trackingOf("direct_stock", 4)).toBe("direct_stock");
    expect(trackingOf("recipe", null)).toBe("recipe");
  });

  it("never treats a kitchen counter as ingredient history", () => {
    expect(
      kitchenCounterNotes({
        fulfillmentMode: "kitchen_required",
        legacyStockCount: 3,
        mappedItemIsRecipeIngredient: true,
      })
    ).toEqual([
      "Este artículo entra como insumo de receta. No infieras que el contador de cocina representa esa cantidad.",
      kitchenCounterNoteText,
    ]);
  });

  it("refuses to invent an opening from a leftover nonzero counter", () => {
    expect(
      missingOpeningBlocker({
        tracking: "direct_stock",
        legacyStockCount: 6,
        hasOpeningReceipt: false,
      })
    ).toContain("no se copia ni se inventa");
    expect(
      missingOpeningBlocker({
        tracking: "direct_stock",
        legacyStockCount: 0,
        hasOpeningReceipt: false,
      })
    ).toBeNull();
  });
});
