import { describe, expect, it, mock, spyOn } from "bun:test";

const getSession = mock();

mock.module("@/lib/auth-client", () => ({
  authClient: { getSession },
}));

// The middleware logs lookup failures server-side; keep test output clean.
spyOn(console, "error").mockImplementation(() => {});

const { authMiddleware } = await import("./auth");

// The exact message, so no detail of the failed lookup reaches the client.
const SESSION_LOOKUP_FAILED = /^Session lookup failed$/;

const runMiddleware = () => {
  const next = mock((options: unknown) => options);
  const { server } = authMiddleware.options;
  if (!server) {
    throw new Error("authMiddleware has no server handler");
  }
  const result = server({
    next,
    request: new Request("http://localhost/_serverFn/x"),
  } as unknown as Parameters<typeof server>[0]);
  return { next, result: Promise.resolve(result) };
};

describe("authMiddleware", () => {
  it("passes the session to the handler", async () => {
    const session = { user: { id: "user-1" } };
    getSession.mockResolvedValueOnce(session);

    const { next, result } = runMiddleware();
    await result;

    expect(next).toHaveBeenCalledWith({ context: { session } });
  });

  it("rejects a caller without a session as unauthorized", async () => {
    getSession.mockResolvedValueOnce(null);

    await expect(runMiddleware().result).rejects.toThrow("Unauthorized");
  });

  it("fails a session lookup error generically, not as unauthorized", async () => {
    getSession.mockRejectedValueOnce(
      new TypeError("fetch failed: connect ECONNREFUSED 127.0.0.1:3104")
    );

    await expect(runMiddleware().result).rejects.toThrow(SESSION_LOOKUP_FAILED);
  });

  it("does not treat a rate-limited lookup as logged out", async () => {
    getSession.mockRejectedValueOnce(
      Object.assign(new Error("Too Many Requests"), { status: 429 })
    );

    await expect(runMiddleware().result).rejects.toThrow(SESSION_LOOKUP_FAILED);
  });
});
