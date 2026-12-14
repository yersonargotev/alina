import type { AppRouter } from "@alina/api/routers/index";
import { routerType } from "@trpc/client";
import { createTRPCContext } from "@trpc/tanstack-react-query";

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext({
  router: routerType<AppRouter>(),
});
