## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Admin can configure how a product uses shared ingredients or prepared components and inspect its current material estimate, while operational users receive only the preparation information they need.

## Acceptance criteria

- [ ] Configure direct-stock, recipe-prepared, and intentionally untracked policies independently from fulfillment mode, with explicit output/yield and compatible stock identities.
- [ ] Configure generic ingredients/components and option effects for extras, removals, and substitutions; aggregate repeated/shared items and validate positive quantities and compatible units.
- [ ] Publish immutable recipe revisions and retain the option interpretation and unit factors used by downstream operations. Later edits cannot modify an already-selected revision.
- [ ] A missing or invalid tracked recipe is visibly invalid rather than unlimited stock. Reject cycles and incompatible or archived required components.
- [ ] Distinguish custom output configurations so incompatible prepared goods cannot fulfill a default offering.
- [ ] Display the current ingredient-and-packaging material estimate and margin over materials to admin, preserving incomplete-cost indicators. A cost change does not publish a menu price.
- [ ] Operational recipe/availability projections and live updates respect Q14 and exclude admin-only costs.
- [ ] Real procedure tests cover recipe/option edits, shared-demand aggregation, conversion precision, immutable revisions, invalid configurations, and permission-filtered estimates.

## Blocked by

- [#5](https://github.com/yersonargotev/alina/issues/5): Receive exact stock quantities with lots and purchase costs
