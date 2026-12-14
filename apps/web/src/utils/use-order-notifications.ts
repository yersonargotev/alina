import { useOrderEvents, useRealtimeTopic } from "@alina/realtime";
import { useSoundNotification } from "@alina/ui/components/pos/sound-notification";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { planOrderNotification } from "./order-notifications";
import type { NotificationViewer } from "./order-notifications";
import { useTRPC } from "./trpc";

const CONFIG_STALE_MS = 30_000;

/**
 * Shows toasts and plays sounds for the order events that concern the
 * signed-in user, as their role's notification config says. Each role
 * layout calls it once.
 */
export const useOrderNotifications = (viewer: NotificationViewer): void => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const sounds = useSoundNotification();
  const { data: config } = useQuery(
    trpc.notificationConfig.listByRole.queryOptions(
      { role: viewer.role },
      { staleTime: CONFIG_STALE_MS }
    )
  );

  // The admin's config changes apply without reloading
  useRealtimeTopic("notification_config", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.notificationConfig.listByRole.queryKey({
        role: viewer.role,
      }),
    });
  });

  useOrderEvents((event) => {
    const notification = planOrderNotification(event, viewer, config);
    if (notification?.toast) {
      toast(notification.toast);
    }
    if (notification?.sound) {
      sounds[notification.sound]();
    }
  });
};
