import { TRPCError } from "@trpc/server";

export type FulfillmentMode = "kitchen_required" | "ready_to_serve";
export type PreparationStatus = "pending" | "preparing" | "ready";
export type DeliveryStatus = "pending" | "delivered";
export type OrderStatus =
  | "pending"
  | "in_progress"
  | "partially_ready"
  | "ready"
  | "partially_delivered"
  | "delivered"
  | "paid"
  | "cancelled";
export type Role = "admin" | "mesera" | "cocina" | "caja";

export interface DeriveInput {
  deliveryStatus: DeliveryStatus;
  fulfillmentMode: FulfillmentMode;
  preparationStatus: PreparationStatus;
}

export const isItemReadyForDelivery = (item: DeriveInput): boolean =>
  item.preparationStatus === "ready";

export const deriveOrderStatus = (items: DeriveInput[]): OrderStatus => {
  if (items.length === 0) {
    return "pending";
  }

  const allDelivered = items.every((i) => i.deliveryStatus === "delivered");
  if (allDelivered) {
    return "delivered";
  }

  const someDelivered = items.some((i) => i.deliveryStatus === "delivered");
  if (someDelivered) {
    return "partially_delivered";
  }

  const allReady = items.every((i) => isItemReadyForDelivery(i));
  if (allReady) {
    return "ready";
  }

  const someReady = items.some((i) => isItemReadyForDelivery(i));
  if (someReady) {
    return "partially_ready";
  }

  const anyPreparing = items.some((i) => i.preparationStatus === "preparing");
  if (anyPreparing) {
    return "in_progress";
  }

  return "pending";
};

export const canOrderBePaid = (items: DeriveInput[]): boolean =>
  items.every((i) => i.deliveryStatus === "delivered");

export const validateItemPreparationTransition = (
  current: PreparationStatus,
  target: PreparationStatus,
  fulfillmentMode: FulfillmentMode,
  role: Role
): void => {
  if (fulfillmentMode === "ready_to_serve") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Los ítems ready_to_serve no requieren preparación",
    });
  }

  const validTransitions: Record<PreparationStatus, PreparationStatus | null> =
    {
      pending: "preparing",
      preparing: "ready",
      ready: null,
    };

  if (validTransitions[current] !== target) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Transición de preparación inválida: ${current} → ${target}`,
    });
  }

  if (role !== "admin" && role !== "cocina") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Rol '${role}' no puede realizar transiciones de preparación`,
    });
  }
};

export const validateItemDeliveryTransition = (
  current: DeliveryStatus,
  target: DeliveryStatus,
  preparationStatus: PreparationStatus,
  role: Role,
  cajaCanManageOrders = false
): void => {
  const allowedRoles: Role[] = cajaCanManageOrders
    ? ["admin", "mesera", "caja"]
    : ["admin", "mesera"];

  if (current === "pending" && target === "delivered") {
    if (preparationStatus !== "ready") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "No se puede entregar un ítem que no está listo",
      });
    }
    if (!allowedRoles.includes(role)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: `Rol '${role}' no puede realizar transiciones de entrega`,
      });
    }
    return;
  }

  if (current === "delivered" && target === "pending") {
    if (!allowedRoles.includes(role)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: `Rol '${role}' no puede revertir entregas`,
      });
    }
    return;
  }

  throw new TRPCError({
    code: "BAD_REQUEST",
    message: `Transición de entrega inválida: ${current} → ${target}`,
  });
};

const EDITABLE_STATUSES: Set<OrderStatus> = new Set([
  "pending",
  "in_progress",
  "ready",
  "partially_ready",
  "partially_delivered",
]);

export const canEditOrder = (status: OrderStatus): boolean =>
  EDITABLE_STATUSES.has(status);

export const canCancel = (
  currentStatus: OrderStatus,
  userRole: Role
): boolean => {
  if (currentStatus === "pending") {
    return userRole === "admin" || userRole === "mesera";
  }
  if (currentStatus === "in_progress") {
    return userRole === "admin";
  }
  if (currentStatus === "partially_ready") {
    return userRole === "admin" || userRole === "mesera";
  }
  return false;
};
