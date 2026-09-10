## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Cocina can turn configured inputs into the actual quantity of products obtained, including an in-progress preparation, partial yield, or failed batch, with traceable input/output value and lots.

## Acceptance criteria

- [ ] Record inputs against a selected recipe revision and preserve their quantities, option configuration, unit factors, lot origin, and applied valuation.
- [ ] Support a single completed-production entry that posts inputs and actual output atomically when inputs were not posted earlier; a later completion must not consume previously posted inputs again.
- [ ] Starting a tracked preparation records consumed inputs and work in progress without inventing finished quantities. Completion receives only the actual compatible output obtained.
- [ ] Assign applicable production/output lots and dates, keep source/output lineage, and reconcile output value and rounding to the material value consumed.
- [ ] Handle partial output and zero output explicitly. Consumed material loss retains its history without a second raw-stock debit or division by zero.
- [ ] Preserve and propagate incomplete input valuation to output; later recipe or purchase-cost edits do not rewrite this production.
- [ ] Input use respects existing reservations and expiry eligibility; shortage, validation failure, or retry cannot leave a partial production.
- [ ] Provide cocina/admin production entry and progress/output views with admin-only cost details.
- [ ] Real procedure tests cover completed and staged production, partial/zero yields, cost/quantity reconciliation, source dates/configuration, and idempotent phase transitions.

## Blocked by

- [#7](https://github.com/yersonargotev/alina/issues/7): Sell existing stock with FEFO reservations and one handover debit
- [#9](https://github.com/yersonargotev/alina/issues/9): Configure versioned recipes, options, and material estimates
