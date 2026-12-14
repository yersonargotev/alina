import { db } from "@alina/db";
import {
  encargo,
  encargoPayment,
  encargoRefundAuthorization,
  order,
} from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";

import type { EventRecorder } from "../realtime-events";
import { Exact } from "./decimal";
import { applyPreparedChanges, preparedLineIds } from "./encargo-disposition";
import { lockOpenCashShift, paymentSource } from "./encargo-payments";
import {
  encargoSnapshot,
  handoverConflict,
  lockEncargo,
  monetaryTotals,
  paymentStatus,
  projectEncargoTx,
} from "./encargos";
import {
  beginOrderOperation,
  previousOrderOperation,
  recordOrderOperation,
} from "./order-operation";
import { lockOrder, releaseOrderItems } from "./reservations";
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type {
  EncargoAuthorizeRefundInput,
  EncargoCancelPreparedInput,
  EncargoCancelUnpreparedInput,
  EncargoExecuteRefundInput,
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

const cancelOrder = async (
  tx: InventoryTransaction,
  locked: typeof order.$inferSelect,
  realtime: EventRecorder
) => {
  await tx
    .update(order)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(order.id, locked.id));
  realtime.order({
    type: "order.status_changed",
    orderId: locked.id,
    from: locked.status,
    to: "cancelled",
    waitressId: locked.waitressId,
  });
};

async function loadEvents(tx: InventoryTransaction, encargoId: string) {
  return await tx
    .select()
    .from(encargoPayment)
    .where(eq(encargoPayment.encargoId, encargoId));
}

async function lockAuthorizations(tx: InventoryTransaction, encargoId: string) {
  return await tx
    .select()
    .from(encargoRefundAuthorization)
    .where(eq(encargoRefundAuthorization.encargoId, encargoId));
}

export async function supersedePendingAuthorizations(
  tx: InventoryTransaction,
  encargoId: string
) {
  const existing = await lockAuthorizations(tx, encargoId);
  for (const row of existing) {
    if (row.status !== "pending") {
      continue;
    }
    await tx
      .update(encargoRefundAuthorization)
      .set({ status: "superseded" })
      .where(eq(encargoRefundAuthorization.id, row.id));
  }
}

function assertUnprepared(
  snapshot: Awaited<ReturnType<typeof projectEncargoTx>>
) {
  const consumed = snapshot.reservations.some(
    (entry) => entry.status === "consumed"
  );
  const started = snapshot.productions.some((entry) => {
    if (entry.status === "in_progress") {
      return true;
    }
    if (!entry.outputQuantity) {
      return entry.status === "completed";
    }
    return !new Exact(entry.outputQuantity).lte(0);
  });
  if (consumed || started) {
    conflict(
      "El encargo ya tiene preparación o producción; use el flujo de disposición"
    );
  }
}

async function persistPaidAmount(
  tx: InventoryTransaction,
  row: typeof encargo.$inferSelect,
  netAmount: number
) {
  const [updated] = await tx
    .update(encargo)
    .set({
      paidAmount: netAmount,
      paymentStatus: paymentStatus(row.totalAmount, netAmount),
    })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!updated) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al actualizar el saldo del encargo",
    });
  }
  return updated;
}

export async function insertAuthorization(
  tx: InventoryTransaction,
  input: {
    amount: number;
    encargoId: string;
    id: string;
    reason: string;
    retainedAmount: number;
  },
  actorId: string,
  collectedAmount: number
) {
  if (input.amount > collectedAmount) {
    invalid("El monto de devolución supera lo cobrado");
  }
  await supersedePendingAuthorizations(tx, input.encargoId);
  const zeroRefund = input.amount === 0;
  const [created] = await tx
    .insert(encargoRefundAuthorization)
    .values({
      id: input.id,
      encargoId: input.encargoId,
      amount: input.amount,
      retainedAmount: input.retainedAmount,
      reason: input.reason,
      status: zeroRefund ? "executed" : "pending",
      authorizedBy: actorId,
      executedBy: zeroRefund ? actorId : null,
      executedAt: zeroRefund ? new Date() : null,
      executionOperationId: null,
    })
    .returning();
  if (!created) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al registrar la autorización de devolución",
    });
  }
  return created;
}

async function cancelUnpreparedTx(
  tx: InventoryTransaction,
  input: EncargoCancelUnpreparedInput,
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
  if (row.cancelledAt) {
    conflict("El encargo ya está cancelado");
  }
  handoverConflict(row);
  const snapshot = await projectEncargoTx(tx, row);
  assertUnprepared(snapshot);
  const events = await loadEvents(tx, row.id);
  const { collectedAmount, refundedAmount } = monetaryTotals(events);
  const refundable = collectedAmount - refundedAmount;
  if (input.refundAmount > refundable) {
    invalid("El monto de devolución supera lo cobrado");
  }
  await releaseOrderItems(
    tx,
    snapshot.agreement.lines.map((line) => line.orderItemId),
    actorId,
    "Cancelación de encargo sin preparar"
  );
  await cancelOrder(tx, replay.locked, realtime);
  const [cancelled] = await tx
    .update(encargo)
    .set({
      cancelledAt: new Date(),
      cancelledBy: actorId,
      cancellationReason: input.reason,
    })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!cancelled) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al cancelar el encargo",
    });
  }
  await insertAuthorization(
    tx,
    {
      id: input.operationId,
      encargoId: row.id,
      amount: input.refundAmount,
      retainedAmount: refundable - input.refundAmount,
      reason: input.reason,
    },
    actorId,
    refundable
  );
  const next = await persistPaidAmount(tx, cancelled, refundable);
  const result = await projectEncargoTx(tx, next);
  await recordOrderOperation(tx, input.operationId, input, result);
  return result;
}

export async function cancelUnpreparedEncargo(
  input: EncargoCancelUnpreparedInput,
  actorId: string,
  realtime: EventRecorder
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await cancelUnpreparedTx(tx, input, actorId, realtime)
  );
}

async function cancelPreparedTx(
  tx: InventoryTransaction,
  input: EncargoCancelPreparedInput,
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
  if (row.cancelledAt) {
    conflict("El encargo ya está cancelado");
  }
  handoverConflict(row);
  const snapshot = await projectEncargoTx(tx, row);
  const prepared = preparedLineIds(snapshot);
  if (!prepared.size) {
    invalid("Use la cancelación sin preparar para este encargo");
  }
  const remaining = new Map(
    snapshot.agreement.lines.map((line) => [line.orderItemId, 0])
  );
  const unpreparedIds = snapshot.agreement.lines
    .filter((line) => !prepared.has(line.orderItemId))
    .map((line) => line.orderItemId);
  await releaseOrderItems(
    tx,
    unpreparedIds,
    actorId,
    "Cancelación de encargo preparado"
  );
  await applyPreparedChanges(
    tx,
    snapshot,
    remaining,
    input.dispositions,
    actorId,
    row.id,
    input.operationId,
    null
  );
  const events = await loadEvents(tx, row.id);
  const { collectedAmount, refundedAmount } = monetaryTotals(events);
  const refundable = collectedAmount - refundedAmount;
  if (input.refundAmount > refundable) {
    invalid("El monto de devolución supera lo cobrado");
  }
  await cancelOrder(tx, replay.locked, realtime);
  const [cancelled] = await tx
    .update(encargo)
    .set({
      cancelledAt: new Date(),
      cancelledBy: actorId,
      cancellationReason: input.reason,
    })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!cancelled) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al cancelar el encargo",
    });
  }
  await insertAuthorization(
    tx,
    {
      id: input.operationId,
      encargoId: row.id,
      amount: input.refundAmount,
      retainedAmount: refundable - input.refundAmount,
      reason: input.reason,
    },
    actorId,
    refundable
  );
  const next = await persistPaidAmount(tx, cancelled, refundable);
  const result = await projectEncargoTx(tx, next);
  await recordOrderOperation(tx, input.operationId, input, result);
  return result;
}

export async function cancelPreparedEncargo(
  input: EncargoCancelPreparedInput,
  actorId: string,
  realtime: EventRecorder
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await cancelPreparedTx(tx, input, actorId, realtime)
  );
}

async function authorizeRefundTx(
  tx: InventoryTransaction,
  input: EncargoAuthorizeRefundInput,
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
  if (row.handoverStatus === "completed") {
    conflict("El encargo ya fue entregado al cliente");
  }
  const snapshot = await projectEncargoTx(tx, row);
  const events = await loadEvents(tx, row.id);
  const { collectedAmount, refundedAmount } = monetaryTotals(events);
  const refundable = row.cancelledAt
    ? collectedAmount - refundedAmount
    : snapshot.payment.excessAmount;
  if (!row.cancelledAt && refundable <= 0) {
    invalid("No hay excedente para devolver");
  }
  if (row.cancelledAt && snapshot.refundAuthorization?.status === "executed") {
    conflict("La devolución ya fue ejecutada");
  }
  if (input.amount > refundable) {
    invalid("El monto de devolución supera lo cobrado");
  }
  const previousRetained = row.cancelledAt
    ? 0
    : snapshot.payment.retainedAmount;
  await insertAuthorization(
    tx,
    {
      id: input.operationId,
      encargoId: row.id,
      amount: input.amount,
      retainedAmount: previousRetained + (refundable - input.amount),
      reason: input.reason,
    },
    actorId,
    row.cancelledAt ? refundable : previousRetained + refundable
  );
  const result = await projectEncargoTx(tx, row);
  await recordOrderOperation(tx, input.operationId, input, result);
  return result;
}

export async function authorizeEncargoRefund(
  input: EncargoAuthorizeRefundInput,
  actorId: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await authorizeRefundTx(tx, input, actorId)
  );
}

async function executeRefundTx(
  tx: InventoryTransaction,
  input: EncargoExecuteRefundInput,
  actorId: string,
  role: string
) {
  const retry = await beginOrderOperation(tx, input.operationId, input);
  if (retry) {
    return encargoSnapshot.parse(retry);
  }
  const [preview] = await tx
    .select()
    .from(encargoRefundAuthorization)
    .where(eq(encargoRefundAuthorization.id, input.authorizationId));
  if (!preview) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Autorización de devolución no encontrada",
    });
  }
  const row = await lockEncargo(tx, preview.encargoId);
  await lockOrder(tx, row.orderId);
  if (row.handoverStatus === "completed") {
    conflict("El encargo ya fue entregado al cliente");
  }
  const [authorization] = await tx
    .select()
    .from(encargoRefundAuthorization)
    .where(eq(encargoRefundAuthorization.id, input.authorizationId));
  if (!authorization) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Autorización de devolución no encontrada",
    });
  }
  if (authorization.status === "superseded") {
    conflict("La autorización ya no está vigente");
  }
  if (authorization.status === "executed") {
    conflict("La autorización ya fue ejecutada");
  }
  if (authorization.amount !== input.amount) {
    conflict("La autorización no coincide con el monto");
  }
  if (authorization.amount === 0) {
    invalid("Esta autorización no requiere ejecución de caja");
  }
  const events = await loadEvents(tx, row.id);
  const { collectedAmount, refundedAmount, netAmount } = monetaryTotals(events);
  const refundable = collectedAmount - refundedAmount;
  if (input.amount > refundable) {
    invalid("El monto de devolución supera lo cobrado");
  }
  const shift = await lockOpenCashShift(tx, input.cashShiftId);
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (Number.isNaN(occurredAt.getTime())) {
    invalid("La fecha de la devolución no es válida");
  }
  const [created] = await tx
    .insert(encargoPayment)
    .values({
      id: input.operationId,
      encargoId: row.id,
      kind: "refund",
      amount: input.amount,
      paymentMethod: input.paymentMethod,
      occurredAt,
      actorId,
      source: paymentSource(role),
      cashShiftId: shift.id,
      collectionChannel: input.collectionChannel,
      collectorName: input.collectorName ?? null,
      collectorUserId: input.collectorUserId ?? null,
      reference: input.reference ?? null,
      authorizationId: authorization.id,
    })
    .returning();
  if (!created) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al registrar la devolución",
    });
  }
  const [executed] = await tx
    .update(encargoRefundAuthorization)
    .set({
      status: "executed",
      executedBy: actorId,
      executedAt: new Date(),
      executionOperationId: input.operationId,
    })
    .where(eq(encargoRefundAuthorization.id, authorization.id))
    .returning();
  if (!executed) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al cerrar la autorización de devolución",
    });
  }
  const updated = await persistPaidAmount(tx, row, netAmount - input.amount);
  const snapshot = await projectEncargoTx(tx, updated);
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function executeEncargoRefund(
  input: EncargoExecuteRefundInput,
  actorId: string,
  role: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await executeRefundTx(tx, input, actorId, role)
  );
}
