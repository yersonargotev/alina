# Cloudflare Workers + Turso migration

Canonical specification for [issue #48](https://github.com/yersonargotev/alina/issues/48), moving Alina from Vercel + Supabase (Postgres, Realtime) to Cloudflare Workers + Turso (libSQL). Decisions Q1–Q26 from the migration grilling session (2026-12-13) are confirmed. Evidence, sources, and the full Postgres-feature inventory live in [Cloudflare Workers + Turso migration](../research/cloudflare-turso-migration.md); the platform and concurrency decision is [ADR 0006](../adr/0006-cloudflare-workers-turso-single-writer.md). This document describes intended work; publication does not mean it has been implemented.

## Context

Alina serves a single store. There is no production data and nobody uses the app in live service during the migration, so the database can be dropped and the migrations regenerated, and realtime may degrade temporarily between steps. Tauri has been removed. The [dependency refresh](dependency-refresh.md) is a prerequisite: it brings TanStack Start 1.170 + Vite 8, Better Auth 1.7.30, and drizzle-orm 0.45.4, which this migration builds on. The owner already has a Cloudflare account (the `cf` CLI is authenticated against it) and a Turso account (the `turso` CLI v1.0.34 is logged in; on 2026-12-13 the organization was on the free Starter plan with its 3 existing databases in `aws-us-east-1` and the plan's `locations` quota showing 3/3).

## Problem Statement

Alina depends on two platforms it no longer needs: Vercel for hosting and Supabase for Postgres and Realtime. The code relies on Postgres-only features (row and advisory locks, `numeric`, `pgEnum`, `jsonb`, plpgsql triggers, RLS, publications, `TRUNCATE`) and on Supabase `postgres_changes` for live updates. That realtime path also has latent defects: status-transition notifications never fire because `old` carries only the primary key, `product` and `notification_config` are not in the publication, and any holder of the anon key receives the change stream. Moving to Workers + Turso without a plan risks a long period where login, orders, or inventory do not work.

## Solution

Migrate in small steps, each leaving the app working and CI green: first make the code portable while still on Postgres, then switch the database to Turso while still hosted on Vercel (realtime temporarily by polling), then move hosting to Workers, then replace polling with a Durable Object realtime hub driven by domain events, and finally cut over to a custom domain and delete the old platforms. Concurrency relies on SQLite's single writer instead of locks.

## User Stories

1. As a maintainer, I want each migration step to leave CI green and the app usable, so that a failure points at one step.
2. As a maintainer, I want Postgres-specific behavior made portable before the database changes, so that the port diff is smaller and each change is checked against current behavior.
3. As an admin, I want report day and hour buckets in America/Bogota time, so that sales by day and hour match the store's business day.
4. As a maintainer, I want every invariant the database enforces today (CHECKs, enums, unique and partial indexes, foreign keys) enforced on SQLite too, so that the port does not weaken data integrity.
5. As an admin, I want money and quantities stored exactly, so that costs, margins, and stock never drift by floating-point rounding.
6. As an operator, I want concurrent orders and inventory operations to stay correct without row or advisory locks, so that two cashiers or cooks cannot double-spend stock.
7. As an operator, I want a retried operation to apply once, so that idempotency keeps working after locks are removed.
8. As an admin, I want reports and stock balances read from a consistent snapshot without blocking writers, so that service is not slowed while I read reports.
9. As a user of any role, I want to sign in after the auth database changes, so that authentication keeps working.
10. As a maintainer, I want login attempts rate-limited across all Worker instances, so that brute-force protection survives the move to Workers.
11. As a mesera, cocina, or caja user, I want screens to keep refreshing while realtime is temporarily polling, so that I do not reload by hand.
12. As a mesera, cocina, or caja user, I want live updates pushed again once the hub exists, so that order and cash changes appear without delay.
13. As a mesera or cocina user, I want status-change notifications (sounds) to fire, so that I learn when an order is ready or new.
14. As an admin, I want live updates delivered only to signed-in users, without amounts or order contents, so that the event stream does not leak data.
15. As a user whose connection dropped, I want all live data refreshed on reconnect, so that missed events cannot leave stale screens.
16. As a developer, I want local development, integration tests, and e2e without Docker or Supabase, so that the local stack is simpler and faster.
17. As a maintainer, I want the manual cloud steps listed as a checklist for the owner, so that no agent provisions or deletes cloud resources on its own.
18. As a maintainer, I want the old platforms (Vercel, Supabase, `pg`, Docker Postgres) removed at the end, so that no dead path remains.

## Implementation Decisions

### Sequence

Each step is one or more pull requests; the next step starts after the previous one merges. Provisioning uses the owner's already-authenticated `turso` and `cf`/Wrangler CLIs: an agent may run non-destructive commands (create a database or token, set a secret, deploy to `workers.dev`) when the step calls for them; deleting resources, changing plans, and attaching domains stay with the owner.

**0. Dependency refresh.** Per [its spec](dependency-refresh.md). Prerequisite for everything below.

**1. Portable preparation (still Vercel + Postgres).**

- Declare every CHECK that today exists only in hand-written SQL (e.g. `0011`, `0013`, `0016`, `0018`) with Drizzle `check()`, keeping the existing constraint names, so the step-2 baseline generation owns them. Write portable expressions: `num_nonnulls(a, b) = 1` becomes `((a is not null) + (b is not null)) = 1`, `btrim` becomes `trim`.
- Move the two SQL decimal computations to `decimal.js` (`Exact`) inside their write transactions: [reservations.ts:558](../../packages/api/src/lib/inventory/reservations.ts#L558) and [corrections.ts:92](../../packages/api/src/lib/inventory/corrections.ts#L92).
- Fix report time zones: day bounds from `businessDate()` in America/Bogota and hour buckets in America/Bogota (fixed -05:00, no DST), replacing server-local day bounds ([report-queries.ts:119](../../packages/api/src/routers/orders/report-queries.ts#L119)) and `extract(hour …)`. Prefer an expression or JS bucketing that ports to SQLite unchanged. Cover with tests at day and hour boundaries.
- Realtime: replace the Supabase adapter with a polling adapter behind the existing `useRealtimeTable` API that invalidates the subscribed tables every ~5 s, and remove `@supabase/supabase-js` and `VITE_SUPABASE_*`. Notification sounds are off until step 4.
- `packages/env` validates an injected env object as well as `process.env`, so the Worker can pass `cloudflare:workers` env in step 3.
- Replace the auth middleware's self-fetch ([middleware/auth.ts:8](../../apps/web/src/middleware/auth.ts#L8)) with `auth.api.getSession({ headers })`.

**2. Database → Turso (still Vercel, Node runtime).** This is a wide refactor: its pull requests share the integration branch `migration/turso`, and CI is promised green only when that branch merges.

- Driver `@libsql/client` + `drizzle-orm/libsql`; drizzle-kit `dialect: "turso"`.
- Rewrite the schema in `sqlite-core`, following the [inventory](../research/cloudflare-turso-migration.md#postgres-feature-inventory):
  - Quantities (`numeric(20,6)`) and money/valuation (`numeric(28,10)`) as `text` holding the canonical strings from [decimal.ts](../../packages/api/src/lib/inventory/decimal.ts). Never NUMERIC affinity. Provide a column helper/type so these columns are not used in SQL `ORDER BY`, comparisons, or `sum()`.
  - Enums as `text({ enum })` plus a `check()` built from the same `as const` array.
  - `jsonb` as `text({ mode: "json" }).$type<T>()`; timestamps as `integer({ mode: "timestamp_ms" })`; `date` as `text` `YYYY-MM-DD`; booleans as `integer({ mode: "boolean" })`.
  - Where history order relied on distinct `clock_timestamp()` values, add an explicit tiebreaker (millisecond ties become possible).
- Delete all Postgres migrations, their README, and `packages/db/supabase/`. Generate one SQLite baseline migration plus one custom migration holding the `stock_item.revision` triggers (`AFTER INSERT/UPDATE/DELETE … FOR EACH ROW`, new value `lower(hex(randomblob(16)))`) and any CHECK drizzle-kit does not emit. Drop RLS and the realtime publication. Enable and verify foreign-key enforcement.
- Concurrency per ADR 0006: delete the 31 `.for("update")` and 15 `pg_advisory_xact_lock` calls; every read-then-write runs inside one `db.transaction` (drizzle 0.45.4 opens `BEGIN IMMEDIATE`). Keep operation-id lookups and their unique indexes for idempotency.
- The 14 `repeatable read, read only` transactions: `db.batch([...])` where the reads must be mutually consistent, plain reads otherwise. No read-only work in write transactions.
- Better Auth: `provider: "sqlite"`, `schema/auth.ts` regenerated with `npx auth@1.7.30 generate --adapter drizzle --dialect sqlite` (admin plugin columns included), `rateLimit.storage: "database"`.
- Seeds and e2e helpers replace `TRUNCATE … RESTART IDENTITY CASCADE` with ordered `DELETE FROM`.
- Local dev and e2e run against `turso dev --db-file`; integration tests use temporary `file:` databases and no longer start Docker Postgres ([integration/run.ts](../../packages/api/integration/run.ts)); CI drops Docker.
- Measure statements per heaviest procedure (production, inventory cutover, encargo handover) to size the 5 s transaction budget for step 3.
- Provisioning: `turso db create alina --location aws-us-east-1`, `turso db show alina --url`, `turso db tokens create alina`. If the Starter plan refuses the new database (its `locations` quota already read 3/3), stop and ask the owner to upgrade or free a slot. The owner sets `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN` on Vercel and keeps Vercel functions in a US East region; then run migrations and seed users against it.

**3. Hosting → Workers.**

- First task: a short spike on Workers deciding whether `db` and `auth` stay at module scope (default) or are created per request (fallback if cross-request I/O errors appear).
  - **Decided by the spike ([#61](https://github.com/yersonargotev/alina/issues/61)): `db` per request, `auth` at module scope.** The Worker entry wraps each request in `withDatabase(createDatabase(env))`; `db` is an `AsyncLocalStorage`-backed proxy, so callers are unchanged, and Bun scripts and tests fall back to one database from env. The Better Auth instance stays at module scope because its only I/O goes through `db`.
  - Evidence (local workerd against `turso dev`, waves of ~37 overlapping requests with a sign-in per wave): module-scope `db` failed 345 of 387 requests on the production bundle and left the Worker hung until restart; per-request `db` failed 0 of 1147. Cause: `@libsql/client`'s `HttpClient` caps concurrency at 20 with `promise-limit`, so a queued statement is started from another request's context, workerd cancels its `fetch`, and the slot is never released. Unlimited concurrency also passed, but the shared client keeps other cross-request state. Details: [#48 comment](https://github.com/yersonargotev/alina/issues/48#issuecomment-7686657441).
- `@cloudflare/vite-plugin` 1.x + `wrangler.jsonc` (`nodejs_compat`, current `compatibility_date`) + `src/server.ts`; deploy with `wrangler deploy`. Remove Nitro and `dotenv` from the server bundle; `wrangler types` for env typing.
- Env: the Worker reads `env` from `cloudflare:workers`; Bun scripts (seed, drizzle-kit) keep `process.env`. `packages/env` validates both sources with the same schema.
- Driver entry `@libsql/client/web` + `drizzle-orm/libsql/web`.
- `placement.region` pinned to the Turso region.
- Better Auth on Workers: `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`, secure cookies explicit in production (do not depend on `NODE_ENV` visibility), the `workers.dev` host listed explicitly in `BETTER_AUTH_ALLOWED_HOSTS` (no `*.workers.dev` wildcard).
- Verify the bundle uses the `workerd` (native) scrypt, not `@noble/hashes/scrypt`.
- Manual checklist: upgrade the existing Cloudflare account to Workers Paid; authenticate Wrangler (the `cf` CLI session may not cover Wrangler 1.x deploys; verify); set secrets with `wrangler secret put`; deploy to `workers.dev`; Vercel stays as a fallback until step 5.

**4. Realtime → Durable Object hub.**

- `packages/realtime` owns the event contract (topics and domain-event types), the client (WebSocket client with reconnect and backoff, `useRealtimeTopic(topic)` replacing `useRealtimeTable(table)`), and the hub Durable Object class; `apps/web/src/server.ts` re-exports the class; `packages/api` depends only on the contract.
- One hub instance (`getByName("store")`) using the WebSocket Hibernation API.
- The upgrade requires a valid Better Auth session (any role). Events carry only ids, statuses, and `waitressId`; clients refetch through tRPC, which enforces role permissions.
- Topics are exactly today's six: `order`, `order_item`, `product`, `store_settings`, `cash_shift`, `notification_config`. Inventory stays without realtime.
- Mutations record events during the procedure; a tRPC middleware publishes them after commit and `await`s the hub call. A failed publish is logged and does not fail the mutation. No sequence numbers or replay: the client invalidates all realtime-backed queries on every (re)connect.
- Notifications use domain events emitted at the order state machine (`order.created`, `order.items_added`, `order.status_changed { orderId, from, to, waitressId }`); the client keeps role/user filtering and the sound map.
- Delete the polling adapter.

**5. Cutover.**

- Custom domain on the Worker; add it to `BETTER_AUTH_ALLOWED_HOSTS` and the site URL.
- Remove `pg`, `@types/pg`, Supabase CLI config, Docker-based local stack, and Vercel config; rewrite [local-dev.md](../local-dev.md) for `turso dev` + `vite dev` and update `AGENTS.md` commands.
- Manual checklist: move Turso to the Developer plan before going live; attach the domain; delete the Vercel project and the Supabase project after confirming the Worker works.

### Decisions

| Decision | Choice |
| --- | --- |
| Vite plugin | 1.x with `wrangler.jsonc`; migration to 2.x / `cf deploy` is out of scope |
| Drizzle | 0.45.4; v1 deferred until GA |
| Decimals | TEXT, arithmetic in `decimal.js` |
| Enums | `text({ enum })` + CHECK |
| `stock_item.revision` | SQLite triggers in a custom migration |
| Locks | Removed; single-writer write transactions (ADR 0006) |
| Snapshot reads | `db.batch` or plain reads |
| Workers plan | Paid from step 3 |
| Turso | Free during development, Developer before go-live, `aws-us-east-1` |
| Domain | `workers.dev` in steps 3–4, custom domain at cutover |
| Auth rate limit | `storage: "database"` |
| Realtime | Own Durable Object hub, no PartyServer, own small client, domain events |
| Worker `db` / `auth` scope | `db` per request (`withDatabase`), `auth` at module scope (spike #61) |

## Testing Decisions

- Every step keeps `bun run check`, `check-types`, unit tests, integration tests, and e2e green.
- Step 1: report tests at Bogota day and hour boundaries; integration tests for the two decimal computations moved to JS.
- Step 2: integration tests run on temporary `file:` libSQL databases with the generated migrations applied; add tests that the CHECKs, enum CHECKs, and foreign keys reject invalid rows, that the `revision` triggers change `stock_item.revision` on movement inserts/updates/deletes, and that concurrent procedures (e.g. two reservations against the last stock) serialize correctly. e2e runs against `turso dev`. The `/web` HTTP driver path is covered only by e2e from step 3.
- Step 3: on the `workers.dev` deployment, verify sign-in (scrypt CPU), a full mesera → cocina → caja order flow, an inventory production, and an encargo handover; record the heaviest transaction's duration against the 5 s limit.
- Step 4: tests for the event contract and the publish-after-commit middleware (no publish on rollback, mutation succeeds when publish fails); e2e that a status change in one session updates another session and triggers its notification; reconnect invalidation.

## Out of Scope

- Vite plugin 2.x, `cloudflare.config.ts`, and `cf deploy`.
- Drizzle v1, Turso concurrent writes/MVCC (`BEGIN CONCURRENT`), the Turso engine, D1, embedded replicas.
- Workers on Postgres via Hyperdrive; Supabase Broadcast as an interim transport.
- Event sequence numbers or replay, inventory realtime topics, KV secondary storage for Better Auth.
- Data migration (there is no production data).

## Further Notes

- Risks to watch: write-lock hold time across Worker↔Turso round trips (placement is part of correctness), TEXT decimals misused in SQL, millisecond timestamp ties, Turso Cloud foreign-key enforcement (unverified), Vite plugin 1.x maintenance horizon, Turso now being part of Supabase.
- Unverified until tried: whether Wrangler reuses the `cf` CLI's OAuth session. The spike (#61) confirmed the Vite plugin build imports scrypt from `node:crypto` (workerd's native implementation), not `@noble/hashes/scrypt`.
