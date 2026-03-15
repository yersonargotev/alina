import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
} from "@supabase/supabase-js";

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

export class SupabaseRealtimeAdapter implements RealtimeProvider {
  private readonly client: SupabaseClient;
  private readonly channels: Map<string, RealtimeChannel> = new Map();
  private readonly subscriptions: Map<string, Subscription> = new Map();
  private readonly statusListeners: Set<(status: ConnectionStatus) => void> =
    new Set();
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
          callback({
            eventType: (payload.eventType as DbEventType) ?? "*",
            table: config.table,
            new: (payload.new as T) ?? null,
            old: (payload.old as Partial<T>) ?? null,
            timestamp: new Date().toISOString(),
          });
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

    const sub: Subscription = {
      id: crypto.randomUUID(),
      channel: channelName,
      unsubscribe: () => {
        channel.unsubscribe();
        this.channels.delete(channelName);
        this.subscriptions.delete(sub.id);
      },
    };

    this.channels.set(channelName, channel);
    this.subscriptions.set(sub.id, sub);
    return sub;
  }

  subscribeToBroadcast(
    channel: string,
    event: string,
    callback: (payload: unknown) => void
  ): Subscription {
    const channelName = `broadcast-${channel}`;

    const existingChannel = this.channels.get(channelName);
    const realtimeChannel = existingChannel ?? this.client.channel(channelName);

    realtimeChannel
      .on("broadcast", { event }, (payload: Record<string, unknown>) => {
        callback(payload.payload);
      })
      .subscribe();

    if (!existingChannel) {
      this.channels.set(channelName, realtimeChannel);
    }

    const sub: Subscription = {
      id: crypto.randomUUID(),
      channel: channelName,
      unsubscribe: () => {
        realtimeChannel.unsubscribe();
        this.channels.delete(channelName);
        this.subscriptions.delete(sub.id);
      },
    };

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
