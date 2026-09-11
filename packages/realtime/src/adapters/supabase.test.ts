import { beforeEach, describe, expect, it, mock } from "bun:test";

const createChannelMock = () => {
  const channel = {
    on: mock(() => channel),
    send: mock(async () => undefined),
    subscribe: mock(() => channel),
    unsubscribe: mock(() => undefined),
  };
  return channel;
};

const mockChannelFactory = mock(() => createChannelMock());
const mockRemoveAllChannels = mock(async () => undefined);

mock.module("@supabase/supabase-js", () => ({
  createClient: mock(() => ({
    channel: mockChannelFactory,
    realtime: {
      removeAllChannels: mockRemoveAllChannels,
    },
  })),
}));

const { SupabaseRealtimeAdapter } = await import("./supabase");

describe("SupabaseRealtimeAdapter", () => {
  beforeEach(() => {
    mockChannelFactory.mockClear();
    mockRemoveAllChannels.mockClear();
  });

  it("reuses one table channel for duplicate subscriptions and unsubscribes only after the last listener", () => {
    const adapter = new SupabaseRealtimeAdapter({
      anonKey: "anon-key",
      url: "https://example.supabase.co",
    });

    const first = adapter.subscribeToTable(
      { table: "order" },
      mock(() => undefined)
    );
    const second = adapter.subscribeToTable(
      { table: "order" },
      mock(() => undefined)
    );

    expect(mockChannelFactory).toHaveBeenCalledTimes(1);

    const createdChannel = mockChannelFactory.mock.results[0]
      ?.value as ReturnType<typeof createChannelMock>;

    expect(createdChannel.subscribe).toHaveBeenCalledTimes(1);

    first.unsubscribe();
    expect(createdChannel.unsubscribe).toHaveBeenCalledTimes(0);

    second.unsubscribe();
    expect(createdChannel.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
