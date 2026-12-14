import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
  mock,
} from "bun:test";

import { PollingRealtimeAdapter } from "./polling";

const POLL_MS = 5000;

describe("PollingRealtimeAdapter", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("notifies each subscribed table about every five seconds once connected", () => {
    const adapter = new PollingRealtimeAdapter();
    const onOrder = mock(() => {});
    const onProduct = mock(() => {});
    adapter.subscribeToTable({ table: "order" }, onOrder);
    adapter.subscribeToTable({ table: "product" }, onProduct);

    adapter.connect();
    jest.advanceTimersByTime(POLL_MS - 1);
    expect(onOrder).toHaveBeenCalledTimes(0);

    jest.advanceTimersByTime(1);
    expect(onOrder).toHaveBeenCalledTimes(1);
    expect(onProduct).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(POLL_MS * 2);
    expect(onOrder).toHaveBeenCalledTimes(3);
  });

  it("stops notifying a table after it unsubscribes", () => {
    const adapter = new PollingRealtimeAdapter();
    const onOrder = mock(() => {});
    const unsubscribe = adapter.subscribeToTable({ table: "order" }, onOrder);
    adapter.connect();

    jest.advanceTimersByTime(POLL_MS);
    unsubscribe();
    jest.advanceTimersByTime(POLL_MS * 3);

    expect(onOrder).toHaveBeenCalledTimes(1);
  });

  it("does not poll before connecting or after disconnecting", () => {
    const adapter = new PollingRealtimeAdapter();
    const onOrder = mock(() => {});
    adapter.subscribeToTable({ table: "order" }, onOrder);

    jest.advanceTimersByTime(POLL_MS * 3);
    expect(onOrder).toHaveBeenCalledTimes(0);

    adapter.connect();
    jest.advanceTimersByTime(POLL_MS);
    adapter.disconnect();
    jest.advanceTimersByTime(POLL_MS * 3);

    expect(onOrder).toHaveBeenCalledTimes(1);
    expect(adapter.status()).toBe("disconnected");
  });

  it("keeps no timer running while no screen subscribes", () => {
    const adapter = new PollingRealtimeAdapter();
    adapter.connect();
    expect(jest.getTimerCount()).toBe(0);

    const unsubscribe = adapter.subscribeToTable({ table: "order" }, () => {});
    expect(jest.getTimerCount()).toBe(1);

    unsubscribe();
    expect(jest.getTimerCount()).toBe(0);
  });
});
