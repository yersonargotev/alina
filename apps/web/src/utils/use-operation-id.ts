import { useRef } from "react";

// Keep an uncertain submission's identity when the operator retries its payload.
export function useOperationId() {
  const attempt = useRef<{ payload: string; id: string } | null>(null);
  return {
    forPayload(payload: unknown): string {
      const fingerprint = JSON.stringify(payload);
      if (attempt.current?.payload !== fingerprint) {
        attempt.current = { payload: fingerprint, id: crypto.randomUUID() };
      }
      return attempt.current.id;
    },
    reset() {
      attempt.current = null;
    },
  };
}
