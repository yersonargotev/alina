import { describe, expect, it } from "bun:test";

import { shouldNotifyItemsAdded } from "./use-order-notifications";

describe("shouldNotifyItemsAdded", () => {
  it("does not emit items_added for orders that were just created", () => {
    const knownOrderIds = new Set<string>();
    const recentlyCreatedOrderIds = new Set(["order-1"]);

    const result = shouldNotifyItemsAdded(
      knownOrderIds,
      recentlyCreatedOrderIds,
      "order-1"
    );

    expect(result).toBeFalse();
  });

  it("emits items_added only for already known orders", () => {
    const knownOrderIds = new Set(["order-2"]);
    const recentlyCreatedOrderIds = new Set<string>();

    const result = shouldNotifyItemsAdded(
      knownOrderIds,
      recentlyCreatedOrderIds,
      "order-2"
    );

    expect(result).toBeTrue();
  });

  it("does not emit items_added for completely unknown orders", () => {
    const knownOrderIds = new Set<string>();
    const recentlyCreatedOrderIds = new Set<string>();

    const result = shouldNotifyItemsAdded(
      knownOrderIds,
      recentlyCreatedOrderIds,
      "order-3"
    );

    expect(result).toBeFalse();
  });
});
