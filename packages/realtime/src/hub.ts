import { DurableObject } from "cloudflare:workers";

import type { RealtimeEvent } from "./events";
import { HEARTBEAT_PING, HEARTBEAT_PONG } from "./protocol";

/**
 * The store's live-update hub: one instance holds every session's WebSocket
 * and fans out committed mutation events. It uses the WebSocket Hibernation
 * API, so it sleeps between events while sockets stay open, and it keeps no
 * history: clients refresh everything when they (re)connect.
 *
 * It needs no message or close handlers: clients only send heartbeats, which
 * the auto-response answers, and the runtime replies to close frames itself
 * (web_socket_auto_reply_to_close, on since compatibility date 2026-04-07).
 * It reads no bindings, so it does not depend on the Worker's Env type.
 */
export class RealtimeHub extends DurableObject<unknown> {
  constructor(...args: ConstructorParameters<typeof DurableObject>) {
    super(...args);
    // Heartbeats are answered without waking the hub
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(HEARTBEAT_PING, HEARTBEAT_PONG)
    );
  }

  /** Accepts a socket the Worker already authenticated */
  fetch(): Response {
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  publish(events: RealtimeEvent[]): void {
    const message = JSON.stringify(events);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        // A closing socket; its client reconnects and refreshes
      }
    }
  }
}
