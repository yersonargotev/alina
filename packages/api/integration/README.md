# Isolated procedure verification

Run `bun -F @alina/api test:integration` (no Docker needed). The runner creates a temporary directory, applies the generated migrations to a fresh libSQL `file:` database inside it, runs the suites, and removes the directory afterwards, including after test failure. It never uses the ordinary application's database URL or environment file, so concurrent runs do not interfere. Pass file-name prefixes to run only some suites, for example `bun -F @alina/api test:integration -- pricing harness`.

Tests run in a separate Bun process, so existing `mock.module` transaction mocks cannot leak into the real procedure suite. Fixtures create catalog and orders through public procedures; authentication identities, legacy fixtures and a history-write failure trigger are the limited database-level setup. Concurrent procedure calls must produce a complete price-history chain. Assertions inspect public procedure results.

For browser verification, run `bun packages/api/integration/run.ts --serve` (requires the Turso CLI). This starts `turso dev` on a free port with a database file in another temporary directory, applies the migrations, starts the app on port 3104 against it and seeds four role accounts (`admin`, `mesera`, `cocina`, `caja` at `alina.com`, password `Alina.312`). Stop with Ctrl+C to stop `turso dev` and remove the database. A paid order contains two $6 coffee units ($5 base plus $1 oat option). Edit catalog prices and names, inspect history, then reprint it: the original description and $12 total must remain. Live screens refresh by polling about every 5 seconds, so a change made in one session appears in another without reloading.

## Price history and legacy agreements

Selling prices are USD integer cents. Price history starts from each entry's recorded initial value; there is no legacy backfill.

New entries record their initial value and actor. Actual price changes append history in the same write transaction as the catalog write, which serializes concurrent edits on SQLite's single writer (ADR 0006). Option and actor IDs remain in history even if those entities are later removed. Existing API callers may omit the newly optional reason; the UI reports missing reasons explicitly, and requires a reason for price changes submitted by the new admin editors. Renames and unchanged-price edits do not fabricate price events.

Order reads preserve the nested product response shape but project its name, description and base amount from the recorded agreement. A legacy missing name is shown as `Descripción histórica no registrada`. Stored order totals and option snapshots are never recalculated from today's catalog.

Run `bun packages/api/integration/run.ts --e2e` for the complete existing browser suite on another isolated database and app. Install Chromium first with `bun x playwright install chromium` from `apps/web`. Authentication files and browser results stay in the temporary directory; the operator's saved sessions, app environment and normal local database are untouched. The initial catalog has no options because the existing generic order-creation journey expects an immediately addable product. The manual mode supplies the priced option instead.

`bun run check-types` typechecks the TypeScript packages and `apps/web`. CI retains that check and executes the full unit, real-procedure and browser suites separately.

CI runs each tracked unit-test file in its own Bun process, with explicit dummy web environment values and environment-file loading disabled. Existing module mocks otherwise leak between files, and filesystem-dependent discovery order can hide that leakage locally. This also keeps SEO tests independent of a local `.env`.

## Exact stock receipts

The runner discovers all `*.integration.ts` suites. The server/test environment uses `TZ=UTC` for the existing date-based browser fixtures; inventory expiry always uses `America/Bogota` independently. Procedure tests cover exact quantities, lots, weighted and incomplete valuations, concurrent operations, idempotency, rollback, archived references and role projections.

Quantity and conversion inputs, stored JSON factors, and query outputs remain strings. Quantities (up to 6 decimal places) and stock values and canonical-unit purchase costs (up to 10, in USD minor units, matching the existing price currency) are stored as canonical decimal TEXT. `decimal.js` has 80 significant digits for intermediates. Precision/range and increment validation precede storage. Unit-cost division rounds half-up at ten places; lot value allocation rounds earlier shares down at ten places and assigns the residual to the final entered lot, so movements reconcile to the receipt. A null purchase cost explicitly denotes incomplete cost; a pool with unknown value stays incomplete after known receipts. Display formatting never changes stored quantities or movement valuations.

`lib/inventory/operations.ts` owns receipt transaction identity, item locking, conversion snapshots, lot movements and the pool update. A retry returns stable `{receiptId,itemId}` references, and conflicting data under that identity is rejected. `lockStockItem` (now in `lib/inventory/stock-item.ts`, with `priceRemoval` and `InventoryTransaction`) and the transaction-aware `stockBalance` are the shared boundary for later consumers; multi-item consumers must lock ascending item IDs. Availability currently subtracts zero reservations; allocation belongs to #7. List/detail readers use one repeatable-read snapshot so their item, lots, and history agree even when receipts are concurrent. This path does not write legacy sellable-product counters. Operational responses omit cost fields and raw receipt payloads.
