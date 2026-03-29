import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Separator } from "@alina/ui/components/separator";
import { cn, formatPrice, getElapsedTime } from "@alina/ui/lib/utils";
import { Clock, Trash2 } from "lucide-react";

import { type ItemStatus, type OrderStatus, StatusBadge } from "./status-badge";

interface OrderItemData {
  id: string;
  notes: string | null;
  product: {
    name: string;
  };
  quantity: number;
  status: ItemStatus;
  unitPrice: number;
}

interface OrderData {
  createdAt: Date | string;
  id: string;
  items: OrderItemData[];
  notes: string | null;
  status: OrderStatus;
  table: {
    label: string | null;
    number: number;
  };
  waitress: {
    name: string;
  };
}

interface OrderAction {
  label: string;
  onClick: () => void;
  variant?: "default" | "destructive" | "ghost" | "outline" | "secondary";
}

type UserRole = "admin" | "caja" | "cocina" | "mesera";

interface OrderCardProps {
  className?: string;
  onAction?: (action: string, orderId: string) => void;
  onItemAction?: (action: string, itemId: string, orderId: string) => void;
  order: OrderData;
  role: UserRole;
}

function canEditOrder(status: OrderStatus): boolean {
  return status === "pending" || status === "in_progress" || status === "ready";
}

/**
 * Returns available actions based on order status and user role.
 */
const getActions = (
  order: OrderData,
  role: UserRole,
  onAction?: (action: string, orderId: string) => void
): OrderAction[] => {
  if (!onAction) {
    return [];
  }

  const actions: OrderAction[] = [];
  const { status } = order;
  const fire = (action: string) => () => onAction(action, order.id);

  if (role === "mesera" || role === "admin") {
    if (status === "ready") {
      actions.push({
        label: "Marcar entregada",
        onClick: fire("markDelivered"),
      });
    }
    if (status === "pending") {
      actions.push({
        label: "Cancelar",
        onClick: fire("cancel"),
        variant: "destructive",
      });
    }
  }

  if ((role === "caja" || role === "admin") && status === "delivered") {
    actions.push({
      label: "Cobrar",
      onClick: fire("processPayment"),
    });
  }

  if (role === "admin" && status === "in_progress") {
    actions.push({
      label: "Cancelar",
      onClick: fire("cancel"),
      variant: "destructive",
    });
  }

  if ((role === "admin" || role === "mesera") && canEditOrder(status)) {
    actions.push({
      label: "Agregar ítems",
      onClick: fire("addItems"),
      variant: "outline",
    });
  }

  return actions;
};

/**
 * Displays an order summary card with table, waitress, status,
 * items list, timestamps, and role-based action buttons.
 */
export function OrderCard({
  order,
  role,
  onAction,
  onItemAction,
  className,
}: OrderCardProps) {
  const actions = getActions(order, role, onAction);
  const elapsed = getElapsedTime(order.createdAt);
  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;

  return (
    <Card className={cn("w-full", className)}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <span>{tableLabel}</span>
            <StatusBadge status={order.status} variant="order" />
          </CardTitle>
          <div className="flex items-center gap-1 text-muted-foreground text-xs">
            <Clock aria-hidden="true" className="size-3" />
            <span>{elapsed}</span>
          </div>
        </div>
        <p className="text-muted-foreground text-xs">
          Mesera: {order.waitress.name}
        </p>
      </CardHeader>

      <Separator />

      <CardContent>
        <ul className="space-y-1.5">
          {order.items.map((item) => (
            <li
              className="flex items-start justify-between gap-2 text-xs"
              key={item.id}
            >
              <div className="flex flex-1 items-start gap-2">
                <span className="font-medium text-muted-foreground">
                  {item.quantity}x
                </span>
                <div className="flex-1">
                  <span className="font-medium">{item.product.name}</span>
                  {item.notes ? (
                    <p className="text-muted-foreground text-xs italic">
                      {item.notes}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {role === "cocina" ? (
                  <StatusBadge status={item.status} variant="item" />
                ) : (
                  <span className="text-muted-foreground">
                    ${formatPrice(item.unitPrice * item.quantity)}
                  </span>
                )}
                {(role === "admin" || role === "mesera") &&
                  canEditOrder(order.status) &&
                  onItemAction && (
                    <Button
                      aria-label={`Quitar ${item.product.name}`}
                      className="min-h-8 min-w-8"
                      disabled={role === "mesera" && item.status !== "pending"}
                      onClick={() =>
                        onItemAction("removeItem", item.id, order.id)
                      }
                      size="sm"
                      variant="ghost"
                    >
                      <Trash2
                        aria-hidden="true"
                        className="size-3 text-destructive"
                      />
                    </Button>
                  )}
              </div>
            </li>
          ))}
        </ul>
        {order.notes ? (
          <>
            <Separator className="my-2" />
            <p className="text-muted-foreground text-xs italic">
              Nota: {order.notes}
            </p>
          </>
        ) : null}
      </CardContent>

      {actions.length > 0 ? (
        <CardFooter className="gap-2">
          {actions.map((action) => (
            <Button
              key={action.label}
              onClick={action.onClick}
              size="sm"
              variant={action.variant ?? "default"}
            >
              {action.label}
            </Button>
          ))}
        </CardFooter>
      ) : null}
    </Card>
  );
}

export type { OrderAction, OrderCardProps, OrderData, OrderItemData, UserRole };
