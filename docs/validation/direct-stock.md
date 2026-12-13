# Direct-stock order lifecycle

Issue #7 connects sellable products to existing physical stock. An admin selects an existing stock item and the exact canonical quantity needed per sold unit. Several offerings can share the same item. Kitchen routing still controls the preparation screen; it does not change reservation or handover posting rules.

## Activation and writer ownership

Inspect `inventory.activationPreview` before `inventory.activateDirectStock`. The preview exposes the legacy counter, current manual availability and blocking conditions. Resolve open legacy orders explicitly and record/reconcile physical stock through inventory receipts before activation; activation never copies a product counter into a physical balance and never cancels an order.

A product's active mapping is immutable. Its quantities then belong exclusively to the shared inventory balance, with a per-sale-unit conversion snapshot. The legacy counter remains historical data and `products.updateStock` refuses writes for that product. Order confirmation, removal and stock refresh must not write that counter or auto-enable the product. Unmapped offerings retain their legacy behavior, including null untracked counters and tracked zero quantities. Map every offering backed by the same physical stock when preparing its cutoff; an unrelated, unmapped counter must not represent that stock concurrently.

This delivery implements per-product activation and refusal. Full operating cutover, opening-count reconciliation and retirement of leftover legacy writers are issue #21: [inventory cutover](../cutover/inventario-corte.md) and [cutover validation](inventory-cutover.md). Applying migrations or activating real stock requires separate operational authorization. The delivery only rehearses disposable data.

## Commitments and physical effects

Confirmation and added lines reserve their entire new shared demand in the order transaction. Activated-stock creation, additions and handover require a stable operation identity; identical retries return the recorded result and conflicting payloads are rejected. The UI retains identities until a response is acknowledged, including when the server commits but the response is lost. Allocation selects eligible lots by expiry, then lot ID, and splits demand when necessary. The expiry date remains the last eligible calendar day in `America/Bogota`. Physical quantities stay unchanged until handover. A recorded lot substitution must survive handover while still eligible.

Handover consumes the assigned stock and its current item valuation once. Correcting a delivery status or collecting payment does not prove another exit. Removing a line keeps its references for history while excluding it from active order totals, receipts and sales reports. Cancellation releases unused stock.

Own consumption cannot spend stock reserved by another operation. A recorded physical loss reassigns affected commitments or marks their uncovered quantities as shortages atomically. A shortage is not a reservation of nonexistent stock. Linked corrections preserve the original removal and restore the corresponding physical quantity and value.

## User interface and validation boundary

Admin product cards expose activation and available sale units. Activated products cannot edit their old stock counter. The mesera order page exposes reservations, lot substitution with a reason, and cancellation. Product selectors and inventory views refresh every five seconds through role-filtered queries, including in a second session. This polling path does not require publishing cost tables to Supabase realtime. Operational projections omit material costs.

The existing disposable PostgreSQL runner exercises real tRPC procedures, isolated from mocked unit tests and the operator's environment. The direct-stock suites cover the new lifecycle; the removed-line report suite checks that retained audit rows never become reported sales. `direct-stock.e2e.ts` covers activation, order entry, handover and a second operational session observing physical, reserved and available quantities through the visible UI.

The pre-commit hook runs each unit-test file in its own Bun process, matching CI. This prevents unrelated module mocks from replacing one another while retaining the full unit suite and formatting checks.
