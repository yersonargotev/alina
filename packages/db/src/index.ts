import { env } from "@alina/env/server";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "./schema";

// Write transactions open with BEGIN IMMEDIATE and serialize on SQLite's single
// writer (ADR 0006). A remote libSQL server queues waiting writers itself.
const createDatabase = (url: string, authToken?: string) => {
  // On a local file: database a writer from another process waits this long for
  // the lock instead of failing at once with SQLITE_BUSY.
  const database = drizzle({
    connection: { url, authToken, timeout: 5000 },
    schema,
  });
  if (!url.startsWith("file:")) {
    return database;
  }
  // The local file driver is synchronous: a second BEGIN IMMEDIATE from this
  // process would spin in SQLite's busy handler on the event loop while the
  // transaction holding the lock can never resume. Queue this process's write
  // transactions in arrival order instead, as a libSQL server does.
  const begin = database.transaction.bind(database);
  let queue: Promise<unknown> = Promise.resolve();
  database.transaction = (transaction, config) => {
    const result = queue.then(async () => await begin(transaction, config));
    queue = result.catch(() => null);
    return result;
  };
  return database;
};

export const db = createDatabase(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
