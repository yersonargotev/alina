import { ToneBadge } from "@alina/ui/components/data-list";
import type { Tone } from "@alina/ui/lib/tone";
import { formatPrice } from "@alina/ui/lib/utils";

export const CONFIRMATION_LABEL = "Confirmado";
export const PREPARATION_LABEL = "Preparación pendiente";
export const HANDOVER_LABEL = "Entrega pendiente";
export const DISPATCHED_LABEL = "Despachado, sin entregar";
export const COMPLETED_HANDOVER_LABEL = "Entregado al cliente";
export const PAYMENT_LABEL = "Pago pendiente";
export const CANCELLED_LABEL = "Cancelado";
export const REFUND_PENDING_LABEL = "Devolución pendiente";
export const EXCESS_LABEL = "Excedente por devolver";
export const RETAINED_LABEL = "Retenido por cancelación";

export function handoverLabel(status: "pending" | "dispatched" | "completed") {
  if (status === "completed") {
    return COMPLETED_HANDOVER_LABEL;
  }
  if (status === "dispatched") {
    return DISPATCHED_LABEL;
  }
  return HANDOVER_LABEL;
}

export function handoverTone(
  status: "pending" | "dispatched" | "completed"
): keyof typeof STATE_TONE {
  if (status === "completed") {
    return "ok";
  }
  if (status === "dispatched") {
    return "pay";
  }
  return "wait";
}

export function paymentLabel(status: "unpaid" | "partial" | "paid") {
  if (status === "paid") {
    return "Pagado";
  }
  if (status === "partial") {
    return "Pago parcial";
  }
  return PAYMENT_LABEL;
}

export function paymentTone(
  status: "unpaid" | "partial" | "paid"
): keyof typeof STATE_TONE {
  return status === "paid" ? "ok" : "pay";
}

export function methodLabel(method: "efectivo" | "tarjeta" | "transferencia") {
  if (method === "tarjeta") {
    return "Tarjeta";
  }
  if (method === "transferencia") {
    return "Transferencia";
  }
  return "Efectivo";
}

export function formatEventTime(value: Date | string) {
  const date = typeof value === "string" ? new Date(value) : value;
  return date.toLocaleString("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function preparationLabel(
  status: "pending" | "scheduled" | "in_progress" | "ready",
  covered = true
) {
  if (status === "ready") {
    return "Listo";
  }
  if (status === "in_progress") {
    return "En preparación";
  }
  if (status === "scheduled") {
    return covered ? "Programado" : "Programado con faltante";
  }
  return PREPARATION_LABEL;
}

export function preparationTone(
  status: "pending" | "scheduled" | "in_progress" | "ready",
  covered = true
): keyof typeof STATE_TONE {
  if (status === "ready") {
    return "ok";
  }
  if (status === "scheduled" && !covered) {
    return "pay";
  }
  return "wait";
}

export function money(amount: number) {
  return `$${formatPrice(amount)}`;
}

export function channelLabel(channel: "pickup" | "delivery") {
  return channel === "delivery" ? "Domicilio" : "Recoger en tienda";
}

const STATE_TONE = {
  ok: "success",
  pay: "warning",
  wait: "info",
  stop: "destructive",
} as const satisfies Record<string, Tone>;

export function StateBadge({
  label,
  tone,
}: {
  label: string;
  tone: keyof typeof STATE_TONE;
}) {
  return <ToneBadge tone={STATE_TONE[tone]}>{label}</ToneBadge>;
}

/** The one money badge an encargo shows: refunds and excess win over payment */
export function moneyState({
  payment,
  pendingRefund,
}: {
  payment: {
    excessAmount: number;
    retainedAmount: number;
    status: "unpaid" | "partial" | "paid";
  };
  pendingRefund: boolean;
}): { label: string; tone: keyof typeof STATE_TONE } {
  if (pendingRefund) {
    return { label: REFUND_PENDING_LABEL, tone: "pay" };
  }
  if (payment.excessAmount > 0) {
    return { label: EXCESS_LABEL, tone: "pay" };
  }
  if (payment.retainedAmount > 0) {
    return { label: RETAINED_LABEL, tone: "ok" };
  }
  return {
    label: paymentLabel(payment.status),
    tone: paymentTone(payment.status),
  };
}

/** Native selects styled like `Input` (44px, pill) */
export const NATIVE_SELECT_CLASS =
  "border-input bg-card rounded-control focus-visible:border-ring focus-visible:ring-ring/50 h-11 w-full min-w-0 border px-4 text-base outline-none focus-visible:ring-2 md:text-sm";

/** A bordered history or detail entry inside a surface */
export const ENTRY_CLASS = "border-border rounded-lg border px-3 py-2";

export function PaymentSummary({
  allocatedAmount,
  balance,
  collectedAmount,
  excessAmount,
  paidAmount,
  refundedAmount,
  retainedAmount,
  totalAmount,
}: {
  allocatedAmount?: number;
  balance: number;
  collectedAmount?: number;
  excessAmount?: number;
  paidAmount: number;
  refundedAmount?: number;
  retainedAmount?: number;
  totalAmount: number;
}) {
  return (
    <dl className="grid gap-1 text-sm">
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">Total</dt>
        <dd className="font-medium whitespace-nowrap tabular-nums">
          {money(totalAmount)}
        </dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">Abonado</dt>
        <dd className="whitespace-nowrap tabular-nums">
          {money(collectedAmount ?? paidAmount)}
        </dd>
      </div>
      {refundedAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Devuelto</dt>
          <dd className="whitespace-nowrap tabular-nums">
            {money(refundedAmount)}
          </dd>
        </div>
      ) : null}
      {allocatedAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">
            Asignado a cantidades activas
          </dt>
          <dd className="whitespace-nowrap tabular-nums">
            {money(allocatedAmount)}
          </dd>
        </div>
      ) : null}
      {retainedAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Retenido por cancelación</dt>
          <dd className="whitespace-nowrap tabular-nums">
            {money(retainedAmount)}
          </dd>
        </div>
      ) : null}
      {excessAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Excedente</dt>
          <dd className="whitespace-nowrap tabular-nums">
            {money(excessAmount)}
          </dd>
        </div>
      ) : null}
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">Saldo</dt>
        <dd className="font-semibold whitespace-nowrap tabular-nums">
          {money(balance)}
        </dd>
      </div>
    </dl>
  );
}
