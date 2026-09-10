## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

An unprepared encargo can be cancelled, its unused commitments released, and its money explicitly refunded or retained through admin authorization and caja execution.

## Acceptance criteria

- [ ] Scope this complete flow to an encargo with no consumed inputs or actual prepared output; retain the agreement/history while releasing only its unused reservations.
- [ ] Admin records the refund/retention decision, amount, and reason, allowing none, partial, or full return of received money.
- [ ] Caja can execute only a matching authorization, once. A changed amount, repeated request, or concurrent execution cannot reuse it improperly.
- [ ] Refunds cannot exceed actual payments less prior refunds. Refund events preserve the original payments and are attributed to their actual cash event/session.
- [ ] Cancellation and monetary state remain distinguishable when execution is pending; a refund decision itself never changes physical stock.
- [ ] Record retained cancellation money without inventing a product sale or crediting the same amount twice.
- [ ] Expose cancellation, authorization, pending execution, and final settlement history through the relevant admin/caja interfaces; operational views remain cost-filtered.
- [ ] Real transaction tests cover whole cancellation, reservation release, zero/partial/full refunds, pending execution, unauthorized roles, concurrent over-refund attempts, and atomic/retry behavior.

## Blocked by

- [#14](https://github.com/yersonargotev/alina/issues/14): Record advances and balance collections in cash history
- [#15](https://github.com/yersonargotev/alina/issues/15): Schedule encargo stock and record assigned production
