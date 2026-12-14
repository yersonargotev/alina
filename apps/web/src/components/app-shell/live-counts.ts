import { useRealtimeTopic } from "@alina/realtime";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "@/utils/trpc";

/**
 * Counts for the nav. Each hook reads the same query (and key) as the page it
 * points at, so the cache is shared and the shell adds no extra requests.
 */

/** Active orders, kept live while the shell is mounted */
export const useActiveOrders = () => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const query = useQuery(trpc.orders.getActive.queryOptions());
  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
  };
  useRealtimeTopic("order", invalidate);
  useRealtimeTopic("order_item", invalidate);
  return query.data;
};

const KITCHEN_STATUSES = new Set(["pending", "in_progress", "partially_ready"]);

/** Orders the kitchen still has to finish */
export const useKitchenOrderCount = () =>
  useActiveOrders()?.filter((order) => KITCHEN_STATUSES.has(order.status))
    .length;

/** Tables with at least one open order */
export const useOccupiedTableCount = () => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const query = useQuery(trpc.tables.getWithActiveOrders.queryOptions());
  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.tables.getWithActiveOrders.queryKey(),
    });
  };
  useRealtimeTopic("order", invalidate);
  useRealtimeTopic("order_item", invalidate);
  return query.data?.filter((table) => table.orders.length > 0).length;
};

/** Stock items at or below their minimum */
export const useLowStockCount = () => {
  const trpc = useTRPC();
  const query = useQuery(
    trpc.inventory.list.queryOptions({ includeArchived: false })
  );
  return query.data?.filter((item) => item.lowStock).length;
};
