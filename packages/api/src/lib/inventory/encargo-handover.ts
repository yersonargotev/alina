import { db } from "@alina/db";
import {
  encargo,
  encargoHandoverEvent,
  order,
  orderItem,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { deriveOrderStatus } from "../order-state-machine";
import type { EventRecorder } from "../realtime-events";
import {
  assertRevisionCurrent,
  encargoSnapshot,
  handoverConflict,
  lockEncargo,
  projectEncargoTx,
} from "./encargos";
import {
  beginOrderOperation,
  previousOrderOperation,
  recordOrderOperation,
} from "./order-operation";
import {
  consumeEligibleReservations,
  lockOrder,
  repairCommitments,
} from "./reservations";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type {
  EncargoCompleteHandoverInput,
  EncargoDispatchInput,
} from "./validation";

function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

async function replayOrLock(
  tx: InventoryTransaction,
  operationId: string,
  input: unknown,
  encargoId: string
) {
  const retry = await beginOrderOperation(tx, operationId, input);
  if (retry) {
    return { snapshot: encargoSnapshot.parse(retry), row: null };
  }
  const row = await lockEncargo(tx, encargoId);
  const locked = await lockOrder(tx, row.orderId);
  return { snapshot: null, row, locked };
}

function outputItemIds(
  snapshot: ReturnType<typeof encargoSnapshot.parse>,
  orderItemId: string
) {
  return new Set(
    snapshot.productions
      .filter((row) => row.orderItemId === orderItemId)
      .map((row) => row.outputItemId)
  );
}

function eligibleTargets(
  snapshot: ReturnType<typeof encargoSnapshot.parse>
): { itemId: string; orderItemId: string }[] {
  const targets: { itemId: string; orderItemId: string }[] = [];
  const seen = new Set<string>();
  for (const line of snapshot.agreement.lines) {
    const outputs = outputItemIds(snapshot, line.orderItemId);
    const recipe = Boolean(line.recipeRevisionId);
    for (const row of snapshot.reservations) {
      if (row.orderItemId !== line.orderItemId) {
        continue;
      }
      if (row.status !== "active" && row.status !== "shortage") {
        continue;
      }
      if (recipe && !outputs.has(row.itemId)) {
        continue;
      }
      const key = `${row.orderItemId}:${row.itemId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      targets.push({ itemId: row.itemId, orderItemId: row.orderItemId });
    }
  }
  return targets;
}

function assertReadyForHandover(
  snapshot: ReturnType<typeof encargoSnapshot.parse>
) {
  for (const line of snapshot.agreement.lines) {
    const recipe = Boolean(line.recipeRevisionId);
    const eligible = snapshot.reservations.filter((row) => {
      if (row.orderItemId !== line.orderItemId) {
        return false;
      }
      if (row.status !== "active" && row.status !== "shortage") {
        return false;
      }
      if (recipe) {
        return outputItemIds(snapshot, line.orderItemId).has(row.itemId);
      }
      return true;
    });
    if (eligible.some((row) => row.status === "shortage")) {
      conflict("Stock elegible insuficiente para entregar");
    }
    if (recipe && !eligible.some((row) => row.status === "active")) {
      conflict("El producto asignado aún no está listo para entregar");
    }
  }
}

async function repairAssignedStock(
  tx: InventoryTransaction,
  snapshot: ReturnType<typeof encargoSnapshot.parse>,
  actorId: string
) {
  const itemIds = [
    ...new Set(
      snapshot.reservations
        .filter((row) =>
          snapshot.agreement.lines.some(
            (line) => line.orderItemId === row.orderItemId
          )
        )
        .map((row) => row.itemId)
    ),
  ].toSorted();
  for (const itemId of itemIds) {
    await repairCommitments(tx, itemId, actorId);
  }
}

async function markCurrentLinesDelivered(
  tx: InventoryTransaction,
  locked: typeof order.$inferSelect,
  orderItemIds: string[],
  realtime: EventRecorder
) {
  const orderId = locked.id;
  if (orderItemIds.length) {
    await tx
      .update(orderItem)
      .set({ deliveryStatus: "delivered" })
      .where(inArray(orderItem.id, orderItemIds));
  }
  const items = await tx
    .select({
      deliveryStatus: orderItem.deliveryStatus,
      fulfillmentMode: orderItem.fulfillmentMode,
      preparationStatus: orderItem.preparationStatus,
    })
    .from(orderItem)
    .where(and(eq(orderItem.orderId, orderId), isNull(orderItem.removedAt)));
  const derivedStatus = deriveOrderStatus(items);
  await tx
    .update(order)
    .set({ status: derivedStatus, updatedAt: new Date() })
    .where(eq(order.id, orderId));
  realtime.order({
    type: "order.status_changed",
    orderId,
    from: locked.status,
    to: derivedStatus,
    waitressId: locked.waitressId,
  });
}

async function insertHandoverEvent(
  tx: InventoryTransaction,
  input: {
    actorId: string;
    encargoId: string;
    kind: "dispatch" | "complete";
    notes?: string;
    operationId: string;
  }
) {
  const [created] = await tx
    .insert(encargoHandoverEvent)
    .values({
      id: input.operationId,
      encargoId: input.encargoId,
      kind: input.kind,
      operationId: input.operationId,
      actorId: input.actorId,
      notes: input.notes ?? null,
    })
    .returning();
  if (!created) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al registrar la entrega",
    });
  }
  return created;
}

async function dispatchEncargoTx(
  tx: InventoryTransaction,
  input: EncargoDispatchInput,
  actorId: string
) {
  const replay = await replayOrLock(
    tx,
    input.operationId,
    input,
    input.encargoId
  );
  if (replay.snapshot) {
    return replay.snapshot;
  }
  const { row } = replay;
  if (!row) {
    throw new Error("Encargo lock returned no row");
  }
  handoverConflict(row);
  assertRevisionCurrent(row, input.expectedRevisionId);
  if (row.fulfillmentChannel !== "delivery") {
    invalid("El despacho aplica solo a domicilio");
  }
  if (row.handoverStatus === "dispatched") {
    conflict("El encargo ya fue despachado");
  }
  const snapshot = await projectEncargoTx(tx, row);
  if (snapshot.preparation.status !== "ready") {
    conflict("El encargo aún no está listo para despachar");
  }
  await insertHandoverEvent(tx, {
    actorId,
    encargoId: row.id,
    kind: "dispatch",
    notes: input.notes,
    operationId: input.operationId,
  });
  const [updated] = await tx
    .update(encargo)
    .set({
      handoverStatus: "dispatched",
      dispatchedAt: new Date(),
      dispatchedBy: actorId,
    })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!updated) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al despachar el encargo",
    });
  }
  const result = await projectEncargoTx(tx, updated);
  await recordOrderOperation(tx, input.operationId, input, result);
  return result;
}

export async function dispatchEncargo(
  input: EncargoDispatchInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await dispatchEncargoTx(tx, input, actorId)
  );
}

async function completeEncargoHandoverTx(
  tx: InventoryTransaction,
  input: EncargoCompleteHandoverInput,
  actorId: string,
  realtime: EventRecorder
) {
  const replay = await replayOrLock(
    tx,
    input.operationId,
    input,
    input.encargoId
  );
  if (replay.snapshot) {
    return replay.snapshot;
  }
  const { row } = replay;
  if (!row) {
    throw new Error("Encargo lock returned no row");
  }
  handoverConflict(row);
  assertRevisionCurrent(row, input.expectedRevisionId);
  const opened = await projectEncargoTx(tx, row);
  if (opened.refundAuthorization?.status === "pending") {
    conflict("Hay una devolución pendiente de ejecutar");
  }
  if (opened.payment.balance !== 0) {
    invalid("El encargo tiene saldo pendiente");
  }
  if (opened.preparation.status !== "ready") {
    conflict("El encargo aún no está listo para entregar");
  }
  await repairAssignedStock(tx, opened, actorId);
  const snapshot = await projectEncargoTx(tx, row);
  if (snapshot.payment.balance !== 0) {
    invalid("El encargo tiene saldo pendiente");
  }
  assertReadyForHandover(snapshot);
  const targets = eligibleTargets(snapshot);
  await consumeEligibleReservations(tx, targets, actorId);
  await markCurrentLinesDelivered(
    tx,
    replay.locked,
    snapshot.agreement.lines.map((line) => line.orderItemId),
    realtime
  );
  await insertHandoverEvent(tx, {
    actorId,
    encargoId: row.id,
    kind: "complete",
    notes: input.notes,
    operationId: input.operationId,
  });
  const [updated] = await tx
    .update(encargo)
    .set({
      handoverStatus: "completed",
      completedAt: new Date(),
      completedBy: actorId,
    })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!updated) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al completar la entrega",
    });
  }
  const result = await projectEncargoTx(tx, updated);
  await recordOrderOperation(tx, input.operationId, input, result);
  return result;
}

export async function completeEncargoHandover(
  input: EncargoCompleteHandoverInput,
  actorId: string,
  realtime: EventRecorder
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await completeEncargoHandoverTx(tx, input, actorId, realtime)
  );
}
