## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Cocina can schedule an encargo's preparation, reserve valid existing products or recipe inputs, and record production whose output remains assigned to that encargo.

## Acceptance criteria

- [ ] Scheduling converts the encargo's current future requirements into actual eligible reservations; confirmation alone remains reservation-free.
- [ ] Allocate by earliest expiry considering planned input-use or product-handover dates. Missing quantities remain visibly unallocated and production is blocked until covered.
- [ ] Use the shared reservation authority so immediate orders and other encargos cannot spend these quantities.
- [ ] At preparation, consume the assigned inputs once using the preserved recipe/options; record actual output and transfer the commitment to that compatible output.
- [ ] Do not simultaneously reserve already-consumed inputs and their resulting output as separate still-needed requirements.
- [ ] Revalidate dates and actual lot selections, reassign ineligible reservations, and report shortages before use or handover.
- [ ] Support existing-stock encargos and staged/single-entry production without an artificial cake-only path.
- [ ] Provide schedule/progress and lot/shortage views for cocina and relevant operators, with protected costs.
- [ ] Real procedure tests cover planned-date expiry, shared-stock conflicts, partial supply, staged production, output assignment, rollback, and retry recovery.

## Blocked by

- [#10](https://github.com/yersonargotev/alina/issues/10): Record production, work in progress, and actual output
- [#13](https://github.com/yersonargotev/alina/issues/13): Confirm any-product encargos with agreed prices and future demand
