import { useCallback, useSyncExternalStore } from "react";

import { RAIL_PINNED_KEY } from "./nav";

const listeners = new Set<() => void>();
/** In-memory copy for when storage is unavailable (private mode) */
let fallback = false;

const read = () => {
  try {
    const stored = window.localStorage.getItem(RAIL_PINNED_KEY);
    return stored === null ? fallback : stored === "true";
  } catch {
    return fallback;
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

/** Whether the desktop rail is pinned open; remembered per device. */
export const useRailPinned = () => {
  const pinned = useSyncExternalStore(subscribe, read, () => false);
  const setPinned = useCallback((next: boolean) => {
    fallback = next;
    try {
      window.localStorage.setItem(RAIL_PINNED_KEY, String(next));
    } catch {
      // Keep the in-memory value only.
    }
    for (const listener of listeners) {
      listener();
    }
  }, []);
  return [pinned, setPinned] as const;
};
