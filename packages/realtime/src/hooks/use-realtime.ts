import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import type { OrderEvent, RealtimeTopic } from "../events";
import type { ConnectionStatus } from "../types";
import { useRealtimeProvider } from "./provider";

/**
 * Keeps the realtime connection open while the calling component is
 * mounted. Signed-in layouts call it; the hub refuses anonymous sockets.
 */
export const useRealtimeConnection = (): void => {
  const provider = useRealtimeProvider();

  useEffect(() => {
    provider.connect();
    return () => {
      provider.disconnect();
    };
  }, [provider]);
};

/**
 * Calls onChange whenever rows of the topic may have changed and after every
 * (re)connect, to trigger TanStack Query invalidations.
 *
 * @example
 * ```ts
 * useRealtimeTopic("order", () => {
 *   queryClient.invalidateQueries({ queryKey: trpc.orders.getActive.queryKey() });
 * });
 * ```
 */
export const useRealtimeTopic = (
  topic: RealtimeTopic,
  onChange: () => void,
  options?: { enabled?: boolean }
): void => {
  const provider = useRealtimeProvider();
  const callbackRef = useRef(onChange);
  const enabled = options?.enabled ?? true;

  // Keep callback ref stable to avoid re-subscriptions
  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    return provider.subscribe(topic, () => {
      callbackRef.current();
    });
  }, [provider, topic, enabled]);
};

/**
 * Calls onEvent with each order domain event the hub delivers while the
 * calling component is mounted. Events are not replayed after a reconnect.
 */
export const useOrderEvents = (onEvent: (event: OrderEvent) => void): void => {
  const provider = useRealtimeProvider();
  const callbackRef = useRef(onEvent);

  useEffect(() => {
    callbackRef.current = onEvent;
  }, [onEvent]);

  useEffect(
    () =>
      provider.onOrderEvent((event) => {
        callbackRef.current(event);
      }),
    [provider]
  );
};

/**
 * Reactive connection status hook.
 * Uses useSyncExternalStore for tear-free reads.
 */
export const useRealtimeStatus = (): ConnectionStatus => {
  const provider = useRealtimeProvider();

  const subscribe = useCallback(
    (onStoreChange: () => void) => provider.onStatusChange(onStoreChange),
    [provider]
  );

  const getSnapshot = useCallback(() => provider.status(), [provider]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};
