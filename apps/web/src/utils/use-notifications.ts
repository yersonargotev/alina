import { useRealtimeTopic } from "@alina/realtime";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useTRPC } from "./trpc";

/**
 * Wraps notification tRPC procedures for the current user.
 * Provides list, unread count, mark-read, and mark-all-read.
 */
export function useNotifications() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const listQuery = useQuery(trpc.notifications.listMine.queryOptions());

  const unreadCountQuery = useQuery(
    trpc.notifications.getUnreadCount.queryOptions()
  );

  // The server records notifications on order changes
  useRealtimeTopic("order", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.notifications.listMine.queryKey(),
    });
    void queryClient.invalidateQueries({
      queryKey: trpc.notifications.getUnreadCount.queryKey(),
    });
  });

  const markReadMutation = useMutation(
    trpc.notifications.markRead.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.notifications.listMine.queryKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.notifications.getUnreadCount.queryKey(),
        });
      },
    })
  );

  const markAllReadMutation = useMutation(
    trpc.notifications.markAllRead.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.notifications.listMine.queryKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.notifications.getUnreadCount.queryKey(),
        });
      },
    })
  );

  return {
    notifications: listQuery.data?.items ?? [],
    nextCursor: listQuery.data?.nextCursor,
    isLoading: listQuery.isLoading,
    unreadCount: unreadCountQuery.data?.count ?? 0,
    markRead: (id: string) => markReadMutation.mutate({ id }),
    markAllRead: () => markAllReadMutation.mutate(),
    /** Invalidate both list and count queries (for external triggers) */
    invalidate: () => {
      void queryClient.invalidateQueries({
        queryKey: trpc.notifications.listMine.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.notifications.getUnreadCount.queryKey(),
      });
    },
  };
}
