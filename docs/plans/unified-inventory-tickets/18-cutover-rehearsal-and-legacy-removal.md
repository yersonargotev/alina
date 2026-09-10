## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Alina can activate the completed inventory capabilities through a documented, rehearsed cutoff with reconciled opening data and a single stock authority, then retire obsolete counters and fixtures safely.

## Acceptance criteria

- [ ] Review mappings for every legacy tracked product, including zero, and preserve intentionally untracked behavior. Never infer that a kitchen counter represents ingredients.
- [ ] Require explicit resolution of already-debited active legacy orders before final activation; do not auto-cancel them or consume their stock again.
- [ ] Rehearse real opening quantities, applicable lots/dates, incomplete cost facts, price-history openings, and historical monetary preservation without fabricating missing history.
- [ ] Confirm that all migrated items already exclude legacy writers as established in [#7](https://github.com/yersonargotev/alina/issues/7). Remove obsolete counters, helpers, admin form assumptions, stale fixtures, and unused paths only after every consumer uses the unified authority.
- [ ] Temporary coexistence has one documented writer per physical item; no independent legacy/new double balance survives activation.
- [ ] Produce an operator-reviewable cutoff/reconciliation procedure and rehearse it with disposable legacy fixtures, including refusal and recovery when preconditions fail.
- [ ] Document rollback before new writes and the preservation requirements after new movements exist; restoring an old database snapshot is not an application rollback.
- [ ] Run the approved real-procedure suite and critical role/browser journeys against a verified disposable target, including cross-session availability and cash reconciliation.
- [ ] Demonstrate the final end-to-end supported scope: receipt → production/portions → immediate sale or encargo → revision/cancellation/payment/handover → reconciled reports, with quantity/value/lot/history invariants intact.

## Blocked by

- [#20](https://github.com/yersonargotev/alina/issues/20): Report reconciled usage, variance, and historical material margins
