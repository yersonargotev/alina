/** Connection status for the realtime provider */
export type ConnectionStatus =
  | "connecting"
  | "connected"
  | "disconnected"
  | "reconnecting"
  | "error";

/** Configuration for subscribing to changes in a table */
export interface TableChannelConfig {
  table: string;
}

/** Provider-agnostic realtime interface */
export interface RealtimeProvider {
  connect: () => void;
  disconnect: () => void;
  onStatusChange: (callback: (status: ConnectionStatus) => void) => () => void;
  status: () => ConnectionStatus;
  /** Calls onChange whenever the table may have changed; returns the unsubscribe function */
  subscribeToTable: (
    config: TableChannelConfig,
    onChange: () => void
  ) => () => void;
}
