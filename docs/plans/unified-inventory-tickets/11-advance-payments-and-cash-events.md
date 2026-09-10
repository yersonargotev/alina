## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

Caja can record actual advance or balance payments against an encargo and reconcile them in the correct cash session and date, with original payment history and remaining balance visible.

## Acceptance criteria

- [ ] Record variable actual payment amounts, method, event/recording times, actor/source, and explicit cash-session association. Preserve each payment independently from the encargo total.
- [ ] Count prior advances once when calculating the remaining amount due; repeated recording cannot collect or count them again.
- [ ] Support collection at pickup or by an identified collector for home delivery, with caja/admin recording authority and reference information where applicable.
- [ ] Collections on different dates appear once in their actual periods; encargo creation date does not move later collections into an earlier cash report.
- [ ] Cash-session totals integrate new encargo events without double-counting existing table-order payments or altering their established sequence.
- [ ] Expose payment history and paid/due amounts in encargo and caja views. Mesera cannot record payments by changing delivery or ordinary settings.
- [ ] Maintain a coherent monetary-event contract for [#16](https://github.com/yersonargotev/alina/issues/16) refunds and settlement allocation; no bank/card execution or external provider integration is implied.
- [ ] Real transaction tests cover multiple advances, final collection, duplicate/conflicting operation keys, invalid amounts, cashier/session restrictions, and period reconciliation.

## Blocked by

- [#13](https://github.com/yersonargotev/alina/issues/13): Confirm any-product encargos with agreed prices and future demand
