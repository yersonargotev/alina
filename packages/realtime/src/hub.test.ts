import { beforeAll, describe, expect, it, mock } from "bun:test";

import type { RealtimeEvent } from "./events";

interface FakeSocket {
  close: (code?: number, reason?: string) => void;
  closedWith?: [number | undefined, string | undefined];
  send: (message: string) => void;
  sent: string[];
}

/** A hub-side socket that records what the hub does with it */
const openSocket = (): FakeSocket => {
  const socket: FakeSocket = {
    sent: [],
    close: (code, reason) => {
      socket.closedWith = [code, reason];
    },
    send: (message) => {
      socket.sent.push(message);
    },
  };
  return socket;
};

/** A socket whose connection is already gone */
const goneSocket = (): FakeSocket => ({
  sent: [],
  close: () => {
    throw new Error("WebSocket already closed");
  },
  send: () => {
    throw new Error("WebSocket is closing");
  },
});

/** Stands in for the runtime's heartbeat pair; its contents do not matter here */
function HeartbeatPair() {
  // Nothing to record
}

const loadHub = async () => {
  mock.module("cloudflare:workers", () => ({
    DurableObject: class {
      ctx: unknown;
      constructor(ctx: unknown) {
        this.ctx = ctx;
      }
    },
  }));
  Object.assign(globalThis, { WebSocketRequestResponsePair: HeartbeatPair });
  const { RealtimeHub } = await import("./hub");
  return RealtimeHub;
};

let RealtimeHub: Awaited<ReturnType<typeof loadHub>>;

beforeAll(async () => {
  RealtimeHub = await loadHub();
});

const setup = (...sockets: FakeSocket[]) => {
  const state = {
    getWebSockets: () => sockets,
    setWebSocketAutoResponse: () => {
      // The runtime answers heartbeats
    },
  };
  return new RealtimeHub(state as never, {} as never);
};

describe("realtime hub", () => {
  it("sends each published batch to every connected socket", () => {
    const first = openSocket();
    const second = openSocket();
    const hub = setup(first, second);
    const events: RealtimeEvent[] = [{ type: "topic.changed", topic: "order" }];

    hub.publish(events);

    expect(first.sent).toEqual([JSON.stringify(events)]);
    expect(second.sent).toEqual([JSON.stringify(events)]);
  });

  it("keeps publishing past a socket that is closing", () => {
    const open = openSocket();
    const hub = setup(goneSocket(), open);

    hub.publish([{ type: "topic.changed", topic: "product" }]);

    expect(open.sent).toHaveLength(1);
  });

  it("completes the close handshake when a client closes its socket", () => {
    const socket = openSocket();

    setup().webSocketClose(socket as never, 1001, "Going away", true);

    expect(socket.closedWith).toEqual([1001, "Going away"]);
  });

  it("closes a socket that failed", () => {
    const socket = openSocket();

    setup().webSocketError(socket as never, new Error("Connection reset"));

    expect(socket.closedWith).toBeDefined();
  });

  it("does not throw when the socket is already gone", () => {
    const hub = setup();

    expect(() =>
      hub.webSocketClose(goneSocket() as never, 1006, "", false)
    ).not.toThrow();
    expect(() =>
      hub.webSocketError(goneSocket() as never, new Error("Reset"))
    ).not.toThrow();
  });
});
