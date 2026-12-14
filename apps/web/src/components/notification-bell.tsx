import { Button } from "@alina/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@alina/ui/components/dropdown-menu";
import { ScrollArea } from "@alina/ui/components/scroll-area";
import { Separator } from "@alina/ui/components/separator";
import { Bell, Check, CheckCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { useNotifications } from "@/utils/use-notifications";

/**
 * Formats a timestamp to a relative time string (e.g., "5 min", "2h").
 */
function formatRelativeTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);

  if (diffMin < 1) {
    return "Ahora";
  }
  if (diffMin < 60) {
    return `${diffMin} min`;
  }

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours}h`;
  }

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d`;
}

/**
 * Bell icon with unread badge + popover notification list.
 * Provides mark-as-read per notification and mark-all-as-read.
 */
export function NotificationBell() {
  const { notifications, unreadCount, isLoading, markRead, markAllRead } =
    useNotifications();
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- flips after hydration so relative times render client-side only
    setIsClient(true);
  }, []);

  let content: ReactNode;

  if (isLoading) {
    content = (
      <p className="text-muted-foreground py-8 text-center text-sm">
        Cargando...
      </p>
    );
  } else if (notifications.length === 0) {
    content = (
      <p className="text-muted-foreground py-8 text-center text-sm">
        No hay notificaciones
      </p>
    );
  } else {
    content = (
      <ul className="divide-y">
        {notifications.map((n) => (
          <li
            className={`flex items-start gap-3 px-4 py-3 ${
              n.isRead ? "opacity-60" : "bg-accent/30"
            }`}
            key={n.id}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-tight font-medium">{n.title}</p>
              <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                {n.message}
              </p>
              <p className="text-muted-foreground mt-1 text-[11px]">
                {isClient ? formatRelativeTime(n.createdAt) : ""}
              </p>
            </div>

            {n.isRead ? null : (
              <Button
                aria-label="Marcar como leída"
                className="mt-0.5 shrink-0"
                onClick={() => markRead(n.id)}
                size="icon"
                variant="ghost"
              >
                <Check aria-hidden="true" className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label={`Notificaciones${unreadCount > 0 ? ` (${unreadCount} sin leer)` : ""}`}
            className="hover:bg-accent aria-expanded:bg-accent dark:hover:bg-accent relative"
            size="icon"
            variant="ghost"
          />
        }
      >
        <Bell aria-hidden="true" className="size-[18px]" />
        {unreadCount > 0 ? (
          <span className="bg-brand text-brand-foreground ring-muted absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-semibold tabular-nums ring-2">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="min-w-80 p-0">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3">
          <h3 className="text-sm font-semibold">Notificaciones</h3>
          {unreadCount > 0 ? (
            <Button
              className="h-auto gap-1 px-2 py-1 text-xs"
              onClick={markAllRead}
              size="sm"
              variant="ghost"
            >
              <CheckCheck aria-hidden="true" className="size-3.5" />
              Marcar todo leído
            </Button>
          ) : null}
        </div>

        <Separator />

        {/* Notification list */}
        <ScrollArea className="max-h-80">{content}</ScrollArea>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
