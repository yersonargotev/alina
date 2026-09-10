# Unified inventory, production, and advance orders

Canonical specification for [issue #3](https://github.com/yersonargotev/alina/issues/3). Business rules Q1–Q20 and the procedure/PostgreSQL/browser validation boundary are confirmed. This document describes intended functionality; publication does not mean it has been implemented.

## Problem Statement

Alina operates coffee service, bakery, custom cakes, and breakfast service using shared ingredients and products. A single counter on each sellable product cannot describe supplier receipts, shared recipes, production for later sale, whole-to-portion conversion, waste, own consumption, or quantities with different expiry dates. Its current stock changes also lack a movement history that explains the balance.

Alina also accepts advance orders for any products, with customer details, a fulfillment date, optional delivery, and variable advance payments. The existing table-order sequence and single full-order payment do not support this lifecycle. Prices and purchase costs change over time, so current catalog values cannot explain an earlier agreement, purchase, consumption, or material margin.

## Solution

Provide one inventory model for ingredients, packaging materials, resale goods, and prepared products, with explicit recipes, reservations, production, lot tracking where applicable, and an auditable movement history. Keep sellable products distinct from physical stock items. All business lines draw from the same stock; kitchen routing does not determine inventory behavior.

Support everyday service and production for later sale, record the actual output and its origin, and remove the appropriate physical quantity once when it is sold, discarded, or used internally. Block insufficient or expired stock, show shortages and upcoming expiry, and allocate eligible lots by earliest expiry.

Manage any-product encargos with customer and delivery details, agreed price revisions, preparation scheduling, partial changes/cancellation, advance payments, authorized refunds, and payment completed by handover. Preserve historical prices and costs while showing current quantity-weighted material costs and margin over materials.

## User Stories

1. As an admin, I want to register generic stock items, so that Alina can manage its actual ingredients and products without food-specific software changes.
2. As an operator, I want all business lines to use shared quantities, so that separate menus cannot promise the same physical stock twice.
3. As an admin, I want to receive supplier goods in their purchase units, so that the system can convert them to consistent inventory units.
4. As an admin, I want each receipt to retain its entered quantity, unit, conversion factor, and purchase cost, so that later configuration changes do not rewrite the receipt.
5. As an admin, I want to configure item-specific pack sizes, so that a package has the correct meaning for that article.
6. As an admin, I want to identify receipt lots and applicable dates, so that quantities received at different times remain distinguishable.
7. As an operator, I want physical, reserved, available, and expired quantities to be distinguishable, so that I know what can actually fulfill an operation.
8. As an operator, I want upcoming-expiry alerts and lot quantities, so that I can identify stock requiring attention.
9. As an operator, I want expired stock blocked from reservation, preparation, and handover, so that an operation cannot use ineligible recorded quantities.
10. As an operator, I want eligible stock allocated by earliest expiry, so that the system gives me a useful default lot selection.
11. As an operator, I want to record another eligible lot actually used, so that the recorded origin matches the operation.
12. As an admin, I want to configure recipes and product options, so that quantities and substitutions reflect the actual offering.
13. As an admin, I want recipe revisions preserved, so that later recipe edits cannot change earlier consumption.
14. As a mesera, I want an immediate order to reserve its shared requirements, so that another order cannot take quantities already committed to it.
15. As a cocina user, I want beginning preparation to consume its reserved ingredients once, so that later status changes do not repeat that consumption.
16. As a cocina user, I want to record quantities actually obtained, so that ingredients used do not automatically imply finished products exist.
17. As a cocina user, I want to record production for later sale, so that finished stock is available without consuming its ingredients again when sold.
18. As an operator, I want already-prepared products reserved on order confirmation and deducted at handover, so that commitments and physical exits remain distinct.
19. As an operator, I want to convert whole products into a recorded number of portions, so that variable yields are supported without creating duplicate stock.
20. As an operator, I want a portion's source and applicable dates retained, so that cutting a product does not erase its origin or reset expiry.
21. As a cocina or caja user, I want to record waste by item, lot, quantity, and reason, so that discarded goods explain a stock exit without a customer sale.
22. As a cocina or caja user, I want to record own consumption separately from waste, so that reports distinguish these uses of stock.
23. As an admin, I want to reconcile a physical count with an audited adjustment, so that a recording error can be corrected without silently overwriting history.
24. As an operator, I want shortages to block the affected sale or production with a clear explanation, so that I can correct or supply the missing quantity.
25. As a mesera, I want to take an encargo for any products, so that the workflow is not restricted to cakes or restaurant tables.
26. As an operator, I want customer name, phone, fulfillment date, and applicable delivery details recorded, so that the encargo can be prepared and handed over as agreed.
27. As a caja user, I want to manage encargos confirmed without an advance when the responsible person allows it, so that an arbitrary deposit rule does not prevent taking an order.
28. As a caja user, I want to record variable advance payments, so that the paid amount and remaining balance are always visible.
29. As a cocina user, I want confirmation to show future requirements and shortages without immediately reserving stock, so that future demand is visible before preparation is scheduled.
30. As a cocina user, I want scheduling preparation to reserve its requirements, so that allocated quantities are protected from other operations.
31. As an operator, I want reservations revalidated against planned use or handover dates, so that stock expiring before fulfillment is reassigned or reported as missing.
32. As a caja user, I want to change products/options or cancel selected quantities with a visible revision, so that unaffected quantities and prior history remain intact.
33. As an operator, I want confirmed encargo prices retained through catalog changes, so that the customer's agreement is preserved.
34. As a caja user, I want new or modified quantities quoted separately, so that changes are reviewable without repricing unaffected quantities.
35. As an admin, I want to decide the advance amount refunded on cancellation and record the reason, so that refund or retention is explicit.
36. As a caja user, I want to execute an authorized refund once, so that payment history and refund limits remain accurate.
37. As an operator, I want affected prepared quantities allocated among another sale, waste, and own consumption, so that cancellation records their actual destination.
38. As a caja user, I want to collect the balance at pickup or home delivery, so that advances are counted once and the encargo is fully paid at completed handover.
39. As a mesera, I want delivery completion blocked while a balance remains unpaid, so that the recorded handover satisfies the agreed payment rule.
40. As a caja user, I want collections and refunds attributed to their actual event dates and cash sessions, so that advances and later balances reconcile across days.
41. As an admin, I want product and option price changes recorded with date and actor, so that the catalog's history can be explained.
42. As an admin, I want each receipt's purchase cost preserved, so that a later supplier price does not replace the cost of an earlier purchase.
43. As an admin, I want moving weighted-average stock costs, so that current material valuation accounts for both quantities and costs received.
44. As an admin, I want historical movement valuations and agreed sale amounts retained, so that later prices do not rewrite earlier material margins.
45. As an admin, I want unknown costs visibly incomplete, so that missing information is not presented as free stock or a reliable margin.
46. As an admin, I want current recipe estimates distinguished from historical material margins and total business profit, so that each indicator has a clear meaning.
47. As an operator, I want a retried or interrupted operation to apply once, so that uncertain network responses do not duplicate orders, stock changes, or payments.
48. As an admin, I want permissions enforced on commands, queries, and live updates, so that operational access does not expose costs or grant refund approval.
49. As an admin, I want archived items and historical operations to remain readable, so that cleanup does not destroy the audit trail.
50. As an admin, I want a controlled migration with reconciled opening stock and preserved order totals, so that moving to the new inventory does not lose data or consume legacy orders twice.

## Implementation Decisions

### One inventory authority and its records

Use one cohesive inventory capability, integrated with existing order, catalog, kitchen, cashier, and administrative procedures. The application database and transactions remain the coordination mechanism. No separate inventory service or event bus is required.

The persistence model must provide these responsibilities; exact table names can follow repository conventions:

| Record | Required responsibility |
| --- | --- |
| Sellable product and option | Offering, selling price, manual availability, and kitchen/fulfillment needs. Inventory policy is explicit and independent of fulfillment mode. |
| Stock item | Physical identity, canonical unit, allowed increment, low-stock threshold, and applicable lot/expiry configuration. |
| Lot and stock balance | Origin, applicable dates, current physical quantity, and reconciliation to the article's total quantity. Monetary valuation remains per stock item. |
| Inventory operation and movement | Stable operation identity, source/line, signed quantity, valuation status and amounts, lot, actor/reason, and recorded/effective times. |
| Reservation | Quantity committed to a specific operation and eligible source, with planned use/handover context and release/consumption history. |
| Recipe revision | Yield basis, ingredients/components, selected-option effects, and immutable interpretation applied to an operation. |
| Preparation/production and output | Input consumption, work in progress, actual quantities obtained, output identity/configuration, source/output lineage, and assigned material value. |
| Price history and agreement revision | Current catalog change history and independent snapshots of the actual agreed line quantity, final price, options, and descriptions. |
| Encargo and customer snapshot | Agreed products, contact and delivery information, fulfillment schedule, revision history, and operational state. |
| Payment, refund decision/authorization, and refund | Immutable monetary events, authorization and source references, cash-session attribution, and idempotency. |

Archive referenced entities instead of deleting their history. Existing order-line deletion must not cascade-delete new inventory, agreement, payment, or authorization records.

### Quantities, units, and money

- Use grams, millilitres, or units as each article's canonical unit. Accept configured purchase/display units and retain the entered amount, unit, and conversion factor. Packs are item-specific; mass-to-volume or count-to-weight conversions require an explicit item relationship.
- Use bounded exact decimal quantities, with PostgreSQL `NUMERIC(20,6)` as the quantity contract. API quantity values are canonical decimal strings. Keep Drizzle's string mapping and use a directly declared decimal-arithmetic dependency initialized from strings. Audit arrays, JSON snapshots, and aggregates as well as scalar values.
- Validate finite values, range, entered precision, and allowed increments before storage. Count-only products and order-line quantities remain whole units. Fractional recipes do not make every sale fractional.
- Use exact decimal valuation amounts and unit costs with a documented higher-precision scale; use `NUMERIC(28,10)` in the currency's minor-unit basis, with decimal arithmetic precision sufficient for intermediate multiplication and division. Reject overflow explicitly. Aggregate shared demand before rounding and check exactly the quantity that will be posted.
- Preserve the existing integer minor-unit contract for selling prices and payment amounts. Round material-cost totals only at the documented display or settlement boundary; retain enough internal precision for small ingredient quantities. Allocate division residuals deterministically so output values reconcile to input value.

### Inventory policy, recipes, and options

Each offering explicitly uses untracked inventory, existing physical stock, or preparation from a recipe. An incomplete tracked recipe is a configuration error, not unlimited stock. Existing intentionally untracked products retain that behavior until deliberately configured.

Resolve options and substitutions against a specific recipe revision. Aggregate the entire operation's shared requirements before allocation. Preserve its quantities, unit conversions, option interpretation, and recipe revision; later configuration edits do not change posted consumption.

Prepared stock must be compatible with the product and options being fulfilled. Do not allocate a custom preparation to an incompatible default offering. A retained prepared item is subsequently sold from that recorded physical output and configuration, not by rerunning its original ingredient recipe.

### Reservation and physical posting events

| Workflow event | Required effect |
| --- | --- |
| Confirm immediate order or add quantities | Reserve the required existing products or recipe inputs. Fail atomically if eligible shared stock cannot cover the new commitment. |
| Begin immediate preparation | Consume the input reservation once and record the applied material value against the preparation. No finished output is inferred yet. |
| Record actual prepared output | Receive only the actual quantities obtained, with applicable lot/date/configuration and assigned material value. Allocate order-specific output to its order. |
| Hand over already-prepared goods | Remove the reserved finished quantity once. Do not consume its original ingredients again. |
| Confirm future encargo | Record requirements and shortages without automatically reserving current stock. Preserve the agreed prices. |
| Schedule encargo preparation | Reserve eligible requirements for the planned use or handover. Uncovered demand remains visibly unsatisfied; missing quantities cannot be represented as reserved. |
| Record production for stock or an encargo | Consume inputs and receive actual output. A single recording action can post both atomically when no earlier preparation-start event exists; previously posted inputs are never posted again. |
| Record payment or correct a status | Apply the monetary/state change only. It does not itself prove a physical stock exit or return. |

Preparation state distinguishes planned, in progress, and completed/cancelled work. Consumption at preparation start records work in progress; it does not manufacture finished quantities by assumption. Record partial output when only some products are obtained. Cancellation classifies already-consumed material value and any actual output, without a second raw-stock debit. If no output is obtained, retain the consumed-value history as production loss instead of dividing by a zero yield.

A simple operator action may compose preparation/output/handover where appropriate, while preserving those distinct effects in one transaction. Do not force extra screens merely to expose implementation stages.

### Whole products, portions, and production value

Record a conversion from the source quantity to the actual number of portions. The yield can come from configuration and be confirmed or changed for that conversion. No global portion count is required.

The converted source is no longer available as an intact whole. Only the actual remaining portions are available; portions and their source cannot be independently sold twice. The interface can combine conversion and a first portion sale when both effects are atomic.

Preserve source/output lineage and applicable dates. A simple cut does not restart expiry. The value removed from source stock transfers to the actual output, with explicit reconciliation of any recorded material loss and rounding. Finished-product sale, waste, and own consumption remove finished value; they do not consume ingredients again.

### Lots, dates, and availability

Enable lot/expiry tracking for applicable ingredients and prepared products. Different receipts or preparations may have different dates and remaining quantities. Lot tracking requires tracked physical stock.

Use the business timezone for date-only expiry. The date convention treats the recorded expiry date as the last eligible local calendar day; the lot becomes expired at the start of the following day. Keep that interpretation explicit in the UI and use the same rule for reservation, preparation, handover, and alerts. Alert lead time is configurable; no universal shelf life is inferred from a product category.

Allocate eligible lots by earliest expiry, considering planned ingredient-use or product-handover dates. Split demand across lots if needed and use deterministic tie-breaking. Staff can substitute another eligible available lot actually used, with an audited allocation change.

Revalidate at consumption and handover, not only when reserving. A lot expiring before use requires reassignment and a visible shortage if replacement cannot be obtained. Expired quantities remain physically recorded and separately visible until an explicit waste removal. Retaining a cancelled product or portioning it cannot clear expiry eligibility.

Manual product disabling remains independent of stock availability. Receiving stock does not enable an intentionally disabled offering. Live availability is advisory to the UI; the server checks authoritative quantities and eligibility at the operation boundary.

### Waste, own consumption, counts, and cancellations

Waste and own consumption are separate non-sale reasons for ingredients, whole products, or portions. Record quantity, source lot/output, actor, time, and reason. Reclassifying already-consumed inputs as production loss must not post another physical exit.

Cancellation releases only unused commitments. The responsible operator allocates actual affected prepared quantities among another sale, waste, and own consumption, including mixed destinations. The allocations reconcile to the quantity actually prepared. A retained output preserves physical stock or records a justified recovery of a prior exit; it is never an extra receipt of an already-present quantity.

Physical counts use a defined cutoff/version and detect intervening operations. Admin records the difference as a movement with a reason. A stale count cannot overwrite later sales. If a count or date correction invalidates existing commitments, preserve their history and reallocate or mark shortages atomically; do not continue promising quantities that no longer exist.

### Encargos, revisions, and agreed prices

An encargo can contain any products and multiple lines, with selected options or agreed customizations. Capture customer name and phone, fulfillment date, and delivery address/details when applicable. A table is not required. A responsible person may confirm without an advance; show total, paid amount, refunds, and balance.

Q20 fixes confirmed line prices independently of subsequent catalog changes. New or explicitly modified quantities get a reviewable revised quotation; unaffected quantities retain their previous agreement. Persist each accepted revision and do not silently overwrite prior prices, quantities, or payments. Cancellation of part of a line preserves the remainder and applies stock/refund effects only to the affected quantity.

Changes may alter price, future requirements, reservations, and outstanding balance, but cannot erase posted preparation. Additional production follows normal allocation and stock checks. If a reduction leaves money above the revised agreement, expose the amount for the explicit refund/retention decision.

### Payments, refunds, and handover

Record actual payments and refunds separately from order totals and delivery state. An advance contributes to the amount paid; collecting the balance does not count the advance again.

Admin chooses and authorizes the cancellation refund amount, including none, partial, or full, with a reason. Caja executes authorized refunds. Preserve the original payments, decisions, authorizations, and refunds. Authorization is tied to the encargo and amount; changed amounts require a matching authorization. Total refunds cannot exceed payments less prior refunds, including under concurrent requests.

Distinguish money retained for a cancelled quantity from payment credit applied to the remaining active agreement. A revised settlement records any retention allocation explicitly; the same money cannot both settle a cancellation retention and pay another remaining quantity. Reports keep this settlement context without inventing an additional customer sale.

An encargo must be fully paid when handover is completed. Collection at pickup or home delivery is supported. Dispatch is a separate event and does not prove either payment or completed delivery. Caja/admin records the actual collection, collector/reference where applicable, and cash-session attribution; then mesera or another authorized operator may complete handover. Mesera does not gain payment-recording privileges through the delivery flow.

Collections/refunds belong to their actual event dates and explicit cash sessions. Distinguish collection time from recording time where needed and preserve actor/source information. An advance and later balance received in different periods each appear once in the correct period. Cash reports must not date all collections using encargo creation time. Existing table-order payment behavior is retained outside the explicitly changed inventory rules.

This feature records operational payments/refunds. It does not imply automatic bank/card execution or a payment-provider integration.

### Price history and material valuation

Keep the current catalog price and append its change history with old/new amount, currency, effective/recorded time, actor, and reason in the same transaction. Apply equivalent history to option price changes. The initial history entry records the known current value at rollout; do not fabricate earlier catalog prices.

Each agreement revision copies the final unit price, options, currency, quantity, and relevant descriptions. It may also reference the catalog revision, but references do not replace the actual agreed-price snapshot, especially for custom quotations. Existing final unit prices already include modifier deltas; totals and receipts must not add those deltas twice. Resolve the known receipt-line inconsistency as part of validating this contract.

Each purchase receipt retains its actual quantity, original unit/factor, and unit/total material cost. A later receipt does not overwrite it. A supplier reference quote is distinct from actual receipt cost and does not revalue existing stock by itself.

For stock with known value, a receipt combines existing quantity/value with incoming quantity/value to obtain the new weighted-average rate. Outgoing movements snapshot the applied unit and total cost. Physical FEFO selection remains independent of this monetary method. Preserve consumed value through preparation and allocate it to actual output; historical costs do not change when a later receipt or recipe edit changes the current estimate.

Unknown costs remain explicit. If a current pool contains quantities whose value is unknown, do not divide only the known receipt value by total quantity or label the result a complete average. Mark its valuation and affected consumption/output/margins incomplete, retain known receipt facts, and propagate incompleteness. A fully depleted pool has zero value; later known receipts can begin a known pool. An audited admin valuation baseline may establish the value of current stock from supported information, affecting future valuation without pretending prior unknown movements had known costs.

Cost corrections preserve the original entry and add a linked correction or current valuation baseline. They do not silently rewrite previously posted consumption or sales margins. Current recipe estimates use current recipe/material-cost data; historical material margins use the agreed sale amount and original posted valuation. Ingredients and packaging form the cost basis. Labor, rent, and general operating expenses are not included in this indicator. Material-cost changes do not automatically publish a new selling price.

### Permissions

| Role | Responsibilities |
| --- | --- |
| Admin | All operations; inventory/recipe/price configuration; receipts; counts/adjustments; cost access; refund decisions and authorization. |
| Cocina | Schedule and record preparation/production; record waste and own consumption; operational quantities, lot dates, and relevant order progress. |
| Caja | Manage encargos; record advances/payments; execute authorized refunds; record waste and own consumption; operational quantities and progress needed for these tasks. |
| Mesera | Take orders and encargos; consult availability/progress; record deliveries. No new payment, refund-approval, cost-reading, or inventory-adjustment privilege. |

Enforce these responsibilities on the server and in query/realtime projections, including nested recipe and report cost fields. Existing selling-price access or cashier settings do not grant new cost or refund-approval authority. Preserve existing ordinary-order permissions outside these feature changes.

### Atomicity, concurrency, and corrections

Every business operation has a stable idempotency identity and payload fingerprint. An identical retry returns the original result; reusing the identity with different data is rejected. Include order creation, added quantities, revisions, allocation, preparation, receipts, conversions, removals, payments, refund execution, and counts.

Commit applicable order/production state, reservations, movements, valuation, and balances atomically. Acquire shared item/lot state in a consistent order and validate current state transactionally. A failure leaves no partial operation. Concurrent attempts at the last quantity cannot both succeed. A payment/refund or quote revision racing with handover cannot bypass the paid-balance requirement.

History is append-only at the business level. Corrections reference what they correct and retain the original quantities, prices, dates, costs, and source. Public operation results must support reliable recovery after a timed-out response.

### Migration and rollout

1. Inspect the actual legacy balances, availability, products, and active orders before cutover. A kitchen counter must not be assumed to represent raw ingredients. Map each tracked item, including zero, and preserve intentionally untracked null behavior unless deliberately configured otherwise.
2. Prepare recipes, units, applicable lot settings, and reviewed mappings. Capture real opening quantities and available cost/date evidence; missing costs/dates are explicit incomplete data, not invented history. Stock lacking required eligibility data cannot be presented as a valid dated reservation until resolved.
3. Use a controlled write cutoff. Finish or explicitly resolve active legacy orders through the authorized workflow before enabling migrated order stock effects; activation refuses an unresolved already-debited legacy order. Do not automatically cancel orders to satisfy this precondition.
4. Reconcile a physical opening count with the mapped stock, create auditable opening entries and applicable lot quantities, and preserve historical order monetary snapshots. Existing cancellation asymmetries must not be translated into fabricated ingredient movements.
5. Enable one authoritative writer for each migrated physical item. Temporary schema coexistence is allowed only with documented ownership; never dual-write independently to legacy product counters and unified balances for the same stock.
6. Verify opening reconciliation, tracked/untracked behavior, totals, roles, and representative workflows before normal writes resume. Remove obsolete stock writes/columns and invalid fixtures once all consumers use the new authority.
7. Rehearse rollback boundaries. Before new operational writes, activation can be reversed through the reviewed cutover procedure. After new movements exist, a rollback must preserve them; restoring an older database snapshot is not an acceptable application rollback.

## Testing Decisions

### Confirmed primary validation boundary

Test observable behavior through real application procedures using tRPC callers, role-specific sessions, and a disposable PostgreSQL database. This is the highest practical boundary that exercises input validation, permissions, transactions, persisted results, and domain behavior together. Avoid adding separate test-only domain interfaces when the public procedures provide that access.

The existing API caller tests and role fixtures provide prior art, but their database/transaction mocks cannot prove rollback, locking, isolation, or concurrent allocation. Build an isolated integration process with its database destination established before imports, deterministic schema/fixtures, and independent connections for races. Local Supabase already provides a development Postgres stack; an automatically isolated integration harness does not yet exist and is part of this work.

Good tests assert operation outcomes, returned errors, persisted/reconciled history, and permitted visibility. They do not merely mirror helper calls or implementation internals.

### Required behavior coverage

- Purchase-unit conversion, decimal round trips, precision/increment rejection, and shared recipe/option demand.
- Lot and aggregate reconciliation; future-date eligibility; earliest-expiry allocation across lots; actual-lot substitution and expired reservation reassignment.
- Immediate reservation → preparation input consumption → actual output → handover, including cancellation while in progress, partial output, and zero output.
- Batch production and whole-to-portion conversion, with no duplicate source availability, quantity consumption, value, or expiry reset.
- Waste, own consumption, and counts at the correct physical stage, including intervening sales and affected reservations.
- Two independent attempts at the last available quantity; order-versus-cancellation and count-versus-sale races; consistent state after rollback.
- Identical retry and conflicting-key behavior for all stock and monetary operations.
- Any-product encargo confirmation with and without an advance, scheduling, product/option revisions, partial cancellation, and unaffected-quantity preservation.
- Admin refund decisions, caja authorization enforcement, over-refund rejection, concurrent/repeated execution, and financial history independent of product disposition.
- Unpaid handover rejection, collection at pickup/home delivery, and cash event attribution across different dates/sessions.
- Catalog/option price changes, frozen agreements, revised quotes, old receipt costs, new weighted averages, preserved historical valuation, and modifier totals included once.
- Incomplete opening-cost pools combined with known receipts, propagation to output/margins, depletion, and an explicit current valuation baseline.
- Negative permission cases for each role, including nested cost data, realtime projections, and ordinary settings that cannot elevate authority.
- Migration fixtures covering zero/nonzero/untracked counters, active legacy order refusal, opening lots, incomplete facts, historical totals, and post-cutover reconciliation.

Use focused pure tests for unit conversion, demand aggregation, rounding/value allocation, and date boundaries where they express meaningful independent behavior. Keep existing order-state and cashier calculations covered.

Use Playwright for a small set of critical role journeys: receipt/recipe setup; immediate service across mesera/cocina/caja; production and portions with a non-sale removal; an encargo with advance, revision, refund, and completed handover; and two sessions observing availability/expiry changes. Existing login, catalog, kitchen, order, and cash-session flows provide prior art. New fixtures must create coherent inventory through public operations instead of inserting orders that bypass commitments.

All database and browser verification runs against an explicitly disposable local target. Existing seeds and browser setup truncate transactional data, including cash sessions. The new harness must verify its destination before cleanup and must never infer a safe destination from a generic application environment file. No tests or destructive setup were run while preparing this specification.

## Out of Scope

- Supplier purchasing workflows beyond recorded receipts, accounts payable, and automated procurement.
- General-ledger, fiscal invoicing, or total-business-profit accounting; this feature reports material cost and material margin.
- Multiple warehouses/branches, stock transfers, and a separate inventory microservice.
- Automatic bank/card refunds, payment-provider integration, delivery-provider integration, or hardware automation.
- Scheduled future catalog price publication and retroactive price-list editing; current changes and historical agreements are covered.
- Arbitrary recursive production planning, unrestricted co-product accounting, and labor/overhead allocation. Recipes may consume explicitly stocked prepared components; cycles are invalid.
- Fabricating historical purchases, prices, lots, dates, or costs that the existing system never recorded.

Lots/expiry, generic production, variable portions, any-product encargos, advances, partial changes, refunds, and historical prices/costs are explicitly in scope.

## Further Notes

All Q1–Q20 business decisions are incorporated. Exact ingredients, recipes, portion counts, pack sizes, deposit amounts, expiry dates, and alert lead times are configuration or operation data; none requires a fixed universal answer before implementation.

The user confirmed the validation boundary on 2026-09-10. This specification is ready for implementation planning; vertical tickets must preserve its contracts, cover narrow complete behaviors, and declare genuine blocking dependencies. Application implementation and production operations have not begun.
