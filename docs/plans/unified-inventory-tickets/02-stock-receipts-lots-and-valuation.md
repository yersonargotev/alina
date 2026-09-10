## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Admin can register a physical stock item, receive it in its supplier unit, and inspect the resulting quantities, applicable lots/expiry alerts, purchase costs, and movement history. This establishes the shared inventory authority for subsequent flows.

## Acceptance criteria

- [ ] Stock items support canonical grams, millilitres, or units, allowed increments, configurable purchase units/packs, thresholds, and applicable lot/expiry tracking. Stock identity is separate from the sellable product.
- [ ] Receipts preserve entered decimal quantity/unit/factor, canonical quantity, actual purchase cost or explicit incomplete-cost status, source, actor/time, and applicable lot/date breakdown.
- [ ] Use the parent's exact decimal-string quantity/valuation contracts throughout procedure inputs, database values, arrays/JSON, and returned data. Reject invalid range, precision, increments, or incompatible conversions.
- [ ] A receipt posts its movements, item/lot quantities, and current valuation in one transaction. Known costs produce the selected quantity-weighted average; an incomplete pool is not falsely valued using only known incoming costs.
- [ ] Admin can view current and previous receipt costs; operational users see permitted quantities/dates without cost leakage. Preserve depleted/archived references and prevent configuration changes from invalidating history.
- [ ] Display physical and eligible available quantities, low-stock information, and configurable upcoming-expiry alerts. Expired physical quantities remain recorded; missing required eligibility facts remain explicit.
- [ ] Provide a shared balance/operation boundary ready for reservation-aware availability and later consumers. New items have no independent legacy product-counter writer.
- [ ] Using the harness from [#4](https://github.com/yersonargotev/alina/issues/4), verify fractional receipt round trips, unit-factor snapshots, separate lots/dates, changing receipt costs, incomplete valuation, rollback, duplicate retry, and conflicting-payload rejection.
- [ ] Keep this slice bounded to setup, receipts, queries, and initial valuation. Reservation allocation belongs to [#7](https://github.com/yersonargotev/alina/issues/7); administrative corrections belong to [#8](https://github.com/yersonargotev/alina/issues/8).

## Blocked by

- [#4](https://github.com/yersonargotev/alina/issues/4): Preserve catalog price history and agreed receipt amounts
