import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import type {
  ConnectionStatus,
  DbChangePayload,
  TableChannelConfig,
} from "../types";
import { useRealtimeProvider } from "./provider";

/**
 * Subscribe to table changes via the realtime provider.
 * Designed to trigger TanStack Query invalidations.
 *
 * @example
 * ```ts
 * const orders = useQuery(trpc.orders.getActive.queryOptions());
 * useRealtimeTable(
 *   { table: 'order', event: 'UPDATE' },
 *   () => orders.refetch()
 * );
 * ```
 */
export function useRealtimeTable<T = Record<string, unknown>>(
  config: TableChannelConfig,
  onEvent: (payload: DbChangePayload<T>) => void,
  options?: { enabled?: boolean }
): void {
  const provider = useRealtimeProvider();
  const callbackRef = useRef(onEvent);
  const enabled = options?.enabled ?? true;

  // Keep callback ref stable to avoid re-subscriptions
  useEffect(() => {
    callbackRef.current = onEvent;
  }, [onEvent]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Intentionally subscribe only on config property changes, not the config object reference
  useEffect(() => {
    if (!enabled) {
      return;
    }

    const subscription = provider.subscribeToTable<T>(config, (payload) => {
      callbackRef.current(payload);
    });

    return () => {
      provider.unsubscribe(subscription);
    };
  }, [
    provider,
    config.table,
    config.schema,
    config.event,
    config.filter,
    enabled,
  ]);
}

/**
 * Reactive connection status hook.
 * Uses useSyncExternalStore for tear-free reads.
 */
export function useRealtimeStatus(): ConnectionStatus {
  const provider = useRealtimeProvider();

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      return provider.onStatusChange(onStoreChange);
    },
    [provider]
  );

  const getSnapshot = useCallback(() => {
    return provider.status();
  }, [provider]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
