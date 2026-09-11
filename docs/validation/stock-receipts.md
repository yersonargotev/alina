# Stock receipt acceptance

Scope: [issue #5](https://github.com/yersonargotev/alina/issues/5), governed by
the [unified inventory specification](../specs/unified-inventory.md).
The public validation boundary is the application tRPC procedures against
disposable PostgreSQL, plus the operator-facing browser flow.

| Acceptance | Implementation and observable proof |
| --- | --- |
| Physical stock identity, canonical units, increments, purchase packs and alert configuration | Inventory create/update procedures and administrative setup form; independent of sellable product counters. |
| Preserve receipt facts and decimal quantities | Receipt procedure and history retain entered quantity, selected unit/factor, canonical quantity, costs, source, actor, dates and lot splits. Fractional round-trip assertions use decimal strings. |
| Exact quantity and valuation contracts | Reject invalid precision, range, increment and conversion before posting. Quantities use `NUMERIC(20,6)` and values use `NUMERIC(28,10)` in currency minor units. |
| Atomic balances, movements and moving average | Real PostgreSQL procedure tests exercise changing costs, incomplete pools, injected failure and concurrent receipts. |
| Historical costs and role isolation | Admin history exposes purchase costs; operational queries expose quantities/dates. Permission tests cover each existing operational role. |
| Availability, low stock and expiry | Separate physical, eligible available, expired and unknown-eligibility quantities; configurable expiry lead time and explicit last-eligible-day convention. |
| Shared inventory authority | New stock has no legacy product-counter writer. The balance/operation boundary is the future integration point for reservations and removals. |
| Reliable retries | Stable operation identity returns the original result for the same payload and rejects conflicting payloads, including concurrent attempts. |
| Bounded delivery | Setup, receipts, queries and initial valuation only. Reservations (#7), administrative corrections (#8), and legacy cutover (#21) remain separate. |

## Repeatable validation

`bun -F @alina/api test:integration` creates and verifies a dedicated disposable
PostgreSQL container before schema setup and tests, then removes that container.
It does not load the ordinary application database environment.

`bun packages/api/integration/run.ts --e2e` runs the browser suite against its
own disposable database and local web server. For interactive verification use
`bun packages/api/integration/run.ts --serve`, then visit
`http://localhost:3104`. Stop that process after verification to clean up its
owned server and database.

The ordinary repository checks are `bun run check` and `bun run check-types`.
Unit tests run one tracked file per Bun process, matching CI, with explicit
test-only Vite variables; the separate processes prevent module-mock leakage.
At baseline `3ad28b5`, the repository type-check task runs only the UI package.
An explicit `bun x tsc --noEmit -p apps/web` reports 83 pre-existing diagnostics
(70 in tests and 13 in production code, including imported API/auth files).
Compare new diagnostics against that baseline rather than describing the
ordinary task as a complete application type check.

The disposable runner fixes its process timezone to UTC, matching CI.
Inventory expiry independently uses `America/Bogota`. This prevents the
pre-existing cashier history date mismatch from making this suite depend on
the developer's OS timezone: that screen defaults to a UTC calendar date while
its server filter uses local midnight. Between 00:00 and 05:00 UTC on a Bogota
host, today's newly paid order can fall outside that default filter. Correcting
the existing cashier history behavior is outside the stock receipt slice.

SQL files are migration artifacts for a separately authorized deployment.
Delivery verification must not apply them to a shared or production database.
