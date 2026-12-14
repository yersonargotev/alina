import { Badge } from "@alina/ui/components/badge";
import { cn } from "@alina/ui/lib/utils";

type OrderStatus =
  | "pending"
  | "in_progress"
  | "partially_ready"
  | "ready"
  | "partially_delivered"
  | "delivered"
  | "paid"
  | "cancelled";

type ItemStatus = "pending" | "preparing" | "ready" | "delivered";

interface StatusBadgeProps {
  className?: string;
  status: OrderStatus | ItemStatus;
  variant: "item" | "order";
}

const ORDER_STATUS_CONFIG: Record<
  OrderStatus,
  { className: string; label: string }
> = {
  pending: {
    label: "Pendiente",
    className: "bg-warning-soft text-warning border-warning-line",
  },
  in_progress: {
    label: "En preparación",
    className: "bg-info-soft text-info border-info-line",
  },
  partially_ready: {
    label: "Parcialmente lista",
    className: "bg-success-soft text-success border-success-line border-dashed",
  },
  ready: {
    label: "Lista",
    className: "bg-success-soft text-success border-success-line",
  },
  partially_delivered: {
    label: "Entrega parcial",
    className: "bg-brand-soft text-brand border-brand-line border-dashed",
  },
  delivered: {
    label: "Entregada",
    className: "bg-brand-soft text-brand border-brand-line",
  },
  paid: {
    label: "Pagada",
    className: "bg-muted text-foreground border-border",
  },
  cancelled: {
    label: "Cancelada",
    className: "bg-destructive/10 text-destructive border-destructive/30",
  },
};

const ITEM_STATUS_CONFIG: Record<
  ItemStatus,
  { className: string; label: string }
> = {
  pending: {
    label: "Pendiente",
    className: "bg-warning-soft text-warning border-warning-line",
  },
  preparing: {
    label: "Preparando",
    className: "bg-info-soft text-info border-info-line",
  },
  ready: {
    label: "Listo",
    className: "bg-success-soft text-success border-success-line",
  },
  delivered: {
    label: "Entregado",
    className: "bg-brand-soft text-brand border-brand-line",
  },
};

/**
 * Displays order or item status with a color-coded badge.
 */
export function StatusBadge({ status, variant, className }: StatusBadgeProps) {
  const config =
    variant === "order"
      ? ORDER_STATUS_CONFIG[status as OrderStatus]
      : ITEM_STATUS_CONFIG[status as ItemStatus];

  if (!config) {
    return null;
  }

  return (
    <Badge className={cn(config.className, className)} variant="outline">
      {config.label}
    </Badge>
  );
}

export type { ItemStatus, OrderStatus, StatusBadgeProps };
