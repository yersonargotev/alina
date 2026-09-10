## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

When an encargo changes after preparation has begun, staff can account for actual affected output and consumed materials while distributing prepared quantities among resale, waste, and own consumption and settling the money correctly.

## Acceptance criteria

- [ ] Apply revisions and partial cancellation only to selected affected quantities, retaining unaffected prepared/unprepared quantities and their agreements.
- [ ] Distinguish in-progress consumed inputs from actual finished output. Zero or partial output cannot create fictional recoverable products.
- [ ] Allocate actual prepared quantities among another sale, waste, and own consumption, including mixed destinations that reconcile exactly to affected output.
- [ ] Preserve ingredient consumption and source/output lots/configuration/value; classify consumed-material loss without a second raw-stock debit.
- [ ] Retained output remains usable only if eligible and compatible, with no extra receipt of already-present stock and no expiry reset.
- [ ] Integrate admin refund authorization/caja execution with revised balances. Explicitly distinguish cancellation retention from payment credit applied to remaining active quantities.
- [ ] Expose a reviewable combined disposition/settlement history while keeping financial events distinguishable from physical effects.
- [ ] Real transaction tests cover mixed destinations, partial/in-progress production, amount reductions, retained-credit allocation, expired output, concurrency, failures, and identical/conflicting retries.
- [ ] Verify the roles through the complete UI flow; this ticket completes the prepared-quantity extension of [#17](https://github.com/yersonargotev/alina/issues/17)'s already-working unprepared revisions.

## Blocked by

- [#11](https://github.com/yersonargotev/alina/issues/11): Serve recipe orders through preparation, output, and cancellation
- [#17](https://github.com/yersonargotev/alina/issues/17): Revise quotations and partially cancel unprepared quantities
