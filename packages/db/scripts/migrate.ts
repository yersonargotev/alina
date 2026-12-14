// `db:migrate`. Replaces `drizzle-kit migrate`, which exits 1 without saying
// why when the connection or a migration fails (a CI deploy showed nothing).
import dotenv from "dotenv";

import { migrateDatabase } from "../src/migrate";

// Variables already in the environment win, as with the other scripts.
dotenv.config({
  path: new URL("../../../apps/web/.env", import.meta.url).pathname,
  quiet: true,
});

const url = process.env.TURSO_DATABASE_URL;
if (!url) {
  throw new Error("TURSO_DATABASE_URL is not set");
}

await migrateDatabase(url, process.env.TURSO_AUTH_TOKEN || undefined);
console.log("Migrations applied");
