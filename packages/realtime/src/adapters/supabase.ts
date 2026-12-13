import { createClient } from "@supabase/supabase-js";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

import type {
  ConnectionStatus,
  DbChangePayload,
  DbEventType,
  RealtimeProvider,
  Subscription,
  TableChannelConfig,
} from "../types";

interface SupabaseRealtimeConfig {
  anonKey: string;
  url: string;
}

interface TableChannelEntry {
  channel: RealtimeChannel;
  listeners: Map<
    string,
    (payload: DbChangePayload<Record<string, unknown>>) => void
  >;
}

interface BroadcastChannelEntry {
  channel: RealtimeChannel;
  listenersByEvent: Map<string, Map<string, (payload: unknown) => void>>;
}

export class SupabaseRealtimeAdapter implements RealtimeProvider {
  private readonly client: SupabaseClient;
  private readonly channels = new Map<string, RealtimeChannel>();
  private readonly tableChannels = new Map<string, TableChannelEntry>();
  private readonly broadcastChannels = new Map<string, BroadcastChannelEntry>();
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly statusListeners = new Set<
    (status: ConnectionStatus) => void
  >();
  private currentStatus: ConnectionStatus = "disconnected";

  constructor(config: SupabaseRealtimeConfig) {
    this.client = createClient(config.url, config.anonKey, {
      realtime: {
        params: { eventsPerSecond: 10 },
      },
    });
  }

  connect(): Promise<void> {
    this.setStatus("connecting");
    try {
      this.setStatus("connected");
    } catch {
      this.setStatus("error");
    }
    return Promise.resolve();
  }

  async disconnect(): Promise<void> {
    this.unsubscribeAll();
    await this.client.realtime.removeAllChannels();
    this.setStatus("disconnected");
  }

  status(): ConnectionStatus {
    return this.currentStatus;
  }

  onStatusChange(callback: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(callback);
    return () => {
      this.statusListeners.delete(callback);
    };
  }

  subscribeToTable<T = Record<string, unknown>>(
    config: TableChannelConfig,
    callback: (payload: DbChangePayload<T>) => void
  ): Subscription {
    const schema = config.schema ?? "public";
    const event = config.event ?? "*";
    const channelName = `table-${schema}-${config.table}-${event}-${config.filter ?? "all"}`;

    let entry = this.tableChannels.get(channelName);

    if (!entry) {
      const channel = this.client
        .channel(channelName)
        .on(
          "postgres_changes" as "system",
          {
            event,
            schema,
            table: config.table,
            filter: config.filter,
          } as Record<string, string>,
          (payload: Record<string, unknown>) => {
            const currentEntry = this.tableChannels.get(channelName);

            if (!currentEntry) {
              return;
            }

            const normalizedPayload: DbChangePayload<Record<string, unknown>> =
              {
                eventType: (payload.eventType as DbEventType) ?? "*",
                table: config.table,
                new: (payload.new as Record<string, unknown>) ?? null,
                old: (payload.old as Partial<Record<string, unknown>>) ?? null,
                timestamp: new Date().toISOString(),
              };

            for (const listener of currentEntry.listeners.values()) {
              listener(normalizedPayload);
            }
          }
        )
        .subscribe((channelStatus) => {
          if (channelStatus === "SUBSCRIBED") {
            this.setStatus("connected");
          } else if (channelStatus === "CHANNEL_ERROR") {
            this.setStatus("error");
          } else if (channelStatus === "TIMED_OUT") {
            this.setStatus("reconnecting");
          }
        });

      entry = {
        channel,
        listeners: new Map<
          string,
          (payload: DbChangePayload<Record<string, unknown>>) => void
        >(),
      };

      this.channels.set(channelName, channel);
      this.tableChannels.set(channelName, entry);
    }

    const sub: Subscription = {
      id: crypto.randomUUID(),
      channel: channelName,
      unsubscribe: () => {
        const currentEntry = this.tableChannels.get(channelName);
        currentEntry?.listeners.delete(sub.id);
        this.subscriptions.delete(sub.id);

        if (currentEntry && currentEntry.listeners.size === 0) {
          currentEntry.channel.unsubscribe();
          this.channels.delete(channelName);
          this.tableChannels.delete(channelName);
        }
      },
    };

    entry.listeners.set(sub.id, (payload) => {
      callback(payload as DbChangePayload<T>);
    });
    this.subscriptions.set(sub.id, sub);
    return sub;
  }

  subscribeToBroadcast(
    channel: string,
    event: string,
    callback: (payload: unknown) => void
  ): Subscription {
    const channelName = `broadcast-${channel}`;
    let entry = this.broadcastChannels.get(channelName);

    if (!entry) {
      const realtimeChannel = this.client.channel(channelName);
      entry = {
        channel: realtimeChannel,
        listenersByEvent: new Map(),
      };
      this.channels.set(channelName, realtimeChannel);
      this.broadcastChannels.set(channelName, entry);
    }

    if (!entry.listenersByEvent.has(event)) {
      entry.listenersByEvent.set(event, new Map());
      entry.channel.on(
        "broadcast",
        { event },
        (payload: Record<string, unknown>) => {
          const currentEntry = this.broadcastChannels.get(channelName);
          const listeners = currentEntry?.listenersByEvent.get(event);

          if (!listeners) {
            return;
          }

          for (const listener of listeners.values()) {
            listener(payload.payload);
          }
        }
      );
      entry.channel.subscribe();
    }

    const sub: Subscription = {
      id: crypto.randomUUID(),
      channel: channelName,
      unsubscribe: () => {
        const currentEntry = this.broadcastChannels.get(channelName);
        const listeners = currentEntry?.listenersByEvent.get(event);
        listeners?.delete(sub.id);
        this.subscriptions.delete(sub.id);

        if (listeners && listeners.size === 0) {
          currentEntry?.listenersByEvent.delete(event);
        }

        if (currentEntry && currentEntry.listenersByEvent.size === 0) {
          currentEntry.channel.unsubscribe();
          this.channels.delete(channelName);
          this.broadcastChannels.delete(channelName);
        }
      },
    };

    entry.listenersByEvent.get(event)?.set(sub.id, callback);
    this.subscriptions.set(sub.id, sub);
    return sub;
  }

  async publishBroadcast(
    channel: string,
    event: string,
    payload: unknown
  ): Promise<void> {
    const channelName = `broadcast-${channel}`;
    let realtimeChannel = this.channels.get(channelName);

    if (!realtimeChannel) {
      realtimeChannel = this.client.channel(channelName);
      this.channels.set(channelName, realtimeChannel);
      realtimeChannel.subscribe();
    }

    await realtimeChannel.send({
      type: "broadcast",
      event,
      payload,
    });
  }

  // oxlint-disable-next-line eslint/class-methods-use-this -- implements the RealtimeProvider instance method contract
  unsubscribe(subscription: Subscription): void {
    subscription.unsubscribe();
  }

  unsubscribeAll(): void {
    for (const sub of this.subscriptions.values()) {
      sub.unsubscribe();
    }
    this.subscriptions.clear();
    this.channels.clear();
  }

  private setStatus(newStatus: ConnectionStatus): void {
    this.currentStatus = newStatus;
    for (const listener of this.statusListeners) {
      listener(newStatus);
    }
  }
}
