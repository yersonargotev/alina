## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

A direct-stock offering can be ordered, reserved from eligible shared lots, handed over, or cancelled with the correct physical effect. Activated articles immediately stop using the legacy stock writers.

## Acceptance criteria

- [ ] Admin can map an offering to existing physical stock and inspect activation preconditions. Preserve explicit untracked behavior, tracked zero quantities, and manual product disabling.
- [ ] Confirmation and added quantities reserve the full new shared demand atomically. Select earliest-expiry eligible lots for the applicable date and split across lots when needed.
- [ ] Reservations reduce available quantities without reducing physical on-hand stock. Handover consumes the assigned stock once; payment or delivery-status correction does not repeat it.
- [ ] Before handover, cancellation or line removal releases only unused commitments and retains history. Do not physically delete references needed by the ledger.
- [ ] Revalidate eligibility at handover; allow a recorded substitution with another valid available lot, and reassign expired reservations or report the shortage.
- [ ] Integrate existing waste, own-consumption, and linked correction flows with reservations. Reject discretionary consumption of another operation's reserved stock; recording a physical loss must atomically reassign affected commitments or mark shortages rather than leave nonexistent stock promised.
- [ ] At article activation, disable every legacy debit, reintegration, absolute stock update, and availability auto-enable path for that physical article. The old counter cannot remain a second authority.
- [ ] Refuse activation with unresolved already-debited legacy orders under the reviewed cutoff policy; do not auto-cancel them. Keep unrelated unmigrated articles working under documented ownership.
- [ ] Kitchen routing does not override direct-stock semantics. Receiving stock refreshes inventory availability without enabling a manually disabled product.
- [ ] Procedure tests use independent database connections for last-quantity races, retries, cancellation/handover conflicts, expiry boundaries, and removal/correction versus reservation/handover; verify no negative balance, unsupported commitment, partial write, or duplicate allocation.
- [ ] Demonstrate order entry and handover plus a second session observing refreshed availability, with all accepted role and cost-visibility restrictions.

## Blocked by

- [#6](https://github.com/yersonargotev/alina/issues/6): Record waste and own consumption against physical stock
