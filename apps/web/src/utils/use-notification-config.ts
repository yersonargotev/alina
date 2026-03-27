import { useRealtimeTable } from "@alina/realtime";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "./trpc";

type Role = "admin" | "mesera" | "cocina" | "caja";

/**
 * Fetches and subscribes to notification config for a given role.
 * Automatically invalidates on admin config changes via Supabase Realtime.
 */
export function useNotificationConfig(role: Role) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const query = useQuery(
    trpc.notificationConfig.listByRole.queryOptions(
      { role },
      { staleTime: 30_000 }
    )
  );

  // Hot-reload: invalidate config cache when notification_config table changes
  useRealtimeTable({ table: "notification_config" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.notificationConfig.listByRole.queryKey({ role }),
    });
  });

  return query;
}
