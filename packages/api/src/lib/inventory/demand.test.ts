import { describe, expect, it } from "bun:test";

import {
  aggregateDemand,
  compatibilityIdentity,
  detectRecipeCycle,
  resolveLineComponents,
} from "./demand";
import type { RecipeRevisionDemand } from "./demand";

const flourRevision = (
  overrides: Partial<RecipeRevisionDemand> = {}
): RecipeRevisionDemand => ({
  productId: "product-a",
  revisionId: "revision-a",
  yieldQuantity: "1",
  outputItemId: "output-a",
  components: [
    { itemId: "flour", quantity: "100", role: "ingredient" },
    { itemId: "sugar", quantity: "20", role: "ingredient" },
    { itemId: "box", quantity: "1", role: "packaging" },
  ],
  optionEffects: [
    {
      modifierId: "extra-sugar",
      kind: "extra",
      targetItemId: null,
      itemId: "sugar",
      quantity: "5",
      role: "ingredient",
    },
    {
      modifierId: "no-box",
      kind: "remove",
      targetItemId: "box",
      itemId: null,
      quantity: null,
      role: null,
    },
    {
      modifierId: "oat-flour",
      kind: "substitute",
      targetItemId: "flour",
      itemId: "oats",
      quantity: "90",
      role: "ingredient",
    },
  ],
  ...overrides,
});

describe("compatibilityIdentity", () => {
  it("distinguishes a default offering from a custom option set", () => {
    expect(compatibilityIdentity("cake", [])).toBe("cake:");
    expect(compatibilityIdentity("cake", ["chocolate", "nuts"])).toBe(
      "cake:chocolate,nuts"
    );
    expect(compatibilityIdentity("cake", ["nuts", "chocolate"])).toBe(
      compatibilityIdentity("cake", ["chocolate", "nuts"])
    );
  });
});

describe("detectRecipeCycle", () => {
  it("rejects a prepared component that consumes its own output", () => {
    expect(detectRecipeCycle("dough", ["dough"], new Map())).toBe(true);
  });

  it("rejects mutually nested prepared components", () => {
    expect(
      detectRecipeCycle("filling", ["shell"], new Map([["shell", ["filling"]]]))
    ).toBe(true);
  });

  it("allows a prepared component that does not cycle", () => {
    expect(
      detectRecipeCycle(
        "cake",
        ["flour", "filling"],
        new Map([["filling", ["cream"]]])
      )
    ).toBe(false);
  });
});

describe("resolveLineComponents", () => {
  it("applies extras, removals, and substitutions", () => {
    const extras = resolveLineComponents(flourRevision(), ["extra-sugar"]);
    expect(extras).toEqual(
      expect.arrayContaining([
        { itemId: "sugar", quantity: "25", role: "ingredient" },
        { itemId: "box", quantity: "1", role: "packaging" },
      ])
    );
    const removed = resolveLineComponents(flourRevision(), ["no-box"]);
    expect(removed.some((row) => row.itemId === "box")).toBe(false);
    const swapped = resolveLineComponents(flourRevision(), ["oat-flour"]);
    expect(swapped.some((row) => row.itemId === "flour")).toBe(false);
    expect(swapped).toEqual(
      expect.arrayContaining([
        { itemId: "oats", quantity: "90", role: "ingredient" },
      ])
    );
  });
});

describe("aggregateDemand", () => {
  it("aggregates shared items across lines before rounding", () => {
    const revision = flourRevision({
      components: [
        { itemId: "flour", quantity: "0.333333", role: "ingredient" },
      ],
      optionEffects: [],
    });
    const demand = aggregateDemand(
      [
        { productId: "product-a", quantity: 2, modifierIds: [] },
        { productId: "product-a", quantity: 1, modifierIds: [] },
      ],
      new Map([["product-a", revision]])
    );
    expect(demand).toEqual([{ itemId: "flour", quantity: "0.999999" }]);
  });

  it("sorts item ids so later posters can lock in order", () => {
    const revision = flourRevision();
    const demand = aggregateDemand(
      [{ productId: "product-a", quantity: 1, modifierIds: [] }],
      new Map([["product-a", revision]])
    );
    expect(demand.map((row) => row.itemId)).toEqual(["box", "flour", "sugar"]);
  });

  it("keeps integer sale quantities while scaling fractional recipes", () => {
    const revision = flourRevision({
      yieldQuantity: "8",
      components: [{ itemId: "flour", quantity: "240", role: "ingredient" }],
      optionEffects: [],
    });
    expect(
      aggregateDemand(
        [{ productId: "product-a", quantity: 1, modifierIds: [] }],
        new Map([["product-a", revision]])
      )
    ).toEqual([{ itemId: "flour", quantity: "30.000000" }]);
  });

  it("rounds once after aggregating a repeating yield conversion", () => {
    const revision = flourRevision({
      yieldQuantity: "3",
      components: [{ itemId: "milk", quantity: "1", role: "ingredient" }],
      optionEffects: [],
    });
    expect(
      aggregateDemand(
        [{ productId: "product-a", quantity: 1, modifierIds: [] }],
        new Map([["product-a", revision]])
      )
    ).toEqual([{ itemId: "milk", quantity: "0.333333" }]);
  });
});
