## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Mesera and caja can take and manage an encargo with its customer details, products/options, agreed quotation, fulfillment date, and future requirements without requiring a table, cake-only model, or fixed advance.

## Acceptance criteria

- [ ] An encargo supports multiple arbitrary products, selected options/customizations, customer name/phone, fulfillment date, and address/delivery details when applicable.
- [ ] Allow responsible confirmation without an advance and clearly show total, paid amount, and balance; payment entry itself is delivered by [#14](https://github.com/yersonargotev/alina/issues/14).
- [ ] Snapshot the confirmed quantities, final prices, options, descriptions, and relevant recipe/price revisions using [#4](https://github.com/yersonargotev/alina/issues/4)'s history contract.
- [ ] Later catalog changes leave the confirmed agreement unchanged. Future explicit quote revisions preserve this original agreement.
- [ ] Confirmation computes or records future requirements and shortages without reserving or consuming current stock and without claiming missing quantities are allocated.
- [ ] Provide an encargo list/detail and customer-facing agreement summary that distinguishes confirmation, preparation, handover, and payment.
- [ ] Keep role responsibilities explicit: taking an encargo does not grant payment, adjustment, or cost-reading permissions.
- [ ] Real procedure tests cover multiple product types, missing mandatory delivery/contact data, no-advance confirmation, immutable prices, future shortages, retries, and no unintended physical effect.

## Blocked by

- [#9](https://github.com/yersonargotev/alina/issues/9): Configure versioned recipes, options, and material estimates
