import { describe, expect, it, mock } from "bun:test";

const getSession = mock(({ headers }: { headers: Headers }): Promise<unknown> =>
  Promise.resolve(
    headers.get("cookie") === "session=valid"
      ? { user: { id: "user-1", role: "cocina" } }
      : null
  )
);
const hubFetch = mock((_request: Request) =>
  Promise.resolve(new Response("upgraded by the hub"))
);
const hubPublish = mock((_events: unknown) => Promise.resolve());
const getByName = mock((_name: string) => ({
  fetch: hubFetch,
  publish: hubPublish,
}));

mock.module("@alina/auth", () => ({ auth: { api: { getSession } } }));
mock.module("cloudflare:workers", () => ({
  env: { REALTIME: { getByName } },
}));

const { handleRealtimeRequest, hubPublisher } =
  await import("./realtime-route");

const upgradeRequest = (cookie?: string) =>
  new Request("https://alina.test/realtime", {
    headers: {
      upgrade: "websocket",
      ...(cookie ? { cookie } : {}),
    },
  });

describe("realtime route", () => {
  it("refuses a WebSocket upgrade without a valid session", async () => {
    hubFetch.mockClear();

    const anonymous = await handleRealtimeRequest(upgradeRequest());
    const expired = await handleRealtimeRequest(
      upgradeRequest("session=expired")
    );

    expect(anonymous.status).toBe(401);
    expect(expired.status).toBe(401);
    expect(hubFetch).toHaveBeenCalledTimes(0);
  });

  it("hands a signed-in upgrade to the store's hub", async () => {
    getByName.mockClear();
    const request = upgradeRequest("session=valid");

    const response = await handleRealtimeRequest(request);

    expect(await response.text()).toBe("upgraded by the hub");
    expect(getByName).toHaveBeenCalledWith("store");
    expect(hubFetch).toHaveBeenCalledWith(request);
  });

  it("answers plain requests with 426 Upgrade Required", async () => {
    getSession.mockClear();

    const response = await handleRealtimeRequest(
      new Request("https://alina.test/realtime", {
        headers: { cookie: "session=valid" },
      })
    );

    expect(response.status).toBe(426);
    expect(getSession).toHaveBeenCalledTimes(0);
  });

  it("publishes events through the store's hub", async () => {
    const events = [{ type: "topic.changed", topic: "order" } as const];

    await hubPublisher.publish(events);

    expect(getByName).toHaveBeenCalledWith("store");
    expect(hubPublish).toHaveBeenCalledWith(events);
  });
});
