import type {
  ConnectionStatus,
  RealtimeProvider,
  TableChannelConfig,
} from "../types";

const DEFAULT_INTERVAL_MS = 5000;

interface PollingRealtimeConfig {
  intervalMs?: number;
}

/**
 * Stand-in for push-based realtime: tells every subscriber its table may
 * have changed on a fixed interval, so callers refetch their queries.
 */
export class PollingRealtimeAdapter implements RealtimeProvider {
  private readonly intervalMs: number;
  private readonly listeners = new Set<() => void>();
  private readonly statusListeners = new Set<
    (status: ConnectionStatus) => void
  >();
  private currentStatus: ConnectionStatus = "connecting";
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(config: PollingRealtimeConfig = {}) {
    this.intervalMs = config.intervalMs ?? DEFAULT_INTERVAL_MS;
  }

  connect(): void {
    this.setStatus("connected");
    this.syncTimer();
  }

  disconnect(): void {
    this.setStatus("disconnected");
    this.syncTimer();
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

  subscribeToTable(_config: TableChannelConfig, onChange: () => void) {
    const listener = () => onChange();
    this.listeners.add(listener);
    this.syncTimer();
    return () => {
      this.listeners.delete(listener);
      this.syncTimer();
    };
  }

  /** Polls only while connected and at least one screen is subscribed */
  private syncTimer(): void {
    const shouldPoll =
      this.currentStatus === "connected" && this.listeners.size > 0;

    if (shouldPoll && !this.timer) {
      this.timer = setInterval(() => {
        for (const listener of this.listeners) {
          listener();
        }
      }, this.intervalMs);
      return;
    }

    if (!shouldPoll && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private setStatus(status: ConnectionStatus): void {
    this.currentStatus = status;
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }
}
