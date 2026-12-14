import { DurableObject } from "cloudflare:workers";

import type { RealtimeEvent } from "./events";
import { HEARTBEAT_PING, HEARTBEAT_PONG } from "./protocol";

/**
 * The store's live-update hub: one instance holds every session's WebSocket
 * and fans out committed mutation events. It uses the WebSocket Hibernation
 * API, so it sleeps between events while sockets stay open, and it keeps no
 * history: clients refresh everything when they (re)connect.
 *
 * It needs no message handler: clients only send heartbeats, which the
 * auto-response answers. It reads no bindings, so it does not depend on the
 * Worker's Env type.
 */
/** The close code for a socket the hub drops because it failed */
const SERVER_ERROR_CODE = 1011;

const closeQuietly = (socket: WebSocket, code: number, reason: string) => {
  try {
    socket.close(code, reason);
  } catch {
    // Already closed, or a code that cannot be sent (1005, 1006): nothing to answer
  }
};

// The default Env differs between packages (apps/web declares its own), so
// keep the type argument explicit.
// oxlint-disable-next-line typescript/no-unnecessary-type-arguments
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

  /**
   * Completes the close handshake. The runtime may already have replied
   * (web_socket_auto_reply_to_close), but Cloudflare's WebSocket docs still
   * require the handler to close the socket.
   */
  // oxlint-disable-next-line class-methods-use-this -- the runtime calls this handler on the instance
  webSocketClose(
    socket: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean
  ): void {
    closeQuietly(socket, code, reason);
  }

  // oxlint-disable-next-line class-methods-use-this -- the runtime calls this handler on the instance
  webSocketError(socket: WebSocket, _error: unknown): void {
    closeQuietly(socket, SERVER_ERROR_CODE, "Socket error");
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
