# Isolated procedure verification

Run `bun -F @alina/api test:integration` with Docker running. The runner creates
one PostgreSQL 17 container, a random loopback port and password, and a temporary
working directory. It verifies the container label and loopback binding before
schema setup, then rechecks ownership before stopping the container. It never
uses the ordinary application's database URL or environment file. PostgreSQL
storage is disposable and removed with the container, including after test failure.
Readiness probes TCP: the official image's temporary socket-only bootstrap
server can report ready before it stops and starts the final server.

Tests run in a separate Bun process, so existing `mock.module` transaction mocks
cannot leak into the real procedure suite. Fixtures create catalog and orders
through public procedures; authentication identities, legacy fixtures and a
history-write failure trigger are the limited database-level setup. Concurrent
procedure calls acquire independent pool connections and must produce a complete
price-history chain. Assertions inspect public procedure results.

For browser verification, run `bun packages/api/integration/run.ts --serve`.
This creates another disposable database, starts the app on port 3104 and seeds
four role accounts (`admin`, `mesera`, `cocina`, `caja` at `alina.com`, password
`Alina.312`). Stop with Ctrl+C to remove the container. A paid order contains two
$6 coffee units ($5 base plus $1 oat option). Edit catalog prices and names, inspect
history, then reprint it: the original description and $12 total must remain.
This standalone PostgreSQL environment does not provide Supabase realtime; use
navigation/reload for verification. Do not use it to claim realtime coverage.

## Price history and legacy agreements

Apply `packages/db/src/migrations/0006_catalog_price_history.sql` before deploying
the new readers/writers. This is a separately authorized deployment operation;
the delivery workflow only rehearses it in the disposable database. The migration
is repeatable, adds nullable descriptions without backfilling today's names, and
records the known current catalog/option values with no invented previous price
or actor. USD is the existing selling-price currency, in integer cents.

New entries record their initial value and actor. Actual price changes append
history in the same transaction as the catalog write, locking the edited row.
Option and actor IDs remain in history even if those entities are later removed.
Existing API callers may omit the newly optional reason; the UI reports missing
reasons explicitly, and requires a reason for price changes submitted by the new
admin editors. Renames and unchanged-price edits do not fabricate price events.

Order reads preserve the nested product response shape but project its name,
description and base amount from the recorded agreement. A legacy missing name
is shown as `Descripción histórica no registrada`. Stored order totals and option
snapshots are never recalculated from today's catalog.

Run `bun packages/api/integration/run.ts --e2e` for the complete existing browser
suite on another isolated database and app. Install Chromium first with
`bun x playwright install chromium` from `apps/web`. Authentication files and
browser results stay in the temporary directory; the operator's saved sessions,
app environment and normal local database are untouched. The initial catalog
has no options because the existing generic order-creation journey expects an
immediately addable product. The manual mode supplies the priced option instead.

The configured `bun run check-types` currently checks only `@alina/ui`. Direct
API and web `tsc --noEmit` checks have existing baseline diagnostics; the pricing
change was compared against `82d356f` and introduced none. CI retains the configured
check and executes the full unit, real-procedure and browser suites separately.

CI runs each tracked unit-test file in its own Bun process, with explicit dummy
web environment values and environment-file loading disabled. Existing module
mocks otherwise leak between files, and filesystem-dependent discovery order can
hide that leakage locally. This also keeps SEO tests independent of a local `.env`.

## Exact stock receipts

The runner discovers all `*.integration.ts` suites, rebuilds only the four empty
inventory tables inside its verified disposable container using the real
`0007_stock_receipts.sql` deployment migration, and applies that migration twice
before any fixtures or browser accounts are created. The server/test environment

uses `TZ=UTC` for the existing date-based browser fixtures; inventory expiry always
uses `America/Bogota` independently. Procedure tests cover exact quantities, lots,
weighted and incomplete valuations, concurrent operations, idempotency, rollback,
archived references, role projections, and the SQL RLS permission boundary.

Quantity and conversion inputs, stored JSON factors, and query outputs remain
strings. Quantities use `NUMERIC(20,6)`; stock values and canonical-unit purchase
costs use `NUMERIC(28,10)` in USD minor units, matching the existing price currency.
`decimal.js` has 80 significant digits for intermediates. Precision/range and
increment validation precede storage. Unit-cost division rounds half-up at ten
places; lot value allocation rounds earlier shares down at ten places and assigns
the residual to the final entered lot, so movements reconcile to the receipt.
A null purchase cost explicitly denotes incomplete cost; a pool with unknown
value stays incomplete after known receipts. Display formatting never changes
stored quantities or movement valuations.

`lib/inventory/operations.ts` owns receipt transaction identity, item locking,
conversion snapshots, lot movements and the pool update. A retry returns stable
`{receiptId,itemId}` references, and conflicting data under that identity is
rejected. `lockStockItem` and the transaction-aware `stockBalance` are the shared
boundary for later consumers; multi-item consumers must lock ascending item IDs.
Availability currently subtracts zero reservations; allocation belongs to #7.
List/detail readers use one repeatable-read snapshot so their item, lots, and
history agree even when receipts are concurrent. This path does not write legacy
sellable-product counters. Operational responses omit cost fields and raw receipt
payloads; all four tables have RLS enabled with no direct client policies.
