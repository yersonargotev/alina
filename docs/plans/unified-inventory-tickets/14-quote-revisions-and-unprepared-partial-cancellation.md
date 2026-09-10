## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Caja can add or change unprepared products/options and cancel only selected unprepared quantities, with a reviewed quote, adjusted commitments, and preserved agreement/payment history.

## Acceptance criteria

- [ ] Create an explicit agreement revision for new or changed quantities using reviewable prices; unchanged quantities retain their confirmed prices despite catalog edits.
- [ ] Partial cancellation affects only the chosen unprepared quantity and preserves the remainder, its history, and applicable commitments.
- [ ] Recalculate future requirements/reservations and the monetary balance from the accepted revision without overwriting payments or posted facts.
- [ ] Additional requirements must acquire valid stock commitments when the encargo is scheduled; a failed increase leaves the original revision and reservations intact.
- [ ] Expose excess paid money and resolve the relevant refund/retention through [#16](https://github.com/yersonargotev/alina/issues/16)'s authorization and event history; no silent refund or price change is allowed.
- [ ] Distinguish money retained as settlement for cancelled quantities from payment credit allocated to the remaining active quantities; the same received money cannot fulfill both purposes.
- [ ] Keep unrelated prepared quantities intact. Changes that affect actual prepared output are explicitly handled by [#18](https://github.com/yersonargotev/alina/issues/18) rather than silently pretending that output was unprepared.
- [ ] Provide a before/after revision summary with affected quantities, prices, balance, and shortages to authorized operators.
- [ ] Real transaction tests cover option/product changes, price increases and reductions, partial cancellations, stale concurrent revisions, retries, and preservation of unaffected quantities.

## Blocked by

- [#16](https://github.com/yersonargotev/alina/issues/16): Cancel an unprepared encargo with authorized refund or retention
