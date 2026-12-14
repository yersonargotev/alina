import type { AppRouter } from "@alina/api/routers/index";
import {
  createRealtimeClient,
  RealtimeProviderComponent,
} from "@alina/realtime";
import { REALTIME_PATH } from "@alina/realtime/protocol";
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

/** The hub's socket, on the page's own origin so the session cookie goes along */
const realtimeUrl = () => {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${REALTIME_PATH}`;
};

async function loadReactGrab() {
  await import("react-grab");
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
    () => createRealtimeClient({ url: realtimeUrl }),
    []
  );

  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
        >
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
