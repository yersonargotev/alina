import { useRealtimeStatus } from "@pan-de-yuca/realtime";
import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";

/**
 * Displays a banner when the realtime connection is lost or reconnecting.
 * Reads status from the RealtimeProvider context — no props needed.
 * Shows nothing when connected.
 */
export function ConnectionBanner() {
  const status = useRealtimeStatus();

  if (status === "connected" || status === "connecting") {
    return null;
  }

  const config = {
    reconnecting: {
      icon: RefreshCw,
      label: "Reconectando...",
      className:
        "bg-yellow-500/15 text-yellow-700 border-yellow-500/30 dark:text-yellow-400 dark:border-yellow-500/20",
      iconClassName: "animate-spin",
    },
    disconnected: {
      icon: WifiOff,
      label: "Sin conexión. Los datos pueden no estar actualizados.",
      className:
        "bg-destructive/10 text-destructive border-destructive/30 dark:border-destructive/20",
      iconClassName: "",
    },
    error: {
      icon: AlertTriangle,
      label: "Error de conexión. Recarga la página.",
      className:
        "bg-destructive/10 text-destructive border-destructive/30 dark:border-destructive/20",
      iconClassName: "",
    },
  } as const;

  const current = config[status];
  const Icon = current.icon;

  return (
    <div
      className={`flex items-center justify-center gap-2 border-b px-4 py-1.5 font-medium text-xs ${current.className}`}
      role="alert"
    >
      <Icon
        aria-hidden="true"
        className={`size-3.5 shrink-0 ${current.iconClassName}`}
      />
      <span>{current.label}</span>
    </div>
  );
}
