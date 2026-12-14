import { useRealtimeConnection } from "@alina/realtime";

import type { NotificationViewer } from "./order-notifications";
import { useOrderNotifications } from "./use-order-notifications";

/**
 * Keeps a signed-in role layout live: holds the realtime connection open and
 * plays the order notifications meant for this user. Each role layout calls
 * it once.
 */
export const useLiveSession = (viewer: NotificationViewer): void => {
  useRealtimeConnection();
  useOrderNotifications(viewer);
};
