import { TRPCError } from "@trpc/server";

type OrderStatus =
  | "pending"
  | "in_progress"
  | "ready"
  | "delivered"
  | "paid"
  | "cancelled";

type OrderItemStatus = "pending" | "preparing" | "ready";

type Role = "admin" | "mesera" | "cocina" | "caja";

/**
 * Valid order status transitions and which roles can perform them.
 *
 * pending → in_progress (auto, when first item starts preparing)
 * in_progress → ready (auto, when all items are ready)
 * ready → delivered (mesera)
 * delivered → paid (caja)
 * pending → cancelled (mesera, admin)
 * in_progress → cancelled (admin only)
 */
export const ORDER_TRANSITIONS: Record<
  OrderStatus,
  Partial<Record<OrderStatus, Role[]>>
> = {
  pending: {
    in_progress: ["admin", "cocina"],
    cancelled: ["admin", "mesera"],
  },
  in_progress: {
    ready: ["admin", "cocina"],
    cancelled: ["admin"],
  },
  ready: {
    delivered: ["admin", "mesera"],
    in_progress: ["admin", "mesera"],
  },
  delivered: {
    paid: ["admin", "caja"],
  },
  paid: {},
  cancelled: {},
};

/**
 * Valid order item status transitions.
 * pending → preparing (cocina, admin)
 * preparing → ready (cocina, admin)
 */
const ITEM_TRANSITIONS: Record<
  OrderItemStatus,
  Partial<Record<OrderItemStatus, Role[]>>
> = {
  pending: {
    preparing: ["admin", "cocina"],
  },
  preparing: {
    ready: ["admin", "cocina"],
  },
  ready: {},
};

export function validateOrderTransition(
  currentStatus: OrderStatus,
  targetStatus: OrderStatus,
  userRole: Role
): void {
  const allowed = ORDER_TRANSITIONS[currentStatus]?.[targetStatus];

  if (!allowed) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Transición inválida: ${currentStatus} → ${targetStatus}`,
    });
  }

  if (!allowed.includes(userRole)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Rol '${userRole}' no puede realizar la transición ${currentStatus} → ${targetStatus}`,
    });
  }
}

export function validateItemTransition(
  currentStatus: OrderItemStatus,
  targetStatus: OrderItemStatus,
  userRole: Role
): void {
  const allowed = ITEM_TRANSITIONS[currentStatus]?.[targetStatus];

  if (!allowed) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Transición de ítem inválida: ${currentStatus} → ${targetStatus}`,
    });
  }

  if (!allowed.includes(userRole)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Rol '${userRole}' no puede realizar la transición de ítem ${currentStatus} → ${targetStatus}`,
    });
  }
}

/** Returns true if items can be added or removed from an order in the given status */
export function canEditOrder(status: OrderStatus): boolean {
  return status === "pending" || status === "in_progress" || status === "ready";
}

/** Check if an order can be cancelled by a given role */
export function canCancel(currentStatus: OrderStatus, userRole: Role): boolean {
  const allowed = ORDER_TRANSITIONS[currentStatus]?.cancelled;
  return !!allowed && allowed.includes(userRole);
}
