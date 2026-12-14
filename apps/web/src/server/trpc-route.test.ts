import { describe, expect, it, mock } from "bun:test";

const createContext = mock(
  ({ headers, publisher }: { headers: Headers; publisher: unknown }) => ({
    headers,
    publisher,
  })
);

const hubPublisher = { publish: () => Promise.resolve() };

const fetchRequestHandler = mock((options: Record<string, unknown>) =>
  Response.json({ options })
);

interface FetchHandlerOptions {
  createContext: (input: {
    req: Request;
  }) => Promise<{ headers: Headers; publisher: unknown }>;
  endpoint: string;
  req: Request;
}

mock.module("@alina/api/context", () => ({
  createContext,
}));

mock.module("@alina/api/routers/index", () => ({
  appRouter: { router: true },
}));

mock.module("@trpc/server/adapters/fetch", () => ({
  fetchRequestHandler,
}));

mock.module("./realtime-route", () => ({ hubPublisher }));

const { handleTrpcRequest } = await import("./trpc-route");

describe("handleTrpcRequest", () => {
  it("uses the shared app router, request headers and the realtime hub", async () => {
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
    expect(context.publisher).toBe(hubPublisher);
  });
});
