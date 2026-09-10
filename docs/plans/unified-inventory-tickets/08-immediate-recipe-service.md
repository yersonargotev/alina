## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Immediate recipe orders reserve shared inputs, consume them at preparation start, record actual output, and reach handover or a traceable cancellation without repeated ingredient consumption.

## Acceptance criteria

- [ ] Order confirmation and additions select a recipe/option revision and reserve the operation's full aggregated input demand, regardless of kitchen-routing flags.
- [ ] Starting preparation consumes its own valid reservation atomically and records work in progress once; repeated state transitions do not repeat consumption.
- [ ] Recording ready/actual output receives only what was obtained and keeps that output assigned to the order until handover or disposition.
- [ ] Handover removes the compatible physical output once. Paying, marking ready again, or correcting delivery state never reruns its ingredient recipe.
- [ ] Cancelling before preparation releases input commitments; cancelling in progress does not infer finished stock from consumed inputs.
- [ ] For actual prepared quantities, allocate another-sale, waste, or own-consumption destinations through the established physical-removal flow. Retained output is sold from that output, not by consuming the recipe again.
- [ ] Preserve original line, production, lot, quantity, and valuation references when lines are removed or cancelled; mixed eligible configurations cannot be pooled blindly.
- [ ] Existing kitchen and service interfaces expose useful shortages and recoverable errors without extra screens merely for implementation stages.
- [ ] Real procedure and focused browser tests cover concurrent shared recipes, cancellation at each phase, partial/zero output, expired reservations, retry recovery, and role/cost restrictions.

## Blocked by

- [#10](https://github.com/yersonargotev/alina/issues/10): Record production, work in progress, and actual output
