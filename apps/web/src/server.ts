import { createDatabase, withDatabase } from "@alina/db";
import { env } from "@alina/env/server";
import handler from "@tanstack/react-start/server-entry";

// Each request gets its own database client; see withDatabase in @alina/db.
export default {
  fetch: (request) =>
    withDatabase(
      createDatabase(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN),
      () => handler.fetch(request)
    ),
} satisfies ExportedHandler<Env>;
