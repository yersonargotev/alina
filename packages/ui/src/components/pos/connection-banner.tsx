import { useRealtimeStatus } from "@alina/realtime";
import { RefreshCw } from "lucide-react";

/**
 * Displays a banner while the realtime connection is lost and retrying.
 * Reads status from the RealtimeProvider context — no props needed.
 */
export function ConnectionBanner() {
  const status = useRealtimeStatus();

  if (status !== "reconnecting") {
    return null;
  }

  return (
    <div
      className="flex items-center justify-center gap-2 border-b border-yellow-500/30 bg-yellow-500/15 px-4 py-1.5 text-xs font-medium text-yellow-700 dark:border-yellow-500/20 dark:text-yellow-400"
      role="alert"
    >
      <RefreshCw
        aria-hidden="true"
        className="size-3.5 shrink-0 animate-spin"
      />
      <span>Reconectando...</span>
    </div>
  );
}
