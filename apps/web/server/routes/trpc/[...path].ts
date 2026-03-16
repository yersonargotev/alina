import { createContext } from "@pan-de-yuca/api/context";
import { appRouter } from "@pan-de-yuca/api/routers/index";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { defineEventHandler, toWebRequest } from "h3";

export default defineEventHandler((event) => {
  const request = toWebRequest(event);
  return fetchRequestHandler({
    endpoint: "/trpc",
    req: request,
    router: appRouter,
    createContext: ({ req }) => createContext({ headers: req.headers }),
  });
});
