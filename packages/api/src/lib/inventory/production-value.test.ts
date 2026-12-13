import { describe, expect, it } from "bun:test";

import {
  allocateConversionValue,
  allocateProductionValue,
} from "./production-value";

describe("allocateProductionValue", () => {
  it("keeps consumed value as loss when actual output is zero", () => {
    expect(
      allocateProductionValue({
        consumedValue: "12.5000000000",
        lots: [],
        outputQuantity: "0",
      })
    ).toEqual({
      incomplete: false,
      lossValue: "12.5000000000",
      outputValue: "0.0000000000",
      outputs: [],
      unitCost: null,
    });
  });

  it("does not divide by a zero yield when valuation is incomplete", () => {
    expect(
      allocateProductionValue({
        consumedValue: null,
        lots: [],
        outputQuantity: "0",
      })
    ).toEqual({
      incomplete: true,
      lossValue: null,
      outputValue: null,
      outputs: [],
      unitCost: null,
    });
  });

  it("reconciles lot values to consumed material with residual on the last lot", () => {
    const allocated = allocateProductionValue({
      consumedValue: "10.0000000000",
      lots: [{ quantity: "2" }, { quantity: "1" }],
      outputQuantity: "3",
    });
    expect(allocated.incomplete).toBe(false);
    expect(allocated.lossValue).toBe("0.0000000000");
    expect(allocated.outputValue).toBe("10.0000000000");
    expect(allocated.unitCost).toBe("3.3333333333");
    expect(allocated.outputs[0]?.value).toBe("6.6666666666");
    expect(allocated.outputs[1]?.value).toBe("3.3333333334");
    const total = allocated.outputs.reduce(
      (sum, share) => sum + Number(share.value),
      0
    );
    expect(total).toBeCloseTo(10, 10);
  });

  it("propagates incomplete consumed value to every output share", () => {
    const allocated = allocateProductionValue({
      consumedValue: null,
      lots: [{ quantity: "4" }],
      outputQuantity: "4",
    });
    expect(allocated).toEqual({
      incomplete: true,
      lossValue: null,
      outputValue: null,
      outputs: [{ quantity: "4.000000", unitCost: null, value: null }],
      unitCost: null,
    });
  });
});

describe("allocateConversionValue", () => {
  it("transfers the full source value when no loss is recorded", () => {
    const allocated = allocateConversionValue({
      consumedValue: "10.0000000000",
      lossQuantity: "0",
      lots: [{ quantity: "7" }],
      outputQuantity: "7",
    });
    expect(allocated.lossValue).toBe("0.0000000000");
    expect(allocated.outputValue).toBe("10.0000000000");
    expect(allocated.outputs[0]?.value).toBe("10.0000000000");
  });

  it("keeps rounding residual on the last output lot after explicit loss", () => {
    const allocated = allocateConversionValue({
      consumedValue: "10.0000000000",
      lossQuantity: "1",
      lots: [{ quantity: "2" }, { quantity: "1" }],
      outputQuantity: "3",
    });
    expect(allocated.incomplete).toBe(false);
    expect(allocated.lossValue).toBe("2.5000000000");
    expect(allocated.outputValue).toBe("7.5000000000");
    expect(allocated.outputs[0]?.value).toBe("5.0000000000");
    expect(allocated.outputs[1]?.value).toBe("2.5000000000");
    const total = allocated.outputs.reduce(
      (sum, share) => sum + Number(share.value),
      Number(allocated.lossValue)
    );
    expect(total).toBeCloseTo(10, 10);
  });

  it("propagates incomplete source valuation through explicit loss", () => {
    expect(
      allocateConversionValue({
        consumedValue: null,
        lossQuantity: "1",
        lots: [{ quantity: "3" }],
        outputQuantity: "3",
      })
    ).toEqual({
      incomplete: true,
      lossValue: null,
      outputValue: null,
      outputs: [{ quantity: "3.000000", unitCost: null, value: null }],
      unitCost: null,
    });
  });
});
