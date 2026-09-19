# Database Migrations

This project uses `drizzle-kit push` for development and keeps manual SQL
migration files here for production deployments.

## Important: Supabase Realtime after reset / push

`drizzle-kit push` manages tables, columns, enums, and indexes, but it does
**not** restore Postgres publication membership for Supabase Realtime.

If the database is recreated, reset, or rebuilt, you must re-add
`public."order"` and `public.order_item` to `supabase_realtime`, otherwise the
UIs for cocina, caja, mesera, and admin will stop refreshing on order changes.

Run:

```bash
psql "$DATABASE_URL" -f packages/db/src/migrations/0003_enable_orders_realtime.sql
```

## Applying migrations

Run these files against your production database in order:

```bash
# From the project root, connect to your Supabase DB and run:
psql "$DATABASE_URL" -f packages/db/src/migrations/0001_admin_plugin.sql
psql "$DATABASE_URL" -f packages/db/src/migrations/0002_add_payment_method.sql
psql "$DATABASE_URL" -f packages/db/src/migrations/0003_enable_orders_realtime.sql
```

## Files

- `0001_admin_plugin.sql` — Adds `banned`, `ban_reason`, `ban_expires` to
  `user` table and `impersonated_by` to `session` table (Better Auth admin
  plugin fields). Safe to run on existing databases — uses `IF NOT EXISTS`.
- `0002_add_payment_method.sql` — Adds `payment_method` to `order`.
- `0003_enable_orders_realtime.sql` — Re-adds `public."order"` and
  `public.order_item` to `supabase_realtime` after resets/rebuilds.
- `0006_catalog_price_history.sql` — Adds recorded agreement descriptions and
  currency, append-only catalog price history, and known-price rollout baselines.
  Existing unknown descriptions remain null. Apply before the new application
  version, under separately authorized deployment; rehearsal is covered by
  `bun -F @alina/api test:integration`.
- `0007_stock_receipts.sql` — Adds independent stock items, purchase receipts,
  lots and movements with exact decimal quantities and material valuations.
  Retains references without cascading history deletion and enables RLS with
  no browser-facing policies. Does not migrate legacy product counters or add
  tables to realtime publication. Apply before using inventory routes, under
  separately authorized deployment. The disposable integration harness
  rehearses creation from this SQL and repeat application; see
  [stock receipt validation](../../../../docs/validation/stock-receipts.md).
- `0008_stock_removals.sql` — Adds non-sale stock removals (waste and own
  consumption) with per-lot remaining balances, removal-sourced ledger
  movements, and linked audited corrections. Existing lots start with their
  full received quantity available. Apply after `0007_stock_receipts.sql`,
  under separately authorized deployment; rehearsal is covered by
  `bun -F @alina/api test:integration`.
- `0010_stock_corrections.sql` — Adds audited count, lot-date and current-value
  corrections, linked ledger entries and stock revision triggers. Apply after
  `0009_direct_stock.sql`, under separately authorized deployment. These triggers
  are required after a development `drizzle-kit push` too: schema push cannot
  install them. They invalidate physical count cutoffs on every item, lot or
  reservation write, including changes that restore the previous balance.
  The disposable integration harness rehearses SQL creation and repeat application.
- `0019_encargo_revisions.sql` — Adds quote-revision lineage and the accepted
  before/after summary on `encargo_agreement_revision`. Payments and refunds
  remain immutable; remaining due is still payments minus refunds. Apply after
  `0018_encargo_refunds.sql`, under separately authorized deployment.
- `0022_inventory_cutover.sql` — Adds append-only catalog cutover finalize and
  rollback events. Does not copy leftover product counters, drop `stock_count`,
  or invent opening history. Apply after `0021_encargo_handover.sql`, under
  separately authorized deployment. Rehearsal is covered by
  `bun -F @alina/api test:integration`.
