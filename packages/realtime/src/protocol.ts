/** Where the Worker accepts live-update sockets, on the app's own origin */
export const REALTIME_PATH = "/realtime";

/** The client's heartbeat; the hub answers it with HEARTBEAT_PONG without waking up */
export const HEARTBEAT_PING = "ping";
export const HEARTBEAT_PONG = "pong";
