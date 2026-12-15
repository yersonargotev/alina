import { createDatabase, withDatabase } from "@alina/db";
import { env } from "@alina/env/server";
import { REALTIME_PATH } from "@alina/realtime/protocol";
import handler from "@tanstack/react-start/server-entry";

import { handleAuthRequest } from "./server/auth-route";
import { handleMcpRequest } from "./server/mcp-route";
import { handleRealtimeRequest } from "./server/realtime-route";

export { RealtimeHub } from "@alina/realtime/hub";

const route = (request: Request) => {
  const { pathname } = new URL(request.url);
  if (pathname === REALTIME_PATH) {
    return handleRealtimeRequest(request);
  }
  if (pathname === "/mcp") {
    return handleMcpRequest(request);
  }
  // MCP clients discover the OAuth metadata at the origin's root
  // (RFC 8414, RFC 9728); Better Auth serves it.
  if (pathname.startsWith("/.well-known/oauth-")) {
    return handleAuthRequest(request);
  }
  return handler.fetch(request);
};

// Each request gets its own database client; see withDatabase in @alina/db.
// Live-update sockets and MCP are handled before Start, which would not pass
// a 101 response through and has no route for them.
export default {
  fetch: (request) =>
    withDatabase(
      createDatabase(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN),
      () => route(request)
    ),
} satisfies ExportedHandler<Env>;
