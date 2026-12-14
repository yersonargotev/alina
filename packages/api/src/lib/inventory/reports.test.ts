import { describe, expect, it } from "bun:test";

import { storeHour } from "@alina/db/store-time";

import {
  addMovementToBucket,
  bogotaPeriodBounds,
  classifyMovementReason,
  historicalMaterialMargin,
} from "./report-math";

describe("classifyMovementReason", () => {
  it("keeps waste and own consumption out of unexplained variance", () => {
    expect(classifyMovementReason("waste")).toBe("waste");
    expect(classifyMovementReason("own_consumption")).toBe("ownConsumption");
    expect(classifyMovementReason("stock_count_correction")).toBe(
      "unexplainedVariance"
    );
  });

  it("classifies operational inflows and outflows", () => {
    expect(classifyMovementReason("receipt")).toBe("receipts");
    expect(classifyMovementReason("sale")).toBe("sales");
    expect(classifyMovementReason("production_input")).toBe("productionInputs");
    expect(classifyMovementReason("production_output")).toBe(
      "productionOutputs"
    );
    expect(classifyMovementReason("portion_conversion_source")).toBe(
      "conversionSources"
    );
    expect(classifyMovementReason("portion_conversion_output")).toBe(
      "conversionOutputs"
    );
    expect(classifyMovementReason("removal_correction")).toBe(
      "returnsAndCorrections"
    );
  });
});

describe("historicalMaterialMargin", () => {
  it("uses the agreed amount and the original posted cost", () => {
    expect(historicalMaterialMargin("2500", "20.0000000000")).toEqual({
      marginOverMaterials: "2480",
      status: "complete",
    });
  });

  it("stays incomplete when the posted cost is unknown", () => {
    expect(historicalMaterialMargin("2500", null)).toEqual({
      marginOverMaterials: null,
      status: "incomplete",
    });
  });
});

describe("addMovementToBucket", () => {
  it("propagates incomplete value without inventing a complete total", () => {
    const first = addMovementToBucket(
      {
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
      },
      {
        conversionId: null,
        correctionId: null,
        id: "m1",
        lotId: null,
        orderItemId: null,
        productionId: null,
        quantity: "2.000000",
        receiptId: "r1",
        removalId: null,
        value: null,
      }
    );
    expect(first).toMatchObject({
      quantity: "2.000000",
      status: "incomplete",
      value: null,
      movementIds: ["m1"],
      receiptIds: ["r1"],
    });
    const later = addMovementToBucket(first, {
      conversionId: null,
      correctionId: null,
      id: "m2",
      lotId: null,
      orderItemId: null,
      productionId: null,
      quantity: "1.000000",
      receiptId: "r2",
      removalId: null,
      value: "10.0000000000",
    });
    expect(later.status).toBe("incomplete");
    expect(later.value).toBeNull();
    expect(later.quantity).toBe("3.000000");
  });
});

describe("bogotaPeriodBounds", () => {
  it("uses inclusive calendar days in America/Bogota", () => {
    const { start, endExclusive } = bogotaPeriodBounds(
      "2026-03-01",
      "2026-03-01"
    );
    expect(start.toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(endExclusive.toISOString()).toBe("2026-03-02T05:00:00.000Z");
  });
});

describe("storeHour", () => {
  it("reads the hour on the store's clock in America/Bogota", () => {
    expect(storeHour(new Date("2026-03-02T04:30:00.000Z"))).toBe(23);
    expect(storeHour(new Date("2026-03-02T05:10:00.000Z"))).toBe(0);
    expect(storeHour(new Date("2026-03-01T17:59:59.999Z"))).toBe(12);
  });
});
