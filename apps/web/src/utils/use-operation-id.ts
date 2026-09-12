import { useMemo, useRef } from "react";

// Keep each uncertain submission's identity until its response is acknowledged.
export function useOperationId() {
  const attempts = useRef(new Map<string, string>());
  return useMemo(() => {
    const forPayload = (payload: unknown): string => {
      const fingerprint = JSON.stringify(payload);
      const existing = attempts.current.get(fingerprint);
      if (existing) {
        return existing;
      }
      const id = crypto.randomUUID();
      attempts.current.set(fingerprint, id);
      return id;
    };
    return {
      forPayload,
      withId<T extends object>(payload: T): T & { operationId: string } {
        return { ...payload, operationId: forPayload(payload) };
      },
      reset(operationId?: string) {
        if (!operationId) {
          attempts.current.clear();
          return;
        }
        for (const [payload, id] of attempts.current) {
          if (id === operationId) {
            attempts.current.delete(payload);
          }
        }
      },
    };
  }, []);
}
