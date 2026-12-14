import { createContext, useContext } from "react";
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
  return <RealtimeContext value={provider}>{children}</RealtimeContext>;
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
