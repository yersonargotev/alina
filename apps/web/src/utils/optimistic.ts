import type { QueryClient } from "@tanstack/react-query";

interface OptimisticConfig<TData, TVariables> {
  queryClient: QueryClient;
  queryKey: readonly unknown[];
  updater: (oldData: TData, variables: TVariables) => TData;
}

interface OptimisticHandlers<TData, TVariables> {
  onError: (
    err: unknown,
    vars: TVariables,
    context: { previousData?: TData } | undefined
  ) => void;
  onMutate: (
    variables: TVariables
  ) => Promise<{ previousData: TData | undefined }>;
  onSettled: () => void;
}

/**
 * Creates onMutate/onError/onSettled handlers for optimistic cache updates.
 *
 * @example
 * ```ts
 * const optimistic = createOptimisticHandlers({
 *   queryClient,
 *   queryKey: trpc.orders.getActive.queryKey(),
 *   updater: (orders, { itemId, status }) =>
 *     orders.map(o => ({
 *       ...o,
 *       items: o.items.map(i => i.id === itemId ? { ...i, status } : i),
 *     })),
 * });
 *
 * useMutation(trpc.orders.updateItemStatus.mutationOptions({
 *   ...optimistic,
 *   onError: (err, vars, ctx) => {
 *     optimistic.onError(err, vars, ctx);
 *     toast.error(err.message);
 *   },
 * }));
 * ```
 */
function createOptimisticHandlers<TData, TVariables>({
  queryClient,
  queryKey,
  updater,
}: OptimisticConfig<TData, TVariables>): OptimisticHandlers<TData, TVariables> {
  return {
    onMutate: async (variables: TVariables) => {
      await queryClient.cancelQueries({ queryKey });
      const previousData = queryClient.getQueryData<TData>(queryKey);
      if (previousData !== undefined) {
        queryClient.setQueryData<TData>(
          queryKey,
          updater(previousData, variables)
        );
      }
      return { previousData };
    },
    onError: (
      _err: unknown,
      _vars: TVariables,
      context: { previousData?: TData } | undefined
    ) => {
      if (context?.previousData !== undefined) {
        queryClient.setQueryData<TData>(queryKey, context.previousData);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  };
}

interface MultiKeyConfig<TVariables> {
  queryClient: QueryClient;
  queryKey: readonly unknown[];
  updater: (oldData: unknown, variables: TVariables) => unknown;
}

interface MultiKeyOptimisticHandlers<TVariables> {
  onError: (
    err: unknown,
    vars: TVariables,
    context: { snapshots?: Map<string, unknown> } | undefined
  ) => void;
  onMutate: (
    variables: TVariables
  ) => Promise<{ snapshots: Map<string, unknown> }>;
  onSettled: () => void;
}

/**
 * Creates optimistic handlers for mutations that affect multiple query keys.
 * Snapshots all keys, rolls back all on error, invalidates all on settle.
 */
function createMultiKeyOptimisticHandlers<TVariables>(
  configs: MultiKeyConfig<TVariables>[]
): MultiKeyOptimisticHandlers<TVariables> {
  return {
    onMutate: async (variables: TVariables) => {
      const snapshots = new Map<string, unknown>();

      await Promise.all(
        configs.map(({ queryClient, queryKey }) =>
          queryClient.cancelQueries({ queryKey })
        )
      );

      for (const { queryClient, queryKey, updater } of configs) {
        const key = JSON.stringify(queryKey);
        const previousData = queryClient.getQueryData(queryKey);
        snapshots.set(key, previousData);
        if (previousData !== undefined) {
          queryClient.setQueryData(queryKey, updater(previousData, variables));
        }
      }

      return { snapshots };
    },
    onError: (
      _err: unknown,
      _vars: TVariables,
      context: { snapshots?: Map<string, unknown> } | undefined
    ) => {
      if (!context?.snapshots) {
        return;
      }
      for (const { queryClient, queryKey } of configs) {
        const key = JSON.stringify(queryKey);
        const previousData = context.snapshots.get(key);
        if (previousData !== undefined) {
          queryClient.setQueryData(queryKey, previousData);
        }
      }
    },
    onSettled: () => {
      for (const { queryClient, queryKey } of configs) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  };
}

export type {
  MultiKeyConfig,
  MultiKeyOptimisticHandlers,
  OptimisticConfig,
  OptimisticHandlers,
};
export { createMultiKeyOptimisticHandlers, createOptimisticHandlers };
