## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Admin can correct a physically verified inventory discrepancy, an incorrectly recorded lot date, or a supported current valuation while preserving history and handling affected commitments.

## Acceptance criteria

- [ ] A count captures a cutoff/version and records the difference as an explained adjustment. Detect intervening operations instead of overwriting sales with a stale absolute value.
- [ ] Show affected item/lot quantities and commitments before applying a correction. Reallocate or expose shortages when corrected quantity/date invalidates reservations; never continue promising nonexistent stock.
- [ ] Date corrections preserve old/new facts, actor/time, and reason and revalidate eligibility. They cannot silently reset expiry through portioning or cancellation recovery.
- [ ] Allow a supported current-value correction or baseline without changing physical quantity. Preserve original receipt and movement costs and mark the correction explicitly.
- [ ] Known receipts added to a pool with unknown valuation do not fabricate a complete average. Demonstrate incomplete valuation on existing sale/non-sale movements, full depletion, and later establishment of a known current pool without rewriting old costs; production output propagation is covered by [#10](https://github.com/yersonargotev/alina/issues/10).
- [ ] Admin can inspect the adjustment/correction and its source. Cocina, caja, and mesera cannot obtain adjustment or cost permissions through ordinary settings.
- [ ] Real transaction tests cover count-versus-sale races, reservation invalidation, correction retry/conflict, quantity/value reconciliation, and immutable prior history.

## Blocked by

- [#7](https://github.com/yersonargotev/alina/issues/7): Sell existing stock with FEFO reservations and one handover debit
