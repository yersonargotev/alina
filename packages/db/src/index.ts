import { AsyncLocalStorage } from "node:async_hooks";

import { env } from "@alina/env/server";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "./schema";

// Write transactions open with BEGIN IMMEDIATE and serialize on SQLite's single
// writer (ADR 0006). A remote libSQL server queues waiting writers itself.
export const createDatabase = (url: string, authToken?: string) => {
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

export type Database = ReturnType<typeof createDatabase>;

// A Worker must not share one libSQL client across requests: the client queues
// statements beyond its concurrency limit and runs a queued statement from
// whichever request frees a slot, so its I/O belongs to the wrong request and
// workerd cancels it, hanging every later query (#61). The Worker entry gives
// each request its own client; Bun processes share one.
const requestDatabase = new AsyncLocalStorage<Database>();
let processDatabase: Database | undefined;

export const withDatabase = <T>(database: Database, run: () => T): T =>
  requestDatabase.run(database, run);

const currentDatabase = (): Database => {
  const scoped = requestDatabase.getStore();
  if (scoped) {
    return scoped;
  }
  processDatabase ??= createDatabase(
    env.TURSO_DATABASE_URL,
    env.TURSO_AUTH_TOKEN
  );
  return processDatabase;
};

// The target is never read: every access goes to the current database.
// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment
export const db = new Proxy({} as Database, {
  get: (_target, key): unknown => {
    const database = currentDatabase();
    const value: unknown = Reflect.get(database, key, database);
    return typeof value === "function" ? value.bind(database) : value;
  },
});
