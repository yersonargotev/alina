import { useNotificationConfig } from "@/utils/use-notification-config";
import { useOrderNotifications } from "@/utils/use-order-notifications";

type UserRole = "admin" | "mesera" | "cocina" | "caja";

interface NotificationProviderProps {
  userId: string;
  userRole: UserRole;
}

/**
 * Invisible component that subscribes to realtime order events
 * and fires toast/sound notifications based on admin config.
 *
 * Mount once per role layout. Renders nothing.
 */
export function NotificationProvider({
  userRole,
  userId,
}: NotificationProviderProps) {
  const configQuery = useNotificationConfig(userRole);

  useOrderNotifications({
    role: userRole,
    userId,
    config: configQuery.data,
  });

  return null;
}
