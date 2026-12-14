import { createDatabase, withDatabase } from "@alina/db";
import { env } from "@alina/env/server";
import { REALTIME_PATH } from "@alina/realtime/protocol";
import handler from "@tanstack/react-start/server-entry";

import { handleRealtimeRequest } from "./server/realtime-route";

export { RealtimeHub } from "@alina/realtime/hub";

// Each request gets its own database client; see withDatabase in @alina/db.
// Live-update sockets are handled before Start, which would not pass a 101
// response through.
export default {
  fetch: (request) =>
    withDatabase(
      createDatabase(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN),
      () =>
        new URL(request.url).pathname === REALTIME_PATH
          ? handleRealtimeRequest(request)
          : handler.fetch(request)
    ),
} satisfies ExportedHandler<Env>;
