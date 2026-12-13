import { db } from "@alina/db";
import { cashShift, encargo, encargoPayment } from "@alina/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";

import {
  encargoSnapshot,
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
import type { InventoryTransaction } from "./stock-item";
import { invalid } from "./validation";
import type { EncargoPaymentInput } from "./validation";

export function paymentSource(role: string): "caja" | "admin" {
  return role === "admin" ? "admin" : "caja";
}

export async function lockOpenCashShift(
  tx: InventoryTransaction,
  cashShiftId?: string
) {
  if (cashShiftId) {
    const [shift] = await tx
      .select()
      .from(cashShift)
      .where(eq(cashShift.id, cashShiftId))
      .for("update");
    if (!shift) {
      invalid("Turno de caja no encontrado");
    }
    if (shift.status !== "open") {
      invalid("El turno de caja no está abierto");
    }
    return shift;
  }
  const [shift] = await tx
    .select()
    .from(cashShift)
    .where(eq(cashShift.status, "open"))
    .for("update");
  if (!shift) {
    invalid("No hay un turno de caja abierto");
  }
  return shift;
}

async function recordEncargoPaymentTx(
  tx: InventoryTransaction,
  input: EncargoPaymentInput,
  actorId: string,
  role: string
) {
  const retry = await beginOrderOperation(tx, input.operationId, input);
  if (retry) {
    return encargoSnapshot.parse(retry);
  }
  const row = await lockEncargo(tx, input.encargoId);
  if (row.cancelledAt) {
    invalid("El encargo está cancelado");
  }
  if (row.handoverStatus === "completed") {
    invalid("El encargo ya fue entregado al cliente");
  }
  const shift = await lockOpenCashShift(tx, input.cashShiftId);
  const events = await tx
    .select({ amount: encargoPayment.amount, kind: encargoPayment.kind })
    .from(encargoPayment)
    .where(eq(encargoPayment.encargoId, row.id));
  const { netAmount } = monetaryTotals(events);
  const preview = await projectEncargoTx(tx, row);
  if (preview.payment.balance <= 0) {
    invalid("El encargo ya está pagado");
  }
  if (input.amount > preview.payment.balance) {
    invalid("El monto supera el saldo pendiente");
  }
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (Number.isNaN(occurredAt.getTime())) {
    invalid("La fecha del cobro no es válida");
  }
  const paidAmount = netAmount + input.amount;
  const [created] = await tx
    .insert(encargoPayment)
    .values({
      id: input.operationId,
      encargoId: row.id,
      kind: "payment",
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
    })
    .returning();
  if (!created) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al registrar el cobro",
    });
  }
  const [updated] = await tx
    .update(encargo)
    .set({
      paidAmount,
      paymentStatus: paymentStatus(row.totalAmount, paidAmount),
    })
    .where(eq(encargo.id, row.id))
    .returning();
  if (!updated) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Error al actualizar el saldo del encargo",
    });
  }
  const snapshot = await projectEncargoTx(tx, updated);
  await recordOrderOperation(tx, input.operationId, input, snapshot);
  return snapshot;
}

export async function recordEncargoPayment(
  input: EncargoPaymentInput,
  actorId: string,
  role: string
) {
  const previous = await previousOrderOperation(input.operationId, input);
  if (previous) {
    return encargoSnapshot.parse(previous);
  }
  return await db.transaction(
    async (tx) => await recordEncargoPaymentTx(tx, input, actorId, role)
  );
}
