## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Admin can change product and option prices with an auditable history, while existing order lines and receipts keep the amounts and descriptions actually agreed. Establish the reusable real-database procedure test harness through this first complete pricing flow.

## Acceptance criteria

- [ ] Catalog product and option price changes retain previous/new amounts, currency, effective/recorded times, actor, and reason; the current value and history update atomically.
- [ ] Newly priced lines snapshot the final unit price, selected option amounts, quantity, and relevant descriptions. Existing lines are not repriced by later catalog edits.
- [ ] Final unit prices already include modifiers: charge calculations, receipt lines, totals, and reprints include each modifier once. Correct the existing receipt-line inconsistency.
- [ ] Admin can inspect price changes in the catalog interface. Historical order and receipt views use recorded agreement data; missing legacy descriptions or price history are not fabricated.
- [ ] Keep integer minor-unit selling/payment amounts and current external contracts; no scheduled or retroactive price-list feature is introduced.
- [ ] Create an isolated PostgreSQL procedure-test process with deterministic fixtures and a verified disposable destination before setup/cleanup. It must not rely on mocked database transactions or the ordinary application environment.
- [ ] Demonstrate through real procedure calls that a price change affects a later line, preserves an earlier line and paid amount, and cannot leave the current price inconsistent with its history.
- [ ] Cover admin-only price writes and historical reads appropriate to existing roles; demonstrate the operator-facing edit/history/reprint flow.

## Blocked by

None (can start immediately).
