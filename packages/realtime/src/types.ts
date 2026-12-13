/** Connection status for the realtime provider */
export type ConnectionStatus =
  | "connecting"
  | "connected"
  | "disconnected"
  | "reconnecting"
  | "error";

/** Database event types for postgres_changes */
export type DbEventType = "INSERT" | "UPDATE" | "DELETE" | "*";

/** Generic payload for a database change event */
export interface DbChangePayload<T = Record<string, unknown>> {
  eventType: DbEventType;
  new: T | null;
  old: Partial<T> | null;
  table: string;
  timestamp: string;
}

/** Active subscription handle */
export interface Subscription {
  channel: string;
  id: string;
  unsubscribe: () => void;
}

/** Configuration for subscribing to table changes */
export interface TableChannelConfig {
  event?: DbEventType;
  filter?: string;
  schema?: string;
  table: string;
}

/** Provider-agnostic realtime interface */
export interface RealtimeProvider {
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  onStatusChange: (callback: (status: ConnectionStatus) => void) => () => void;

  publishBroadcast: (
    channel: string,
    event: string,
    payload: unknown
  ) => Promise<void>;
  status: () => ConnectionStatus;

  subscribeToBroadcast: (
    channel: string,
    event: string,
    callback: (payload: unknown) => void
  ) => Subscription;

  subscribeToTable: <T = Record<string, unknown>>(
    config: TableChannelConfig,
    callback: (payload: DbChangePayload<T>) => void
  ) => Subscription;

  unsubscribe: (subscription: Subscription) => void;
  unsubscribeAll: () => void;
}
