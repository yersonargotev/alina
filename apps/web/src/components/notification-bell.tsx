import { Button } from "@alina/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@alina/ui/components/dropdown-menu";
import { ScrollArea } from "@alina/ui/components/scroll-area";
import { Separator } from "@alina/ui/components/separator";
import { Bell, Check, CheckCheck } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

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
    setIsClient(true);
  }, []);

  let content: ReactNode;

  if (isLoading) {
    content = (
      <p className="py-8 text-center text-muted-foreground text-sm">
        Cargando...
      </p>
    );
  } else if (notifications.length === 0) {
    content = (
      <p className="py-8 text-center text-muted-foreground text-sm">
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
              <p className="font-medium text-sm leading-tight">{n.title}</p>
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                {n.message}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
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
            className="relative"
            size="icon"
            variant="ghost"
          />
        }
      >
        <Bell aria-hidden="true" className="size-5" />
        {unreadCount > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 flex size-5 items-center justify-center rounded-full bg-destructive font-bold text-[10px] text-destructive-foreground">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="min-w-80 p-0">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3">
          <h3 className="font-semibold text-sm">Notificaciones</h3>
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
