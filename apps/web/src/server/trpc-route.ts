import { createContext } from "@pan-de-yuca/api/context";
import { appRouter } from "@pan-de-yuca/api/routers/index";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

export const handleTrpcRequest = (request: Request) => {
  return fetchRequestHandler({
    endpoint: "/trpc",
    req: request,
    router: appRouter,
    createContext: ({ req }) => createContext({ headers: req.headers }),
  });
};
