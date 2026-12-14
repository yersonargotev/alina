import { expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

// A deployment: served over HTTPS, as on Workers.
mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "https://alina.example.workers.dev" },
}));

const { publicProcedure, t } = await import("./index");

const testRouter = t.router({
  reserve: publicProcedure.mutation(() => {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Stock elegible insuficiente",
    });
  }),
});

it("a deployment answers a failing procedure without its stack trace", async () => {
  const response = await fetchRequestHandler({
    endpoint: "/trpc",
    req: new Request("https://alina.example.workers.dev/trpc/reserve", {
      method: "POST",
      headers: { "content-type": "application/json" },
    }),
    router: testRouter,
    createContext: () => ({ session: null }),
  });

  const body = (await response.json()) as {
    error: { message: string; data: Record<string, unknown> };
  };

  expect(response.status).toBe(409);
  expect(body.error.message).toBe("Stock elegible insuficiente");
  expect(body.error.data.code).toBe("CONFLICT");
  expect(body.error.data).not.toHaveProperty("stack");
});
