import { useRealtimeTable } from "@alina/realtime";
import { useSoundNotification } from "@alina/ui/components/pos/sound-notification";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { useTRPC } from "./trpc";

type NotificationEvent =
  | "order_created"
  | "items_added"
  | "order_cancelled"
  | "order_in_progress"
  | "order_ready"
  | "order_delivered"
  | "order_paid";

type Role = "admin" | "mesera" | "cocina" | "caja";

interface NotificationConfigRow {
  ephemeral: boolean;
  event: string;
  persisted: boolean;
  role: string;
  sound: boolean;
}

interface UseOrderNotificationsParams {
  config: NotificationConfigRow[] | undefined;
  role: Role;
  userId: string;
}

export const ORDER_CREATION_PROMOTION_MS = 1000;

export function shouldNotifyItemsAdded(
  knownOrderIds: Set<string>,
  recentlyCreatedOrderIds: Set<string>,
  orderId: string
) {
  if (recentlyCreatedOrderIds.has(orderId)) {
    return false;
  }

  return knownOrderIds.has(orderId);
}

/** Sound mapping per event */
const SOUND_MAP: Record<
  NotificationEvent,
  "playNewOrder" | "playItemReady" | "playAlert"
> = {
  order_created: "playNewOrder",
  items_added: "playNewOrder",
  order_cancelled: "playAlert",
  order_in_progress: "playItemReady",
  order_ready: "playItemReady",
  order_delivered: "playItemReady",
  order_paid: "playItemReady",
};

/** Human-readable toast messages */
const TOAST_MESSAGES: Record<NotificationEvent, string> = {
  order_created: "Nuevo pedido",
  items_added: "Ítems agregados al pedido",
  order_cancelled: "Pedido cancelado",
  order_in_progress: "Tu pedido está en preparación",
  order_ready: "Pedido listo",
  order_delivered: "Pedido entregado",
  order_paid: "Pedido pagado",
};

interface OrderPayload {
  id: string;
  status: string;
  table_id: string;
  waitress_id: string;
}

interface OrderItemPayload {
  id: string;
  order_id: string;
}

type RealtimeOrderPayload = Partial<OrderPayload> | null;
type RealtimeOrderItemPayload = Partial<OrderItemPayload> | null;

/**
 * Subscribes to order + order_item realtime events.
 * Derives notification_event from status transitions.
 * Fires toast/sound per admin config, invalidates notification queries.
 */
export function useOrderNotifications({
  role,
  userId,
  config,
}: UseOrderNotificationsParams) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { playNewOrder, playItemReady, playAlert } = useSoundNotification();
  const knownOrderIds = useRef(new Set<string>());
  const recentlyCreatedOrderIds = useRef(new Set<string>());
  const promotionTimeouts = useRef(
    new Map<string, ReturnType<typeof setTimeout>>()
  );

  const soundFns = useMemo(
    () => ({ playNewOrder, playItemReady, playAlert }),
    [playAlert, playItemReady, playNewOrder]
  );

  const getConfig = useCallback(
    (event: NotificationEvent): NotificationConfigRow | undefined => {
      return config?.find((c) => c.event === event);
    },
    [config]
  );

  const fireNotification = useCallback(
    (event: NotificationEvent, context?: string) => {
      const cfg = getConfig(event);
      if (!cfg) {
        return;
      }

      if (cfg.ephemeral) {
        const message = context
          ? `${TOAST_MESSAGES[event]} — ${context}`
          : TOAST_MESSAGES[event];
        toast(message);
      }

      if (cfg.sound) {
        const soundFn = SOUND_MAP[event];
        soundFns[soundFn]();
      }

      // Always invalidate notification queries for badge updates
      queryClient.invalidateQueries({
        queryKey: trpc.notifications.listMine.queryKey(),
      });
      queryClient.invalidateQueries({
        queryKey: trpc.notifications.getUnreadCount.queryKey(),
      });
    },
    [getConfig, soundFns, queryClient, trpc]
  );

  const handleOrderInsert = useCallback(
    (newOrder: RealtimeOrderPayload) => {
      const orderId = newOrder?.id;
      if (!(orderId && newOrder.waitress_id)) {
        return;
      }

      recentlyCreatedOrderIds.current.add(orderId);

      const existingTimeout = promotionTimeouts.current.get(orderId);
      if (existingTimeout) {
        clearTimeout(existingTimeout);
      }

      const timeoutId = setTimeout(() => {
        recentlyCreatedOrderIds.current.delete(orderId);
        knownOrderIds.current.add(orderId);
        promotionTimeouts.current.delete(orderId);
      }, ORDER_CREATION_PROMOTION_MS);

      promotionTimeouts.current.set(orderId, timeoutId);

      if (newOrder.waitress_id === userId) {
        return;
      }

      fireNotification("order_created");
    },
    [fireNotification, userId]
  );

  const handleOrderUpdate = useCallback(
    (oldOrder: RealtimeOrderPayload, newOrder: RealtimeOrderPayload) => {
      if (
        !(
          oldOrder?.status &&
          newOrder?.id &&
          newOrder.status &&
          newOrder.waitress_id
        )
      ) {
        return;
      }

      const oldStatus = oldOrder.status;
      const newStatus = newOrder.status;

      knownOrderIds.current.add(newOrder.id);
      recentlyCreatedOrderIds.current.delete(newOrder.id);

      if (role === "mesera" && newOrder.waitress_id !== userId) {
        return;
      }

      if (oldStatus === "pending" && newStatus === "in_progress") {
        fireNotification("order_in_progress");
        return;
      }

      if (
        (oldStatus === "pending" || oldStatus === "in_progress") &&
        newStatus === "ready"
      ) {
        fireNotification("order_ready");
        return;
      }

      if (newStatus === "delivered") {
        fireNotification("order_delivered");
        return;
      }

      if (newStatus === "paid") {
        fireNotification("order_paid");
        return;
      }

      if (newStatus === "cancelled") {
        fireNotification("order_cancelled");
      }
    },
    [fireNotification, role, userId]
  );

  const handleOrderItemInsert = useCallback(
    (newOrderItem: RealtimeOrderItemPayload) => {
      if (!newOrderItem?.order_id) {
        return;
      }

      if (
        shouldNotifyItemsAdded(
          knownOrderIds.current,
          recentlyCreatedOrderIds.current,
          newOrderItem.order_id
        )
      ) {
        fireNotification("items_added");
      }
    },
    [fireNotification]
  );

  useEffect(() => {
    return () => {
      for (const timeoutId of promotionTimeouts.current.values()) {
        clearTimeout(timeoutId);
      }

      promotionTimeouts.current.clear();
      recentlyCreatedOrderIds.current.clear();
      knownOrderIds.current.clear();
    };
  }, []);

  // Subscribe to order table changes
  useRealtimeTable<OrderPayload>({ table: "order" }, (payload) => {
    if (payload.eventType === "INSERT") {
      handleOrderInsert(payload.new);
      return;
    }

    if (payload.eventType === "UPDATE") {
      handleOrderUpdate(payload.old, payload.new);
    }
  });

  // Subscribe to order_item table changes (for items_added detection)
  useRealtimeTable<OrderItemPayload>({ table: "order_item" }, (payload) => {
    if (payload.eventType === "INSERT") {
      handleOrderItemInsert(payload.new);
    }
  });
}
