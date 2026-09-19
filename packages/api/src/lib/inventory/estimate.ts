import { costString, Exact } from "./decimal";
import type { AggregatedDemand } from "./demand";

export interface ComponentCost {
  averageCost: string | null;
  status: "complete" | "incomplete";
}

export interface MaterialEstimateLine {
  itemId: string;
  quantity: string;
  status: "complete" | "incomplete";
  unitCost: string | null;
  value: string | null;
}

export interface MaterialEstimate {
  lines: MaterialEstimateLine[];
  marginOverMaterials: string | null;
  materialCost: string | null;
  status: "complete" | "incomplete";
}

export function estimateMaterials(
  demand: readonly AggregatedDemand[],
  costs: ReadonlyMap<string, ComponentCost>,
  sellingAmountMinor: string | number
): MaterialEstimate {
  const lines: MaterialEstimateLine[] = [];
  let materialCost = new Exact(0);
  let incomplete = false;
  for (const row of demand) {
    const cost = costs.get(row.itemId);
    if (!cost || cost.status === "incomplete" || cost.averageCost === null) {
      incomplete = true;
      lines.push({
        itemId: row.itemId,
        quantity: row.quantity,
        status: "incomplete",
        unitCost: cost?.averageCost ?? null,
        value: null,
      });
      continue;
    }
    const value = new Exact(row.quantity).mul(cost.averageCost);
    materialCost = materialCost.add(value);
    lines.push({
      itemId: row.itemId,
      quantity: row.quantity,
      status: "complete",
      unitCost: cost.averageCost,
      value: costString(value.toDecimalPlaces(10)),
    });
  }
  if (incomplete) {
    return {
      lines,
      marginOverMaterials: null,
      materialCost: null,
      status: "incomplete",
    };
  }
  const roundedCost = costString(materialCost.toDecimalPlaces(10));
  const margin = new Exact(sellingAmountMinor).sub(roundedCost);
  return {
    lines,
    marginOverMaterials: margin.toString(),
    materialCost: roundedCost,
    status: "complete",
  };
}
