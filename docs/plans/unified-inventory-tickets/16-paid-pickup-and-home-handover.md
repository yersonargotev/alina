## Parent

[Unified inventory, production, and advance orders — specification #3](https://github.com/yersonargotev/alina/issues/3)

## What to build

An encargo can complete pickup or home handover after its final agreement is fully paid, with the correct physical output removed once and cash-on-delivery recorded by the authorized role.

## Acceptance criteria

- [ ] Distinguish dispatch from completed customer handover. Dispatch is not proof of receipt or payment.
- [ ] At completed handover, validate the latest accepted quantities/agreement, applicable net payment allocation, valid assigned stock, and current cancellation/refund state.
- [ ] Reject completion with an unpaid balance. Caja/admin can record the remainder at pickup or for a home-delivery collection; mesera completes handover after the payment is recorded.
- [ ] Preserve payment-role boundaries, collector/reference information, cash event/session attribution, and the once-only contribution of advances.
- [ ] Remove only the actual eligible assigned output once; handover, retries, payment, and status corrections must not repeat ingredient or product consumption.
- [ ] Support unchanged and revised/partially-cancelled encargos without handing over cancelled quantities or spending retained settlement money twice.
- [ ] Transaction tests race handover against payment/refund, quote revision, cancellation, and expiry; no stale check may bypass the paid-balance or eligibility requirements.
- [ ] Demonstrate pickup and home-delivery journeys across authorized roles and a second session, with recoverable errors and preserved final history.

## Blocked by

- [#18](https://github.com/yersonargotev/alina/issues/18): Resolve prepared encargo changes with mixed disposition and settlement
