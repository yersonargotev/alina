import { describe, expect, it, mock } from "bun:test";

const createContext = mock(({ headers }: { headers: Headers }) => ({
  headers,
}));

const fetchRequestHandler = mock((options: Record<string, unknown>) => {
  return Response.json({ options });
});

interface FetchHandlerOptions {
  createContext: (input: { req: Request }) => Promise<{ headers: Headers }>;
  endpoint: string;
  req: Request;
}

mock.module("@pan-de-yuca/api/context", () => ({
  createContext,
}));

mock.module("@pan-de-yuca/api/routers/index", () => ({
  appRouter: { router: true },
}));

mock.module("@trpc/server/adapters/fetch", () => ({
  fetchRequestHandler,
}));

const { handleTrpcRequest } = await import("./trpc-route");

describe("handleTrpcRequest", () => {
  it("uses the shared app router and request headers", async () => {
    const request = new Request("https://example.com/trpc/healthCheck", {
      headers: {
        cookie: "session=abc",
        "x-test": "1",
      },
      method: "POST",
    });

    await handleTrpcRequest(request);

    expect(fetchRequestHandler).toHaveBeenCalledTimes(1);

    const [options] = (fetchRequestHandler.mock.calls[0] ?? []) as unknown as [
      FetchHandlerOptions,
    ];

    expect(options.endpoint).toBe("/trpc");
    expect(options.req).toBe(request);

    const context = await options.createContext({ req: request });

    expect(createContext).toHaveBeenCalledTimes(1);
    expect(context.headers.get("cookie")).toBe("session=abc");
    expect(context.headers.get("x-test")).toBe("1");
  });
});
