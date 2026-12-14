import { realtimeEventSchema } from "./events";
import type { OrderEvent, RealtimeEvent, RealtimeTopic } from "./events";
import { HEARTBEAT_PING, HEARTBEAT_PONG } from "./protocol";
import type { ConnectionStatus, RealtimeProvider } from "./types";

const FIRST_RETRY_MS = 1000;
const RETRY_GROWTH = 2;
const MAX_RETRY_MS = 10_000;
const HEARTBEAT_MS = 30_000;

/**
 * The part of the browser WebSocket the client uses: it emits "open",
 * "message" (a MessageEvent) and "close"
 */
export interface RealtimeSocket extends EventTarget {
  close: () => void;
  send: (data: string) => void;
}

export interface RealtimeClientOptions {
  createSocket?: (url: string) => RealtimeSocket;
  /** Read on every attempt, so it can depend on window.location */
  url: () => string;
}

const readJson = (data: string): unknown => {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
};

/**
 * The valid events of a hub message. Anything else (a malformed message, or
 * an event this client does not know, say from a newer deployment) is
 * skipped; the next refresh catches up.
 */
const parseEvents = (data: unknown): RealtimeEvent[] => {
  if (typeof data !== "string" || data === HEARTBEAT_PONG) {
    return [];
  }
  const parsed = readJson(data);
  if (!Array.isArray(parsed)) {
    return [];
  }
  const events: RealtimeEvent[] = [];
  for (const candidate of parsed) {
    const event = realtimeEventSchema.safeParse(candidate);
    if (event.success) {
      events.push(event.data);
    }
  }
  return events;
};

/**
 * Keeps one WebSocket to the realtime hub open while connected, retrying
 * with backoff when it drops. The hub keeps no history, so every subscriber
 * refreshes on each (re)connect to catch up on what it missed.
 */
export const createRealtimeClient = ({
  url,
  createSocket = (address) => new WebSocket(address),
}: RealtimeClientOptions): RealtimeProvider => {
  const subscribers = new Map<RealtimeTopic, Set<() => void>>();
  const statusListeners = new Set<(status: ConnectionStatus) => void>();
  const orderEventListeners = new Set<(event: OrderEvent) => void>();
  let currentStatus: ConnectionStatus = "idle";
  let socket: RealtimeSocket | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let failedAttempts = 0;
  let awaitingPong = false;

  const setStatus = (status: ConnectionStatus) => {
    if (status === currentStatus) {
      return;
    }
    currentStatus = status;
    for (const listener of statusListeners) {
      listener(status);
    }
  };

  const notify = (topics: Iterable<RealtimeTopic>) => {
    for (const topic of topics) {
      for (const onChange of subscribers.get(topic) ?? []) {
        onChange();
      }
    }
  };

  const closeSocket = () => {
    clearInterval(heartbeat);
    heartbeat = undefined;
    // Forgetting the socket first makes its listeners ignore what follows
    const closing = socket;
    socket = undefined;
    closing?.close();
  };

  const checkHeartbeat = () => {
    if (awaitingPong) {
      reconnectLater();
      return;
    }
    awaitingPong = true;
    socket?.send(HEARTBEAT_PING);
  };

  const open = () => {
    const next = createSocket(url());
    socket = next;
    next.addEventListener("open", () => {
      if (socket !== next) {
        return;
      }
      failedAttempts = 0;
      awaitingPong = false;
      heartbeat = setInterval(checkHeartbeat, HEARTBEAT_MS);
      setStatus("connected");
      notify(subscribers.keys());
    });
    next.addEventListener("message", (event) => {
      if (socket !== next || !(event instanceof MessageEvent)) {
        return;
      }
      awaitingPong = false;
      const changed = new Set<RealtimeTopic>();
      const orderEvents: OrderEvent[] = [];
      for (const realtimeEvent of parseEvents(event.data)) {
        if (realtimeEvent.type === "topic.changed") {
          changed.add(realtimeEvent.topic);
        } else {
          orderEvents.push(realtimeEvent);
        }
      }
      notify(changed);
      for (const orderEvent of orderEvents) {
        for (const listener of orderEventListeners) {
          listener(orderEvent);
        }
      }
    });
    next.addEventListener("close", () => {
      if (socket === next) {
        reconnectLater();
      }
    });
  };

  const reconnectLater = () => {
    closeSocket();
    setStatus("reconnecting");
    const delay = Math.min(
      FIRST_RETRY_MS * RETRY_GROWTH ** failedAttempts,
      MAX_RETRY_MS
    );
    failedAttempts += 1;
    retryTimer = setTimeout(open, delay);
  };

  return {
    connect: () => {
      if (currentStatus !== "idle") {
        return;
      }
      setStatus("connecting");
      open();
    },
    disconnect: () => {
      clearTimeout(retryTimer);
      retryTimer = undefined;
      closeSocket();
      failedAttempts = 0;
      setStatus("idle");
    },
    status: () => currentStatus,
    onStatusChange: (callback) => {
      statusListeners.add(callback);
      return () => {
        statusListeners.delete(callback);
      };
    },
    onOrderEvent: (listener) => {
      const callback = (event: OrderEvent) => listener(event);
      orderEventListeners.add(callback);
      return () => {
        orderEventListeners.delete(callback);
      };
    },
    subscribe: (topic, onChange) => {
      const listeners = subscribers.get(topic) ?? new Set();
      const listener = () => onChange();
      listeners.add(listener);
      subscribers.set(topic, listeners);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
