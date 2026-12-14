import { auth } from "@alina/auth";
import type { RealtimePublisher } from "@alina/realtime/events";
import { env } from "cloudflare:workers";

export const REALTIME_PATH = "/realtime";

/** The store has one hub; every session connects to it */
const storeHub = () => env.REALTIME.getByName("store");

/**
 * Opens a live-update socket for a signed-in user of any role. Checked here,
 * before the hub, so refused requests never reach the Durable Object.
 */
export const handleRealtimeRequest = async (request: Request) => {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected a WebSocket upgrade", { status: 426 });
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return new Response("Authentication required", { status: 401 });
  }
  return storeHub().fetch(request);
};

/** Delivers committed mutation events to every connected session */
export const hubPublisher: RealtimePublisher = {
  publish: (events) => storeHub().publish(events),
};
