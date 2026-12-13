import {
  encargoDisposition,
  orderItem,
  production,
  productionOutput,
  stockItem,
  stockLot,
} from "@alina/db/schema";
import type { EncargoPreparedEffect } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";

import { businessDate } from "./balance";
import { Exact, quantityString } from "./decimal";
import { lotEligibility } from "./eligibility";
import type { EncargoSnapshot } from "./encargos";
import { recordRemovalOn } from "./operations";
import { completeProductionOn } from "./production";
import { releaseReservedQuantity } from "./reservations";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type { PreparedDispositionInput } from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

export function preparedLineIds(snapshot: EncargoSnapshot) {
  const ids = new Set<string>();
  for (const row of snapshot.reservations) {
    if (row.status === "consumed") {
      ids.add(row.orderItemId);
    }
  }
  for (const row of snapshot.productions) {
    if (!row.orderItemId) {
      continue;
    }
    if (row.status === "in_progress") {
      ids.add(row.orderItemId);
      continue;
    }
    if (!row.outputQuantity) {
      if (row.status === "completed") {
        ids.add(row.orderItemId);
      }
      continue;
    }
    if (!new Exact(row.outputQuantity).lte(0)) {
      ids.add(row.orderItemId);
    }
  }
  return ids;
}

export function actualOutputQuantity(
  snapshot: EncargoSnapshot,
  orderItemId: string
) {
  let total = new Exact(0);
  for (const row of snapshot.productions) {
    if (row.orderItemId !== orderItemId || !row.outputQuantity) {
      continue;
    }
    total = total.add(row.outputQuantity);
  }
  return total;
}

export function reservedOutputQuantity(
  snapshot: EncargoSnapshot,
  orderItemId: string
) {
  const outputIds = new Set(
    snapshot.productions
      .filter((row) => row.orderItemId === orderItemId)
      .map((row) => row.outputItemId)
  );
  let total = new Exact(0);
  for (const row of snapshot.reservations) {
    if (
      row.orderItemId !== orderItemId ||
      !outputIds.has(row.itemId) ||
      (row.status !== "active" && row.status !== "shortage")
    ) {
      continue;
    }
    total = total.add(row.quantity);
  }
  return total;
}

export function affectedOutputQuantity(
  snapshot: EncargoSnapshot,
  orderItemId: string,
  remainingQuantity: number
) {
  const extra = reservedOutputQuantity(snapshot, orderItemId).sub(
    remainingQuantity
  );
  return extra.gt(0) ? extra : new Exact(0);
}

export function lineInProgress(snapshot: EncargoSnapshot, orderItemId: string) {
  return snapshot.productions.some(
    (row) => row.orderItemId === orderItemId && row.status === "in_progress"
  );
}

function allocationsFor(
  dispositions: PreparedDispositionInput[],
  orderItemId: string
) {
  return dispositions.find((row) => row.orderItemId === orderItemId)
    ?.allocations;
}

function allocatedTotal(
  allocations: PreparedDispositionInput["allocations"] | undefined
) {
  let total = new Exact(0);
  for (const row of allocations ?? []) {
    if (new Exact(row.quantity).lte(0)) {
      invalid("La cantidad dispuesta debe ser positiva");
    }
    total = total.add(row.quantity);
  }
  return total;
}

export function assertDispositionCoverage(
  snapshot: EncargoSnapshot,
  remainingByItem: Map<string, number>,
  dispositions: PreparedDispositionInput[]
) {
  const seen = new Set<string>();
  for (const row of dispositions) {
    if (seen.has(row.orderItemId)) {
      invalid("Disposición duplicada para el mismo ítem");
    }
    seen.add(row.orderItemId);
    const remaining = remainingByItem.get(row.orderItemId);
    if (remaining === undefined) {
      invalid("La disposición no corresponde a una cantidad afectada");
    }
    const affected = affectedOutputQuantity(
      snapshot,
      row.orderItemId,
      remaining
    );
    if (affected.lte(0)) {
      invalid("No hay producto preparado para disponer en este ítem");
    }
    if (!allocatedTotal(row.allocations).eq(affected)) {
      conflict("Los destinos no coinciden con la cantidad preparada afectada");
    }
  }
  for (const [orderItemId, remaining] of remainingByItem) {
    const affected = affectedOutputQuantity(snapshot, orderItemId, remaining);
    if (affected.lte(0)) {
      continue;
    }
    if (!allocationsFor(dispositions, orderItemId)) {
      conflict("Este ítem ya tiene preparación; use el flujo de disposición");
    }
  }
}

async function outputLots(tx: InventoryTransaction, productionId: string) {
  const rows = await tx
    .select({
      lotId: productionOutput.lotId,
      quantity: productionOutput.quantity,
      label: stockLot.label,
      expiryDate: stockLot.expiryDate,
    })
    .from(productionOutput)
    .leftJoin(stockLot, eq(stockLot.id, productionOutput.lotId))
    .where(eq(productionOutput.productionId, productionId));
  return rows;
}

export async function preparedEffectsFor(
  tx: InventoryTransaction,
  snapshot: EncargoSnapshot,
  remainingByItem: Map<string, number>
): Promise<EncargoPreparedEffect[]> {
  const effects: EncargoPreparedEffect[] = [];
  const asOf = businessDate();
  for (const [orderItemId, remainingQuantity] of remainingByItem) {
    const productionRow = snapshot.productions.find(
      (row) => row.orderItemId === orderItemId
    );
    const inProgress = lineInProgress(snapshot, orderItemId);
    const actual = actualOutputQuantity(snapshot, orderItemId);
    const affected = affectedOutputQuantity(
      snapshot,
      orderItemId,
      remainingQuantity
    );
    if (!(inProgress || actual.gt(0) || affected.gt(0))) {
      continue;
    }
    const lots = productionRow ? await outputLots(tx, productionRow.id) : [];
    const [output] = productionRow
      ? await tx
          .select()
          .from(stockItem)
          .where(eq(stockItem.id, productionRow.outputItemId))
      : [];
    const existingQty =
      snapshot.agreement.lines.find((line) => line.orderItemId === orderItemId)
        ?.quantity ?? remainingQuantity;
    let productionStatus: EncargoPreparedEffect["productionStatus"] = "none";
    if (inProgress) {
      productionStatus = "in_progress";
    } else if (productionRow) {
      productionStatus = "completed";
    }
    effects.push({
      orderItemId,
      productName:
        snapshot.agreement.lines.find(
          (line) => line.orderItemId === orderItemId
        )?.productName ??
        productionRow?.productName ??
        orderItemId,
      productionStatus,
      remainingQuantity,
      actualOutputQuantity: quantityString(actual),
      affectedOutputQuantity: quantityString(affected),
      consumedLoss: inProgress && remainingQuantity < existingQty,
      lots: lots.map((lot) => ({
        lotId: lot.lotId,
        lotLabel: lot.label ?? null,
        expiryDate: lot.expiryDate ?? null,
        quantity: lot.quantity,
        eligible: output
          ? lotEligibility(output, { expiryDate: lot.expiryDate }, asOf) ===
            "eligible"
          : false,
      })),
    });
  }
  return effects;
}

async function recordDisposition(
  tx: InventoryTransaction,
  input: {
    actorId: string;
    destination: "another_sale" | "waste" | "own_consumption" | "consumed_loss";
    encargoId: string;
    itemId: string;
    lotId: string | null;
    operationId: string;
    orderItemId: string;
    productionId: string | null;
    quantity: string;
    removalId: string | null;
    revisionId: string | null;
  }
) {
  await tx.insert(encargoDisposition).values({
    encargoId: input.encargoId,
    revisionId: input.revisionId,
    operationId: input.operationId,
    orderItemId: input.orderItemId,
    productionId: input.productionId,
    itemId: input.itemId,
    lotId: input.lotId,
    destination: input.destination,
    quantity: input.quantity,
    removalId: input.removalId,
    actorId: input.actorId,
  });
}

async function abortInProgress(
  tx: InventoryTransaction,
  snapshot: EncargoSnapshot,
  orderItemId: string,
  remainingQuantity: number,
  actorId: string,
  encargoId: string,
  operationId: string,
  revisionId: string | null
) {
  const assigned = snapshot.productions.find(
    (row) => row.orderItemId === orderItemId && row.status === "in_progress"
  );
  if (!assigned) {
    return false;
  }
  await completeProductionOn(
    tx,
    {
      operationId: crypto.randomUUID(),
      productionId: assigned.id,
      outputQuantity: "0",
      lots: [],
    },
    actorId
  );
  if (remainingQuantity > 0) {
    await tx
      .update(production)
      .set({ assignedOrderItemId: null })
      .where(eq(production.id, assigned.id));
    await tx
      .update(orderItem)
      .set({ preparationStatus: "pending" })
      .where(eq(orderItem.id, orderItemId));
  }
  await recordDisposition(tx, {
    actorId,
    destination: "consumed_loss",
    encargoId,
    itemId: assigned.outputItemId,
    lotId: null,
    operationId,
    orderItemId,
    productionId: assigned.id,
    quantity: "0.000000",
    removalId: null,
    revisionId,
  });
  return true;
}

async function applyAllocations(
  tx: InventoryTransaction,
  snapshot: EncargoSnapshot,
  orderItemId: string,
  allocations: PreparedDispositionInput["allocations"],
  actorId: string,
  encargoId: string,
  operationId: string,
  revisionId: string | null
) {
  const assigned = snapshot.productions.find(
    (row) => row.orderItemId === orderItemId && row.status === "completed"
  );
  if (!assigned) {
    invalid("No hay producción terminada para disponer");
  }
  const [outputItem] = await tx
    .select()
    .from(stockItem)
    .where(eq(stockItem.id, assigned.outputItemId))
    .for("update");
  if (!outputItem) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Artículo producido no encontrado",
    });
  }
  const lots = await outputLots(tx, assigned.id);
  const defaultLotId = lots.find((lot) => lot.lotId)?.lotId ?? null;
  const asOf = businessDate();
  const reason = "Disposición de encargo preparado";
  for (const row of allocations) {
    const lotId = row.lotId ?? defaultLotId;
    if (outputItem.lotTracked && !lotId) {
      invalid("Indique el lote del producto preparado");
    }
    if (row.destination === "another_sale") {
      const lot = lotId
        ? await tx
            .select()
            .from(stockLot)
            .where(eq(stockLot.id, lotId))
            .then((rows) => rows[0] ?? null)
        : null;
      if (lot && lotEligibility(outputItem, lot, asOf) !== "eligible") {
        conflict("El producto retenido no es elegible para otra venta");
      }
      await releaseReservedQuantity(
        tx,
        orderItemId,
        assigned.outputItemId,
        lotId,
        row.quantity,
        actorId,
        reason
      );
      await recordDisposition(tx, {
        actorId,
        destination: "another_sale",
        encargoId,
        itemId: assigned.outputItemId,
        lotId,
        operationId,
        orderItemId,
        productionId: assigned.id,
        quantity: quantityString(new Exact(row.quantity)),
        removalId: null,
        revisionId,
      });
      continue;
    }
    await releaseReservedQuantity(
      tx,
      orderItemId,
      assigned.outputItemId,
      lotId,
      row.quantity,
      actorId,
      reason
    );
    const removalId = crypto.randomUUID();
    await recordRemovalOn(
      tx,
      {
        operationId: removalId,
        itemId: assigned.outputItemId,
        lotId,
        quantity: row.quantity,
        reason: row.destination === "waste" ? "waste" : "own_consumption",
      },
      actorId
    );
    await recordDisposition(tx, {
      actorId,
      destination: row.destination,
      encargoId,
      itemId: assigned.outputItemId,
      lotId,
      operationId,
      orderItemId,
      productionId: assigned.id,
      quantity: quantityString(new Exact(row.quantity)),
      removalId,
      revisionId,
    });
  }
}

export async function applyPreparedChanges(
  tx: InventoryTransaction,
  snapshot: EncargoSnapshot,
  remainingByItem: Map<string, number>,
  dispositions: PreparedDispositionInput[],
  actorId: string,
  encargoId: string,
  operationId: string,
  revisionId: string | null
) {
  assertDispositionCoverage(snapshot, remainingByItem, dispositions);
  const itemIds = [
    ...new Set(
      snapshot.productions
        .filter((row) => remainingByItem.has(row.orderItemId ?? ""))
        .map((row) => row.outputItemId)
    ),
  ].toSorted();
  for (const itemId of itemIds) {
    await tx
      .select({ id: stockItem.id })
      .from(stockItem)
      .where(eq(stockItem.id, itemId))
      .for("update");
  }
  let needsProduction = false;
  for (const [orderItemId, remaining] of remainingByItem) {
    if (lineInProgress(snapshot, orderItemId)) {
      const aborted = await abortInProgress(
        tx,
        snapshot,
        orderItemId,
        remaining,
        actorId,
        encargoId,
        operationId,
        revisionId
      );
      needsProduction ||= aborted && remaining > 0;
      continue;
    }
    const allocations = allocationsFor(dispositions, orderItemId);
    if (!allocations) {
      continue;
    }
    await applyAllocations(
      tx,
      snapshot,
      orderItemId,
      allocations,
      actorId,
      encargoId,
      operationId,
      revisionId
    );
  }
  return { needsProduction };
}
