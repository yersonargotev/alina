import { createFileRoute } from "@tanstack/react-router";

import { handleTrpcRequest } from "@/server/trpc-route";

export const Route = createFileRoute("/trpc/$")({
  server: {
    handlers: {
      GET: ({ request }) => handleTrpcRequest(request),
      POST: ({ request }) => handleTrpcRequest(request),
    },
  },
});
