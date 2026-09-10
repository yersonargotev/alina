## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Staff can record a variable whole-to-portion conversion and sell the resulting portions while preserving physical origin, dates, and material value.

## Acceptance criteria

- [ ] Select actual source quantity and actual/configured portion yield for each conversion; no universal portion count is required.
- [ ] Remove the converted intact source and receive only the actual portions atomically. The same physical output cannot remain available both whole and as portions.
- [ ] Respect commitments on the whole source: a conversion cannot consume quantities reserved for another operation or leave their whole-product promises unsupported.
- [ ] Retain compatible product/option identity, source/output lineage, applicable dates, and the source valuation applied at conversion.
- [ ] Conserve transferred material value with explicit loss treatment and deterministic rounding residuals. Do not re-consume original recipe ingredients.
- [ ] A simple cut cannot restart or clear expiry. Expired source/output remains ineligible for sale even if physically retained.
- [ ] Support a conversion followed by portion sale through existing stock order/handover behavior; a combined first-sale interaction is allowed only if both effects are atomic.
- [ ] Expose conversion and remaining portion quantities to authorized operators, with cost details restricted to admin.
- [ ] Real procedure tests prove variable yields, single source availability, fraction/cost precision, history preservation, expiry continuity, retry/cancellation behavior, and conversion racing with reservation or handover.

## Blocked by

- [#10](https://github.com/yersonargotev/alina/issues/10): Record production, work in progress, and actual output
