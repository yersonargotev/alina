import { Badge } from "@alina/ui/components/badge";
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

export function paymentTone(status: "unpaid" | "partial" | "paid") {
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
  ok: "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  pay: "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-400",
  wait: "border-blue-500/30 bg-blue-500/15 text-blue-700 dark:text-blue-400",
  stop: "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-400",
} as const;

export function StateBadge({
  label,
  tone,
}: {
  label: string;
  tone: keyof typeof STATE_TONE;
}) {
  return (
    <Badge className={STATE_TONE[tone]} variant="outline">
      {label}
    </Badge>
  );
}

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
        <dd className="font-medium">{money(totalAmount)}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">Abonado</dt>
        <dd>{money(collectedAmount ?? paidAmount)}</dd>
      </div>
      {refundedAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Devuelto</dt>
          <dd>{money(refundedAmount)}</dd>
        </div>
      ) : null}
      {allocatedAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">
            Asignado a cantidades activas
          </dt>
          <dd>{money(allocatedAmount)}</dd>
        </div>
      ) : null}
      {retainedAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Retenido por cancelación</dt>
          <dd>{money(retainedAmount)}</dd>
        </div>
      ) : null}
      {excessAmount ? (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Excedente</dt>
          <dd>{money(excessAmount)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">Saldo</dt>
        <dd className="font-semibold">{money(balance)}</dd>
      </div>
    </dl>
  );
}
