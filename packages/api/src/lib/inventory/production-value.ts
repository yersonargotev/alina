import { costString, Exact, quantityString } from "./decimal";
import { invalid } from "./validation";

export interface OutputLotShare {
  quantity: string;
  unitCost: string | null;
  value: string | null;
}

export interface ProductionValueAllocation {
  incomplete: boolean;
  lossValue: string | null;
  outputs: OutputLotShare[];
  outputValue: string | null;
  unitCost: string | null;
}

export function allocateProductionValue(input: {
  consumedValue: string | null;
  lots: { quantity: string }[];
  outputQuantity: string;
}): ProductionValueAllocation {
  const outputQuantity = new Exact(input.outputQuantity);
  if (outputQuantity.isNegative()) {
    invalid("La cantidad obtenida no puede ser negativa");
  }
  const shares = input.lots.map((lot) => ({
    quantity: quantityString(new Exact(lot.quantity)),
  }));
  if (outputQuantity.isZero()) {
    if (shares.length > 0) {
      invalid("La producción sin producto no admite lotes de salida");
    }
    return {
      incomplete: input.consumedValue === null,
      lossValue:
        input.consumedValue === null
          ? null
          : costString(new Exact(input.consumedValue)),
      outputValue: input.consumedValue === null ? null : "0.0000000000",
      outputs: [],
      unitCost: null,
    };
  }
  if (shares.length === 0) {
    shares.push({ quantity: quantityString(outputQuantity) });
  }
  let lotTotal = new Exact(0);
  for (const share of shares) {
    lotTotal = lotTotal.add(share.quantity);
  }
  if (!lotTotal.eq(outputQuantity)) {
    invalid("Los lotes no coinciden con la cantidad obtenida");
  }
  if (input.consumedValue === null) {
    return {
      incomplete: true,
      lossValue: null,
      outputValue: null,
      outputs: shares.map((share) => ({
        quantity: share.quantity,
        unitCost: null,
        value: null,
      })),
      unitCost: null,
    };
  }
  const consumed = new Exact(input.consumedValue);
  const unitCost = costString(consumed.div(outputQuantity).toDecimalPlaces(10));
  let remainder = consumed;
  const outputs: OutputLotShare[] = [];
  for (const [index, share] of shares.entries()) {
    const last = index === shares.length - 1;
    const value = last
      ? remainder
      : consumed
          .mul(share.quantity)
          .div(outputQuantity)
          .toDecimalPlaces(10, Exact.ROUND_DOWN);
    if (!last) {
      remainder = remainder.sub(value);
    }
    outputs.push({
      quantity: share.quantity,
      unitCost,
      value: costString(value),
    });
  }
  return {
    incomplete: false,
    lossValue: "0.0000000000",
    outputValue: costString(consumed),
    outputs,
    unitCost,
  };
}

export function allocateConversionValue(input: {
  consumedValue: string | null;
  lossQuantity: string;
  lots: { quantity: string }[];
  outputQuantity: string;
}): ProductionValueAllocation {
  const lossQuantity = new Exact(input.lossQuantity);
  if (lossQuantity.isNegative()) {
    invalid("La pérdida no puede ser negativa");
  }
  const outputQuantity = new Exact(input.outputQuantity);
  if (outputQuantity.isZero()) {
    return allocateProductionValue({
      consumedValue: input.consumedValue,
      lots: input.lots,
      outputQuantity: input.outputQuantity,
    });
  }
  if (lossQuantity.isZero()) {
    return allocateProductionValue({
      consumedValue: input.consumedValue,
      lots: input.lots,
      outputQuantity: input.outputQuantity,
    });
  }
  if (input.consumedValue === null) {
    const allocated = allocateProductionValue({
      consumedValue: null,
      lots: input.lots,
      outputQuantity: input.outputQuantity,
    });
    return { ...allocated, lossValue: null };
  }
  const consumed = new Exact(input.consumedValue);
  const accounted = outputQuantity.add(lossQuantity);
  const outputValue = consumed
    .mul(outputQuantity)
    .div(accounted)
    .toDecimalPlaces(10, Exact.ROUND_DOWN);
  const allocated = allocateProductionValue({
    consumedValue: costString(outputValue),
    lots: input.lots,
    outputQuantity: input.outputQuantity,
  });
  return {
    ...allocated,
    lossValue: costString(consumed.sub(outputValue)),
  };
}
