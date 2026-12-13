import { createContext, useContext, useEffect, useMemo } from "react";
import type { ReactNode } from "react";

import type { RealtimeProvider } from "../types";

const RealtimeContext = createContext<RealtimeProvider | null>(null);

interface RealtimeProviderComponentProps {
  children: ReactNode;
  provider: RealtimeProvider;
}

export function RealtimeProviderComponent({
  provider,
  children,
}: RealtimeProviderComponentProps) {
  useEffect(() => {
    provider.connect();
    return () => {
      provider.disconnect();
    };
  }, [provider]);

  const value = useMemo(() => provider, [provider]);

  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

export function useRealtimeProvider(): RealtimeProvider {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error(
      "useRealtimeProvider must be used within a RealtimeProviderComponent"
    );
  }
  return ctx;
}
