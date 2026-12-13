import { Badge } from "@alina/ui/components/badge";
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
import { Clock, Trash2, Undo2 } from "lucide-react";

import { StatusBadge } from "./status-badge";
import type { ItemStatus, OrderStatus } from "./status-badge";

interface OrderItemData {
  deliveryStatus: string;
  fulfillmentMode: string;
  id: string;
  notes: string | null;
  preparationStatus: string;
  product: {
    name: string;
  };
  quantity: number;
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
  } | null;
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
  return (
    status === "pending" ||
    status === "in_progress" ||
    status === "ready" ||
    status === "partially_ready" ||
    status === "partially_delivered"
  );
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
    if (status === "ready" || status === "partially_ready") {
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
  let tableLabel = "Mesa";
  if (order.table?.label) {
    tableLabel = order.table.label;
  } else if (order.table) {
    tableLabel = `Mesa ${order.table.number}`;
  }

  return (
    <Card className={cn("w-full", className)}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <span>{tableLabel}</span>
            <StatusBadge status={order.status} variant="order" />
          </CardTitle>
          <div className="text-muted-foreground flex items-center gap-1 text-xs">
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
                <span className="text-muted-foreground font-medium">
                  {item.quantity}x
                </span>
                <div className="flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium">{item.product.name}</span>
                    {item.fulfillmentMode === "ready_to_serve" && (
                      <span className="rounded bg-green-500/15 px-1 py-0.5 text-[10px] text-green-700 dark:text-green-400">
                        Listo
                      </span>
                    )}
                  </div>
                  {item.notes ? (
                    <p className="text-muted-foreground text-xs italic">
                      {item.notes}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {role === "cocina" ? (
                  <StatusBadge
                    status={item.preparationStatus as ItemStatus}
                    variant="item"
                  />
                ) : (
                  <span className="text-muted-foreground">
                    ${formatPrice(item.unitPrice * item.quantity)}
                  </span>
                )}
                {(role === "mesera" || role === "admin") && (
                  <>
                    {item.deliveryStatus === "delivered" && (
                      <Badge
                        className="border-purple-500/30 bg-purple-500/15 text-purple-700 dark:text-purple-400"
                        variant="outline"
                      >
                        Entregado
                      </Badge>
                    )}
                    {item.deliveryStatus !== "delivered" &&
                      (item.preparationStatus === "ready" ||
                        item.fulfillmentMode === "ready_to_serve") && (
                        <Button
                          aria-label={`Entregar ${item.product.name}`}
                          onClick={() =>
                            onItemAction?.(
                              "markItemDelivered",
                              item.id,
                              order.id
                            )
                          }
                          size="sm"
                          variant="outline"
                        >
                          Entregar
                        </Button>
                      )}
                    {item.deliveryStatus === "delivered" && onItemAction && (
                      <Button
                        aria-label="Revertir entrega"
                        className="min-h-8 min-w-8"
                        onClick={() =>
                          onItemAction("unmarkItemDelivered", item.id, order.id)
                        }
                        size="sm"
                        variant="ghost"
                      >
                        <Undo2
                          aria-hidden="true"
                          className="size-3 text-amber-600"
                        />
                      </Button>
                    )}
                  </>
                )}
                {(role === "admin" || role === "mesera") &&
                  canEditOrder(order.status) &&
                  onItemAction && (
                    <Button
                      aria-label={`Quitar ${item.product.name}`}
                      className="min-h-8 min-w-8"
                      disabled={
                        role === "mesera" &&
                        item.preparationStatus !== "pending"
                      }
                      onClick={() =>
                        onItemAction("removeItem", item.id, order.id)
                      }
                      size="sm"
                      variant="ghost"
                    >
                      <Trash2
                        aria-hidden="true"
                        className="text-destructive size-3"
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
              onClick={() => action.onClick()}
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
