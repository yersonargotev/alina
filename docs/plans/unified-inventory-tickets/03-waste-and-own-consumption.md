## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Cocina, caja, and admin can record where physical quantities went without inventing a customer sale, and inspect the resulting traceable non-sale movement.

## Acceptance criteria

- [ ] Record a selected item/lot, quantity, actor/time, and reason distinguishing waste from own consumption through an operator-facing form and history.
- [ ] Remove the physical quantity and applicable current material value once, with an immutable source operation and preserved valuation status.
- [ ] Apply the same generic flow to ingredients, packaging, resale goods, and prepared stock; it must not rerun the recipe of an already-produced item.
- [ ] Expired stock can be explicitly removed as waste; reaching its date alone never creates a movement or removes a balance.
- [ ] Reject insufficient quantities and unauthorized roles on the server. Operational responses and live updates exclude admin-only costs.
- [ ] Admin can correct an erroneous removal through a linked audited correction, preserving the original event rather than deleting it.
- [ ] Real procedure tests verify distinct reasons, lot/item reconciliation, incomplete-cost propagation, atomic failure, and identical/conflicting retries.

## Blocked by

- [#5](https://github.com/yersonargotev/alina/issues/5): Receive exact stock quantities with lots and purchase costs
