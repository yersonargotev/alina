import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import type { ConnectionStatus, TableChannelConfig } from "../types";
import { useRealtimeProvider } from "./provider";

/**
 * Calls onChange whenever the table may have changed, to trigger
 * TanStack Query invalidations.
 *
 * @example
 * ```ts
 * useRealtimeTable({ table: "order" }, () => {
 *   queryClient.invalidateQueries({ queryKey: trpc.orders.getActive.queryKey() });
 * });
 * ```
 */
export function useRealtimeTable(
  config: TableChannelConfig,
  onChange: () => void,
  options?: { enabled?: boolean }
): void {
  const provider = useRealtimeProvider();
  const callbackRef = useRef(onChange);
  const enabled = options?.enabled ?? true;

  // Keep callback ref stable to avoid re-subscriptions
  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  // Subscribe only on config property changes, not the config object reference
  const { table } = config;
  useEffect(() => {
    if (!enabled) {
      return;
    }

    return provider.subscribeToTable({ table }, () => {
      callbackRef.current();
    });
  }, [provider, table, enabled]);
}

/**
 * Reactive connection status hook.
 * Uses useSyncExternalStore for tear-free reads.
 */
export function useRealtimeStatus(): ConnectionStatus {
  const provider = useRealtimeProvider();

  const subscribe = useCallback(
    (onStoreChange: () => void) => provider.onStatusChange(onStoreChange),
    [provider]
  );

  const getSnapshot = useCallback(() => provider.status(), [provider]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
