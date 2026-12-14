import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
  mock,
} from "bun:test";

import { createRealtimeClient } from "./client";
import type { RealtimeSocket } from "./client";
import type { RealtimeEvent } from "./events";

const FIRST_RETRY_MS = 1000;
const HEARTBEAT_MS = 30_000;

class FakeSocket extends EventTarget implements RealtimeSocket {
  closed = false;
  readonly sent: string[] = [];

  close() {
    this.closed = true;
  }

  /** The hub accepted the connection */
  open() {
    this.dispatchEvent(new Event("open"));
  }

  /** The connection was lost or refused */
  drop() {
    this.dispatchEvent(new CloseEvent("close", { code: 1006 }));
  }

  receive(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  announce(events: RealtimeEvent[]) {
    this.receive(JSON.stringify(events));
  }

  send(data: string) {
    this.sent.push(data);
  }
}

const setup = () => {
  const sockets: FakeSocket[] = [];
  const urls: string[] = [];
  const client = createRealtimeClient({
    url: () => "ws://store.test/realtime",
    createSocket: (url) => {
      urls.push(url);
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
  });
  const latest = () => {
    const socket = sockets.at(-1);
    if (!socket) {
      throw new Error("No socket was opened");
    }
    return socket;
  };
  return { client, latest, sockets, urls };
};

describe("realtime client", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("tells a topic's subscribers when the hub announces that topic changed", () => {
    const { client, latest, urls } = setup();
    const onOrder = mock(() => {});
    const onProduct = mock(() => {});
    client.subscribe("order", onOrder);
    client.subscribe("product", onProduct);
    client.connect();
    latest().open();
    onOrder.mockClear();
    onProduct.mockClear();

    latest().announce([
      { type: "topic.changed", topic: "order" },
      {
        type: "order.created",
        orderId: "order-1",
        waitressId: "waitress-1",
      },
    ]);

    expect(urls).toEqual(["ws://store.test/realtime"]);
    expect(onOrder).toHaveBeenCalledTimes(1);
    expect(onProduct).toHaveBeenCalledTimes(0);
  });

  it("refreshes every subscriber each time it connects", () => {
    const { client, latest } = setup();
    const onOrder = mock(() => {});
    const onSettings = mock(() => {});
    client.subscribe("order", onOrder);
    client.subscribe("store_settings", onSettings);
    expect(client.status()).toBe("idle");

    client.connect();
    expect(client.status()).toBe("connecting");
    expect(onOrder).toHaveBeenCalledTimes(0);

    latest().open();
    expect(client.status()).toBe("connected");
    expect(onOrder).toHaveBeenCalledTimes(1);
    expect(onSettings).toHaveBeenCalledTimes(1);
  });

  it("reconnects after a dropped connection and refreshes all live data", () => {
    const { client, latest, sockets } = setup();
    const onOrder = mock(() => {});
    const statuses: string[] = [];
    client.onStatusChange((status) => statuses.push(status));
    client.subscribe("order", onOrder);
    client.connect();
    latest().open();
    onOrder.mockClear();

    latest().drop();
    expect(client.status()).toBe("reconnecting");
    jest.advanceTimersByTime(FIRST_RETRY_MS - 1);
    expect(sockets).toHaveLength(1);

    jest.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
    expect(onOrder).toHaveBeenCalledTimes(0);

    latest().open();
    expect(onOrder).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual([
      "connecting",
      "connected",
      "reconnecting",
      "connected",
    ]);
  });

  it("waits longer after each failed attempt, up to ten seconds, and starts over once connected", () => {
    const { client, latest, sockets } = setup();
    client.connect();
    const attemptsAfter = (ms: number) => {
      const before = sockets.length;
      latest().drop();
      jest.advanceTimersByTime(ms - 1);
      expect(sockets).toHaveLength(before);
      jest.advanceTimersByTime(1);
      expect(sockets).toHaveLength(before + 1);
    };

    attemptsAfter(1000);
    attemptsAfter(2000);
    attemptsAfter(4000);
    attemptsAfter(8000);
    attemptsAfter(10_000);
    attemptsAfter(10_000);

    latest().open();
    attemptsAfter(1000);
  });

  it("hands the hub's order events to order event listeners, in order", () => {
    const { client, latest } = setup();
    const received: RealtimeEvent[] = [];
    client.onOrderEvent((event) => {
      received.push(event);
    });
    client.connect();
    latest().open();

    latest().announce([
      { type: "topic.changed", topic: "order" },
      { type: "order.created", orderId: "order-1", waitressId: "waitress-1" },
      {
        type: "order.status_changed",
        orderId: "order-1",
        from: "pending",
        to: "in_progress",
        waitressId: "waitress-1",
      },
    ]);

    expect(received).toEqual([
      { type: "order.created", orderId: "order-1", waitressId: "waitress-1" },
      {
        type: "order.status_changed",
        orderId: "order-1",
        from: "pending",
        to: "in_progress",
        waitressId: "waitress-1",
      },
    ]);
  });

  it("ignores malformed or unknown events and still delivers the valid ones", () => {
    const { client, latest } = setup();
    const onOrder = mock(() => {});
    const received: RealtimeEvent[] = [];
    client.subscribe("order", onOrder);
    client.onOrderEvent((event) => {
      received.push(event);
    });
    client.connect();
    latest().open();
    onOrder.mockClear();

    latest().receive(
      JSON.stringify([
        { type: "order.created", orderId: "order-1" },
        {
          type: "order.status_changed",
          orderId: "order-1",
          from: "pending",
          to: "lost",
          waitressId: "w-1",
        },
        { type: "order.archived", orderId: "order-1" },
        "order",
        null,
        { type: "topic.changed", topic: "order" },
        { type: "order.items_added", orderId: "order-2", waitressId: "w-1" },
      ])
    );
    latest().receive("not json");
    latest().receive(JSON.stringify({ type: "topic.changed", topic: "order" }));

    expect(onOrder).toHaveBeenCalledTimes(1);
    expect(received).toEqual([
      { type: "order.items_added", orderId: "order-2", waitressId: "w-1" },
    ]);
  });

  it("stops handing order events to a listener after it unsubscribes", () => {
    const { client, latest } = setup();
    const onEvent = mock(() => {});
    const unsubscribe = client.onOrderEvent(onEvent);
    client.connect();
    latest().open();

    unsubscribe();
    latest().announce([
      { type: "order.items_added", orderId: "order-1", waitressId: "w-1" },
    ]);

    expect(onEvent).toHaveBeenCalledTimes(0);
  });

  it("stops notifying a subscriber after it unsubscribes", () => {
    const { client, latest } = setup();
    const onOrder = mock(() => {});
    const unsubscribe = client.subscribe("order", onOrder);
    client.connect();
    latest().open();

    unsubscribe();
    latest().announce([{ type: "topic.changed", topic: "order" }]);

    expect(onOrder).toHaveBeenCalledTimes(1);
  });

  it("closes the connection and stays closed when disconnected", () => {
    const { client, latest, sockets } = setup();
    client.connect();
    latest().open();

    client.disconnect();
    latest().drop();
    jest.advanceTimersByTime(HEARTBEAT_MS * 2);

    expect(latest().closed).toBe(true);
    expect(sockets).toHaveLength(1);
    expect(client.status()).toBe("idle");
  });

  it("does not retry a refused attempt after disconnecting", () => {
    const { client, latest, sockets } = setup();
    client.connect();
    latest().drop();

    client.disconnect();
    jest.advanceTimersByTime(HEARTBEAT_MS);

    expect(sockets).toHaveLength(1);
    expect(client.status()).toBe("idle");
  });

  it("pings the hub and reconnects when a ping goes unanswered", () => {
    const { client, latest, sockets } = setup();
    client.connect();
    const first = latest();
    first.open();

    jest.advanceTimersByTime(HEARTBEAT_MS);
    expect(first.sent).toEqual(["ping"]);
    first.receive("pong");
    jest.advanceTimersByTime(HEARTBEAT_MS);
    expect(first.sent).toEqual(["ping", "ping"]);
    expect(sockets).toHaveLength(1);

    jest.advanceTimersByTime(HEARTBEAT_MS);
    expect(first.closed).toBe(true);
    expect(client.status()).toBe("reconnecting");
    jest.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(2);
  });
});
