import { describe, expect, it } from "bun:test";

import { estimateMaterials } from "./estimate";

describe("estimateMaterials", () => {
  it("computes material cost and margin over materials from known averages", () => {
    const estimate = estimateMaterials(
      [
        { itemId: "flour", quantity: "100" },
        { itemId: "box", quantity: "1" },
      ],
      new Map([
        ["flour", { averageCost: "2.5", status: "complete" }],
        ["box", { averageCost: "10", status: "complete" }],
      ]),
      1000
    );
    expect(estimate).toEqual({
      status: "complete",
      materialCost: "260.0000000000",
      marginOverMaterials: "740",
      lines: [
        {
          itemId: "flour",
          quantity: "100",
          status: "complete",
          unitCost: "2.5",
          value: "250.0000000000",
        },
        {
          itemId: "box",
          quantity: "1",
          status: "complete",
          unitCost: "10",
          value: "10.0000000000",
        },
      ],
    });
  });

  it("propagates incomplete costs without inventing a complete average", () => {
    const estimate = estimateMaterials(
      [
        { itemId: "flour", quantity: "100" },
        { itemId: "box", quantity: "1" },
      ],
      new Map([
        ["flour", { averageCost: null, status: "incomplete" }],
        ["box", { averageCost: "10", status: "complete" }],
      ]),
      1000
    );
    expect(estimate.status).toBe("incomplete");
    expect(estimate.materialCost).toBeNull();
    expect(estimate.marginOverMaterials).toBeNull();
    expect(estimate.lines[0]).toMatchObject({
      itemId: "flour",
      status: "incomplete",
      value: null,
    });
  });
});
