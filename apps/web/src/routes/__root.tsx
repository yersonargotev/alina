import type { AppRouter } from "@pan-de-yuca/api/routers/index";
import { env } from "@pan-de-yuca/env/web";
import {
  RealtimeProviderComponent,
  SupabaseRealtimeAdapter,
} from "@pan-de-yuca/realtime";
import { ConnectionBanner } from "@pan-de-yuca/ui/components/pos/connection-banner";
import { Toaster } from "@pan-de-yuca/ui/components/sonner";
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
import { useEffect, useMemo } from "react";
import { getBaseHead } from "@/lib/seo";
import Header from "../components/header";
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

function RootDocument() {
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    const loadReactGrab = async () => {
      await Promise.all([
        import("react-grab"),
        import("@react-grab/mcp/client"),
      ]);
    };

    loadReactGrab().catch(() => undefined);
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
    <html className="dark" lang="es">
      <head>
        <HeadContent />
      </head>
      <body>
        <RealtimeProviderComponent provider={realtimeProvider}>
          <ConnectionBanner />
          <div className="grid h-svh grid-rows-[auto_1fr]">
            <Header />
            <Outlet />
          </div>
        </RealtimeProviderComponent>
        <Toaster richColors />
        <TanStackRouterDevtools position="bottom-left" />
        <ReactQueryDevtools buttonPosition="bottom-right" position="bottom" />
        <Scripts />
      </body>
    </html>
  );
}
