import { createContext } from "@alina/api/context";
import { appRouter } from "@alina/api/routers/index";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

export const handleTrpcRequest = (request: Request) => {
  return fetchRequestHandler({
    endpoint: "/trpc",
    req: request,
    router: appRouter,
    createContext: ({ req }) => createContext({ headers: req.headers }),
  });
};
