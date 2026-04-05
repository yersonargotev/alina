/**
 * Playwright global setup: runs once before the suite.
 *
 * Clears transactional data so each run starts from a known state. Seed users
 * must already exist — run `bun -F @alina/db seed:users` before the first run.
 */

import { truncateTransactionalTables } from "./fixtures/db-helpers";

export default async function globalSetup(): Promise<void> {
  await truncateTransactionalTables();
}
