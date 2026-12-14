import type { OrderEvent, RealtimeTopic } from "./events";

/**
 * Connection status of the realtime client. "idle" means not connected on
 * purpose (no signed-in screen open); "reconnecting" means the connection
 * dropped or was refused and the client is retrying.
 */
export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting";

/** Provider-agnostic realtime interface */
export interface RealtimeProvider {
  connect: () => void;
  disconnect: () => void;
  /**
   * Calls listener with each order domain event the hub delivers while
   * connected (none are replayed after a reconnect); returns the unsubscribe
   * function
   */
  onOrderEvent: (listener: (event: OrderEvent) => void) => () => void;
  onStatusChange: (callback: (status: ConnectionStatus) => void) => () => void;
  status: () => ConnectionStatus;
  /**
   * Calls onChange whenever rows of the topic may have changed, and on every
   * (re)connect; returns the unsubscribe function
   */
  subscribe: (topic: RealtimeTopic, onChange: () => void) => () => void;
}
