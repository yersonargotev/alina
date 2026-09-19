import {
  type orderItem,
  orderItemModifier,
  orderItemRecipe,
  production,
  productionOutput,
  stockItem,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { businessDate } from "./balance";
import { Exact, quantityString } from "./decimal";
import { type InventoryTransaction, recordRemovalOn } from "./operations";
import { completeProductionOn, startProductionOn } from "./production";
import { releaseOrderItems } from "./reservations";
import type {
  PreparedDispositionInput,
  ProductionCompleteInput,
} from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

async function assignedProduction(
  tx: InventoryTransaction,
  orderItemId: string
) {
  const [row] = await tx
    .select()
    .from(production)
    .where(eq(production.assignedOrderItemId, orderItemId))
    .for("update");
  return row ?? null;
}

async function recipeBinding(tx: InventoryTransaction, orderItemId: string) {
  const [row] = await tx
    .select()
    .from(orderItemRecipe)
    .where(eq(orderItemRecipe.orderItemId, orderItemId));
  return row ?? null;
}

async function modifierIdsFor(tx: InventoryTransaction, orderItemId: string) {
  const rows = await tx
    .select()
    .from(orderItemModifier)
    .where(eq(orderItemModifier.orderItemId, orderItemId));
  return rows
    .map((row) => row.modifierId)
    .filter((id): id is string => Boolean(id))
    .sort((left, right) => left.localeCompare(right));
}

export async function startRecipePreparation(
  tx: InventoryTransaction,
  item: typeof orderItem.$inferSelect,
  actorId: string,
  operationId: string
) {
  const binding = await recipeBinding(tx, item.id);
  if (!binding) {
    return;
  }
  await startProductionOn(
    tx,
    {
      operationId,
      productId: item.productId,
      recipeRevisionId: binding.recipeRevisionId,
      quantity: item.quantity,
      modifierIds: await modifierIdsFor(tx, item.id),
      assignedOrderItemId: item.id,
    },
    actorId
  );
}

function defaultLots(
  outputItem: typeof stockItem.$inferSelect,
  outputQuantity: string
): ProductionCompleteInput["lots"] {
  if (new Exact(outputQuantity).isZero() || !outputItem.lotTracked) {
    return [];
  }
  return [
    {
      label: "Pedido",
      quantity: quantityString(new Exact(outputQuantity)),
      receivedDate: businessDate(),
      expiryDate: null,
    },
  ];
}

export async function completeRecipePreparation(
  tx: InventoryTransaction,
  item: typeof orderItem.$inferSelect,
  actorId: string,
  operationId: string,
  outputQuantity?: string,
  lots?: ProductionCompleteInput["lots"]
) {
  const binding = await recipeBinding(tx, item.id);
  if (!binding) {
    return;
  }
  let assigned = await assignedProduction(tx, item.id);
  if (!assigned) {
    await startRecipePreparation(tx, item, actorId, operationId);
    assigned = await assignedProduction(tx, item.id);
  }
  if (!assigned) {
    throw new Error("Recipe preparation did not record production");
  }
  if (assigned.status === "completed") {
    return;
  }
  const [outputItem] = await tx
    .select()
    .from(stockItem)
    .where(eq(stockItem.id, assigned.outputItemId));
  if (!outputItem) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Artículo producido no encontrado",
    });
  }
  const quantity = outputQuantity ?? assigned.quantity;
  await completeProductionOn(
    tx,
    {
      operationId,
      productionId: assigned.id,
      outputQuantity: quantity,
      lots: lots ?? defaultLots(outputItem, quantity),
    },
    actorId
  );
}

export async function ensureRecipeOutput(
  tx: InventoryTransaction,
  item: typeof orderItem.$inferSelect,
  actorId: string,
  operationId: string
) {
  const binding = await recipeBinding(tx, item.id);
  if (!binding) {
    return;
  }
  await completeRecipePreparation(tx, item, actorId, operationId);
}

async function applyDisposition(
  tx: InventoryTransaction,
  assigned: typeof production.$inferSelect,
  allocations: PreparedDispositionInput["allocations"],
  actorId: string
) {
  const outputs = await tx
    .select()
    .from(productionOutput)
    .where(eq(productionOutput.productionId, assigned.id));
  const expected = new Exact(assigned.outputQuantity ?? "0");
  let allocated = new Exact(0);
  for (const row of allocations) {
    allocated = allocated.add(row.quantity);
    if (row.destination === "another_sale") {
      continue;
    }
    const lotId =
      row.lotId ?? outputs.find((output) => output.lotId)?.lotId ?? null;
    await recordRemovalOn(
      tx,
      {
        operationId: crypto.randomUUID(),
        itemId: assigned.outputItemId,
        lotId,
        quantity: row.quantity,
        reason: row.destination === "waste" ? "waste" : "own_consumption",
      },
      actorId
    );
  }
  if (!allocated.eq(expected) && expected.gt(0)) {
    conflict("Los destinos no coinciden con la cantidad preparada");
  }
}

export async function cancelRecipeOrderItems(
  tx: InventoryTransaction,
  items: (typeof orderItem.$inferSelect)[],
  actorId: string,
  reason: string,
  dispositions: PreparedDispositionInput[] = []
) {
  const byItem = new Map(
    dispositions.map((row) => [row.orderItemId, row.allocations])
  );
  const completed: {
    allocations: PreparedDispositionInput["allocations"];
    assigned: typeof production.$inferSelect;
  }[] = [];
  for (const item of items) {
    const binding = await recipeBinding(tx, item.id);
    if (!binding) {
      continue;
    }
    const assigned = await assignedProduction(tx, item.id);
    if (!assigned) {
      continue;
    }
    if (assigned.status === "in_progress") {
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
      continue;
    }
    completed.push({
      assigned,
      allocations: byItem.get(item.id) ?? [
        {
          destination: "another_sale",
          quantity: assigned.outputQuantity ?? "0",
          lotId: null,
        },
      ],
    });
  }
  await releaseOrderItems(
    tx,
    items.map((item) => item.id),
    actorId,
    reason
  );
  for (const row of completed) {
    if (new Exact(row.assigned.outputQuantity ?? "0").gt(0)) {
      await applyDisposition(tx, row.assigned, row.allocations, actorId);
    }
  }
}
