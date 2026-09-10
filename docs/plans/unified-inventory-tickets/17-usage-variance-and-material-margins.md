## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Admin can compare physical counts, theoretical usage, waste, own consumption, and historical material margins across everyday service, portions, and encargos using the correct original quantities and values.

## Acceptance criteria

- [ ] Reconcile observed changes between physical counts with receipts, production, conversions, sales, waste, own consumption, returns/corrections, and remaining stock.
- [ ] Distinguish recipe-derived theoretical use from observed usage and unexplained variance; recorded waste or own consumption must not be counted again as unexplained loss.
- [ ] Historical material margins use agreed sale amounts and original posted costs, including portion-value transfers and fulfilled encargo quantities.
- [ ] Current recipe estimates use current revisions and costs and remain clearly separate from historical material margins and total business profit.
- [ ] Show incomplete historical/current cost data explicitly, including legacy openings and derived output; later known costs or valuation baselines do not rewrite earlier results.
- [ ] Do not present cancellation retention, advance collections, or refunded amounts as additional product sales; monetary event reports and fulfillment/material reports retain their distinct dates and purposes.
- [ ] Admin can filter and follow links to supporting count, lot, movement, agreement, payment, and correction history. Cost information is excluded from non-admin procedures and realtime projections.
- [ ] Real procedure tests use receipts with changing costs, whole/portion production, immediate and revised encargos, counts, waste/own consumption, refunds, and cross-period events to prove reconciliation.
- [ ] Verify that catalog/recipe edits after a historical sale leave its report values unchanged and that price modifiers are included exactly once.

## Blocked by

- [#8](https://github.com/yersonargotev/alina/issues/8): Reconcile counts and correct lot dates or current valuation
- [#12](https://github.com/yersonargotev/alina/issues/12): Convert whole products into portions and sell the resulting stock
- [#19](https://github.com/yersonargotev/alina/issues/19): Complete pickup or home delivery only after full payment
