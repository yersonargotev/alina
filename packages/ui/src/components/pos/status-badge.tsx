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
    className:
      "bg-yellow-500/15 text-yellow-700 dark:text-yellow-400 border-yellow-500/30",
  },
  in_progress: {
    label: "En preparación",
    className:
      "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  },
  partially_ready: {
    label: "Parcialmente lista",
    className:
      "bg-lime-500/15 text-lime-700 dark:text-lime-400 border-lime-500/30",
  },
  ready: {
    label: "Lista",
    className:
      "bg-green-500/15 text-green-700 dark:text-green-400 border-green-500/30",
  },
  partially_delivered: {
    label: "Entrega parcial",
    className:
      "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
  },
  delivered: {
    label: "Entregada",
    className:
      "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
  },
  paid: {
    label: "Pagada",
    className:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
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
    className:
      "bg-yellow-500/15 text-yellow-700 dark:text-yellow-400 border-yellow-500/30",
  },
  preparing: {
    label: "Preparando",
    className:
      "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  },
  ready: {
    label: "Listo",
    className:
      "bg-green-500/15 text-green-700 dark:text-green-400 border-green-500/30",
  },
  delivered: {
    label: "Entregado",
    className:
      "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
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
