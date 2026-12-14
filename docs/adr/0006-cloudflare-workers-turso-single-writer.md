# Host on Cloudflare Workers with Turso and rely on SQLite's single writer

Alina moves from Vercel + Supabase Postgres to Cloudflare Workers + Turso (libSQL), with realtime served by one Durable Object hub instead of Supabase Realtime, because it serves a single store, has no production data to migrate, and no longer needs a Postgres-specific platform. Concurrency control relies on SQLite's single writer: every read-then-write runs inside one write transaction (`BEGIN IMMEDIATE`), so the Postgres row locks (`SELECT … FOR UPDATE`) and advisory locks (`pg_advisory_xact_lock`) are removed rather than emulated, and read-only snapshots use `db.batch` instead of a transaction. Decimal money and quantities are stored as exact TEXT and computed in `decimal.js`, never with SQL arithmetic. Evidence and rejected alternatives (Workers on Postgres via Hyperdrive, Turso concurrent writes/MVCC in beta, scaled integers, PartyServer, polling as the final transport) are in [the research note](../research/cloudflare-turso-migration.md).

## Consequences

- Write transactions hold the database-wide write lock across Worker-to-Turso round trips, so the Worker is pinned to the Turso region with `placement.region` and transactions must stay short (Turso aborts them after 5 s).
- Adding a lock to "fix" a race is a regression: serialize through a write transaction instead.
- Workers Paid is required (CPU time for password hashing, subrequests per interactive transaction).
