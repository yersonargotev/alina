import { describe, expect, it, mock } from "bun:test";

const authHandler = mock((request: Request) => {
  return new Response(`auth:${request.method}`, { status: 200 });
});

mock.module("@pan-de-yuca/auth", () => ({
  auth: {
    handler: authHandler,
  },
}));

const { handleAuthRequest } = await import("./auth-route");

describe("handleAuthRequest", () => {
  it("forwards requests to Better Auth", async () => {
    const request = new Request("https://example.com/api/auth/get-session", {
      method: "GET",
    });

    const response = await handleAuthRequest(request);

    expect(authHandler).toHaveBeenCalledWith(request);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("auth:GET");
  });
});
