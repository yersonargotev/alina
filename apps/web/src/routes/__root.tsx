import type { AppRouter } from "@alina/api/routers/index";
import { env } from "@alina/env/web";
import {
  RealtimeProviderComponent,
  SupabaseRealtimeAdapter,
} from "@alina/realtime";
import { ConnectionBanner } from "@alina/ui/components/pos/connection-banner";
import { Toaster } from "@alina/ui/components/sonner";
import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";
import type { TRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { ThemeProvider } from "next-themes";
import { useEffect, useMemo } from "react";

import { ReceiptPrintProvider } from "@/components/receipt/use-print-receipt";
import { getBaseHead } from "@/lib/seo";

import appCss from "../index.css?url";

export interface RouterAppContext {
  queryClient: QueryClient;
  trpc: TRPCOptionsProxy<AppRouter>;
}

export const Route = createRootRouteWithContext<RouterAppContext>()({
  head: () => {
    const baseHead = getBaseHead();

    return {
      meta: [
        {
          charSet: "utf-8",
        },
        {
          name: "viewport",
          content: "width=device-width, initial-scale=1",
        },
        ...baseHead.meta,
      ],
      links: [
        {
          rel: "stylesheet",
          href: appCss,
        },
        ...baseHead.links,
      ],
    };
  },

  component: RootDocument,
});

async function loadReactGrab() {
  await Promise.all([import("react-grab"), import("@react-grab/mcp/client")]);
}

function RootDocument() {
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    loadReactGrab().catch(() => {
      // react-grab is an optional dev-only tool; ignore load failures
    });
  }, []);

  const realtimeProvider = useMemo(
    () =>
      new SupabaseRealtimeAdapter({
        anonKey: env.VITE_SUPABASE_ANON_KEY,
        url: env.VITE_SUPABASE_URL,
      }),
    []
  );

  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <RealtimeProviderComponent provider={realtimeProvider}>
            <ReceiptPrintProvider>
              <ConnectionBanner />
              <div className="h-svh">
                <Outlet />
              </div>
            </ReceiptPrintProvider>
          </RealtimeProviderComponent>
          <Toaster richColors />
        </ThemeProvider>
        <TanStackRouterDevtools position="bottom-left" />
        <ReactQueryDevtools buttonPosition="bottom-right" position="bottom" />
        <Scripts />
      </body>
    </html>
  );
}
