# Inventory refinement record

Historical record of issue #3 before canonical specification publication on 2026-09-10. The canonical specification and current user decisions take precedence over proposal wording retained here.

## Objective and status

Implement unified inventory, recipes, and stock movements in Alina, a pastry business with coffee service, bakery, custom cakes, and a breakfast menu. The system must support all four business lines using shared ingredient and product stocks, generic production/recipe capabilities, whole-product and portion sales, non-sale stock removals, advance orders for any products, and applicable lot/expiry tracking.

**Accepted by the user:** one inventory model, separate sellable products, recipes/consumption mappings, and a common movement ledger. Inventory behavior must be independent of `ready_to_serve` / `kitchen_required`.

**Status:** parent feature issue for design refinement. The architecture is accepted; the operational choices explicitly marked below remain open. This issue is not yet a final implementation spec or a set of agent-ready tickets.

**Recommended flow:** a focused `grill-with-docs` → `to-spec` → `to-tickets`. This is a multi-session change across persisted stock, orders, administration, reporting, and migration. Resolve the operational decisions once, retain terminology in `CONTEXT.md` and significant tradeoffs in ADRs, then publish a self-contained spec and vertical implementation tickets with native blocking relationships. The existing research settles the architectural comparison; do not restart it without new evidence.

## Confirmed business context and interview decisions

Alina is a pastry business with Cafetería, Panadería, Pastelería, and Restaurante (breakfast service). These are business lines, not separate inventory systems. The user confirmed the following requirements:

- **Generic ingredients and products:** receive ingredients/insumos from suppliers and register products made or sold by Alina. Specific ingredient identities are configuration data; no product-specific domain model or hardcoded recipe is wanted.
- **Shared stock:** all business lines and their recipes use the same ingredient and product stocks.
- **Whole products and portions:** products can be sold whole or in portions. Portion yield varies; exact yields are configurable or recorded for a preparation/conversion, not fixed globally and not a prerequisite for designing the feature.
- **Non-sale exits:** ingredients, products, whole cakes, and portions may be discarded or used for own consumption. Both require stock tracking. Preserve a distinguishable reason for waste versus own consumption so reports can explain where stock went.
- **Advance orders (encargos):** any one or more products may be ordered ahead; this is not a cake-only feature. Record product details/quantities, fulfillment date, customer name and phone, and delivery address/details when delivery applies.
- **Advance payments and confirmation (Q7 accepted):** an encargo can be confirmed without an advance at the responsible person's discretion. Show paid amount and outstanding balance clearly. Any advance amount is entered for that order; there is no fixed amount or universal percentage.
- **Cancellation refunds (Q9 accepted):** on encargo cancellation, the responsible person decides how much of the advance to refund and records the reason. Preserve the original payments and any refund history; do not impose an automatic full refund or forfeiture.
- **Prepared-product disposition on cancellation (Q10 accepted):** the responsible person records which already-prepared quantities are kept for another sale, discarded as waste, or used for own consumption. Quantities can be split among those destinations. Ingredients already used remain consumed; cancellation does not return them to ingredient stock.
- **Future demand and reservations (Q11 accepted):** confirming an encargo records its requirements and shortages. The responsible person reserves existing stock when scheduling its preparation; reserved quantities are unavailable to other sales. Ingredients are consumed when the preparation is recorded, not when the encargo is confirmed or the stock is reserved.
- **Changes and partial cancellation (Q12 accepted):** allow product/option changes and cancellation of only some quantities, preserving history and recalculating the price, balance, and reservations. Apply Q9 refunds and Q10 disposition to affected quantities already prepared.
- **Payment at completed delivery (Q13 accepted):** an encargo must be fully paid when its delivery is completed. The remaining balance can be collected at pickup or home delivery; previous advances count toward that payment.
- **Operational permissions (Q14 accepted):** admin configures inventory/recipes, records receipts/adjustments, reads costs, authorizes refunds, and can perform all operations. Cocina schedules and records preparation, waste, and own consumption. Caja manages encargos, advances/payments, authorized refunds, waste, and own consumption. Mesera takes orders/encargos, checks progress, and records deliveries.
- **Immediate-sale posting (Q15 accepted):** reserve the required stock when an immediate order is confirmed; consume recipe ingredients when preparation starts. Already-prepared products are reserved at confirmation and deducted when handed over. Shared quantities cannot be promised to multiple orders.
- **Lots and expiry (Q16 accepted):** include lot and expiry tracking from this implementation for applicable ingredients and prepared products. Receipts and preparations can contain quantities with different dates; show remaining quantity by lot and upcoming-expiry alerts. This is required scope, not a deferred enhancement.
- **Expired stock (Q17 accepted):** block expired lots from reservation, preparation use, and sale/handover. Keep their physical quantities visible as expired stock until an explicit waste removal; expiry does not automatically deduct quantities.
- **Expiry-first allocation (Q18 accepted):** allocate eligible lots with the earliest recorded expiry, considering planned preparation/handover dates. Staff may select another valid lot when that is the one used. Reassign a reservation whose lot expires before use and show any resulting shortage.
- **Moving weighted-average material cost (Q19 accepted):** value each shared stock item using a quantity-weighted moving average updated by receipts. Ingredient and packaging materials form the product cost basis; earlier consumptions retain their posted valuation. Label the resulting indicator as margin over materials.
- **Agreed encargo prices (Q20 accepted):** preserve confirmed line prices through later catalog changes. New or explicitly modified quantities receive a revised quotation with history; unaffected quantities and prior payments retain their agreement.
- **Product options:** selectable options exist and must be supported generically. Actual choices, prices, quantities, and recipe effects are configuration data.
- **Explicit production (Q6 accepted):** staff records quantities produced for later sale; the system deducts recipe inputs and receives finished products. Later sale, waste, or own consumption removes finished products without consuming the ingredients again.
- **Insufficient stock (Q8 accepted):** block sale or production when recorded stock is insufficient. A responsible person may correct the inventory after physically verifying a recording error; this is an auditable correction, not permission to bypass the stock check or silently allow negative balances.

The interview should settle behavior and business rules, not enumerate ingredients, exact recipes, fixed portion counts, or deposit amounts. The earlier restaurant-only examples and custom-cake-only order model are superseded by these confirmed requirements. The existing table-order workflow is implementation evidence, not the domain definition for every encargo.

### Remaining design work

Q1–Q20 now record the confirmed business rules, including Q20 preservation of agreed encargo prices. The next work is synthesis into a coherent specification: whole-to-portion conversion, preparation/output transitions, exact quantities and valuation, permissions, payment/refund history, lot eligibility, and a safe cutover. These are implementation contracts to make reviewable, not reasons to repeat the settled interview. A complete local specification draft now includes these contracts and a proposed public-procedure/PostgreSQL validation boundary. That validation boundary awaits confirmation before publishing the canonical spec as ready-for-agent; application code and child tickets remain unchanged.

## Problem and current behavior

The existing nullable product counter works for counted items but cannot express shared ingredients, recipes, purchase-unit conversion, stock history, or historical ingredient costs. A product passing through the kitchen may still be a counted finished item; a ready-to-serve preparation may have consumed ingredients earlier.

Static source inspection at commit `a084cd714fe834fd7e2c7516892302341ac74181` found:

- Every product with non-null stock is decremented when an order is created or items are added, before preparation, delivery, and payment. The update is conditional on sufficient stock and runs inside the order transaction.
- Removing an order item restores stock only when preparation is `preparing` or `ready`; removing a `pending` item retains the earlier debit. The order line itself is deleted.
- Cancelling an order changes its status without restoring stock. Copying these paths into ingredient consumption would preserve inconsistencies and could return already-used food to available stock.
- Admin stock changes overwrite the balance without a receipt/count/adjustment history.
- Modifiers preserve names and price differences on the order line, but have no inventory effects.
- Product availability currently mixes a manual flag with automatic changes at zero stock. The new behavior must preserve manual disabling while recalculating inventory availability.
- The current payment path requires all order items to be delivered before charging the whole total; delivery does not check a paid balance. Orders store a single payment method/time rather than individual payments or refunds. Encargos require separate payment history and the Q13 handover check; reusing this sequence would block advances and reverse the accepted dependency.
- Existing paid-order reports filter by order creation time. New encargo cash reporting must use the actual payment/refund event times so an advance and later balance collection appear in their respective periods.

These are source findings, not runtime reproductions. Relevant code is linked under Evidence.

## Domain and target design

| Concept | Responsibility |
| --- | --- |
| Sellable product | Customer-facing identity, selling price, category, manual availability, and fulfillment needs; may be included in immediate sales or advance orders. |
| Stock item | One identity for anything counted: resale goods, ingredients, and prepared products. Holds a canonical unit, stock threshold, and applicable lot/expiry tracking configuration. |
| Lot | A distinguishable received or produced quantity within a stock item, with its own identity and applicable dates. Several lots can coexist; aggregate item stock is reconciled with their quantities. |
| Consumption mapping / recipe | Ingredient or prepared-component quantities required for a defined output, including selected options where applicable. The workflow distinguishes a sold product from an output stored for later use or sale; direct resale has a one-component mapping. |
| Stock movement | Durable record of a stock change: opening balance, receipt, production input/output, consumption, return, non-sale removal, or count adjustment under the selected workflow. References one stock item and a business reason. |
| Future demand | Ingredient/product requirements of a confirmed encargo before stock is allocated. Shows needs and shortages without claiming that quantities are already reserved. |
| Reservation | Existing quantity committed to an operation but not physically consumed. Q11 selects reservation when encargo preparation is scheduled. On-hand, reserved, and available quantities remain distinct. |
| Physical count | An observed quantity at a defined inventory cutoff, reconciled with the ledger through an explicit adjustment. |

Suggested persistence names are `stock_item`, `product_component`, and `stock_movement`; exact table layout is an implementation decision. Reuse the current sellable product catalog. Avoid two separately writable inventory authorities for `product.stockCount` and stock items.

General capabilities to configure rather than hardcode:

- Receive any configured ingredient in a supplier unit and convert it to the configured inventory unit.
- Use one or several ingredients/prepared components in a recipe with a configurable output quantity. Support production for later sale and preparation to fulfill an order under the selected posting policy.
- Sell a whole product or its portions while maintaining one consistent inventory origin. The implementation needs a runtime equivalence/conversion to avoid counting the same physical output as both a whole product and independent portions; no universal portion count is implied.
- Apply the configured effects of product options to the relevant price and inventory requirement.
- Remove ingredients, products, or portions for waste or own consumption, recording quantity and reason without inventing a customer sale.
- Accept an encargo containing any products with its customer, date, fulfillment details, and variable advance payment. Define its commitments and lifecycle separately from ordinary table orders.

## Proposed functional scope

The following is the implementation baseline to finalize through the decisions below; permission and workflow defaults are recommendations rather than additional user-approved policies.

### Inventory administration

- Create, edit, search, and archive stock items; configure canonical units, allowed precision, and low-stock thresholds.
- Record opening balances and purchase receipts, including entered quantity/unit, conversion to the canonical unit, cost information, timestamp, actor, and source reference.
- Show balances and stock-movement history with item, date, and movement-reason filters and useful links to the originating order or receipt.
- Enter physical counts and record the resulting difference as an adjustment with a reason. An edit must not silently overwrite history or erase movements that occurred during counting.
- Record non-sale removals of ingredients, products, and portions with quantity, actor, time, and a reason distinguishing waste from own consumption. Removing a produced item must not consume its original ingredients a second time; classifying previously consumed inputs must not create another physical debit.
- Keep archived items and historical references readable. Prevent archiving or changing units from silently invalidating active recipes.

### Lots, expiry, and traceability

- Enable lot/expiry tracking per applicable stock item, covering both ingredients and prepared products as accepted in Q16. Lot tracking requires tracked physical stock; it cannot coexist with an unlimited-stock interpretation for that item.
- Receipts and production identify their lots, source, quantities, and applicable reception/production/expiry dates. Support several dated quantities for the same article; a later receipt must not overwrite earlier lots or dates. Actual dates and shelf-life configuration are business data, not universal constants.
- Show current quantities by lot and aggregate stock, filter lots approaching their recorded expiry, and display upcoming-expiry alerts. Q17 blocks expired quantities from reservation, preparation use, and sale/handover without removing them from physical stock. An explicit waste operation records their actual removal.
- Apply Q18 expiry-first allocation among lots eligible for the planned preparation/handover date, splitting quantities across lots if needed. Permit recording another valid lot actually used while checking availability and other commitments. If a reservation becomes ineligible before use, require reassignment and show any shortage; do not silently proceed using the expired lot. Date interpretation, alert lead times, and transactional revalidation are final-spec details.
- Preserve consumed-input and produced-output lot references through production and whole-to-portion conversion. Link cancellation recovery, waste, own consumption, and count adjustments to the affected lots and original operations. Portioning must retain its source lineage; define date handling explicitly instead of silently starting a new shelf life.
- Reconcile lot quantities with item totals. Historical lot references and movements remain readable after depletion or archival; an expiry date must not silently delete a physical balance or its history.

### Accepted operational responsibilities

| Role | Accepted responsibilities (Q14) |
| --- | --- |
| Admin | Configure inventory and recipes; record receipts and stock adjustments; read costs; authorize monetary refunds; access all operations. |
| Cocina | Schedule and record preparation, waste, and own consumption. |
| Caja | Manage encargos; record advances and payments; execute authorized refunds; record waste and own consumption. |
| Mesera | Take orders and encargos; consult progress; record deliveries. |

- Map these responsibilities to explicit server-side permissions for each operation and query. Cost fields are admin-only, including recipe/report and realtime responses. Existing access to selling prices does not grant access to ingredient costs.
- Admin refund authorization and caja execution are distinguishable records tied to the encargo and authorized amount. Prevent unauthorized execution or duplicate use of an authorization, while allowing admin to perform the complete operation. Revision of the amount must not reuse approval for a different amount.
- Existing settings such as the caja order-management toggle do not confer new inventory, cost, or refund-authorization privileges. Only admin may change the new administrative configuration/permissions.

### Menu recipes and modifiers

- Configure products explicitly as untracked or tracked; a tracked product with missing/invalid components must not silently behave as unlimited stock.
- Link direct-sale products to a stock item and quantity; configure multi-component recipes with an explicit per-unit basis or yield.
- Map selected extras, removals, and substitutions to stock effects according to the agreed modifier scope. Unmapped effects need a visible configuration state.
- Validate positive base quantities, compatible units, unavailable/archived ingredients, and repeated ingredients. Aggregate shared-item demand across all lines and modifiers in the whole order.
- Preserve the quantities and recipe/modifier interpretation committed for an active order. Editing a recipe must not rewrite earlier consumption or change what a cancellation reverses.

### Production and portions

- Record generic ingredient-to-product production with configured recipes and quantities obtained, as accepted in Q6. Consume inputs and receive output atomically. Recipe-derived quantities remain theoretical ingredient usage unless deviations are recorded; do not require a distinct implementation per food type.
- Keep ingredients and any counted prepared products as separate physical quantities within the common inventory model. Producing stock and selling that stock must not both debit the same inputs.
- Support whole-product and portion sales. Recommended conversion records identify the source quantity and actual/configured portion output, preserve cost/quantity traceability, and leave only physically available units sellable; finalize the interaction in D4.
- Support waste and own consumption at the appropriate physical stage, including unsold finished products and remaining portions.

### Advance orders and payments

- An encargo contains one or more products/quantities and their selected options or agreed customizations. Any product can be included; do not restrict the flow to cakes or require a restaurant table.
- Capture customer name/phone, fulfillment date, and delivery address/details when applicable. Further mandatory fields and confirmation rules belong to D7.
- Record a variable advance payment and the remaining amount owed. Preserve payment history; define integration with existing cash handling so an advance is not counted again when the remaining balance is paid.
- Allow the responsible person to confirm an encargo without an advance, as accepted in Q7, keeping its paid amount and balance visible.
- At encargo confirmation, record product/ingredient requirements and show shortages without automatically reserving current stock. When the responsible person schedules preparation, reserve the applicable stock as accepted in Q11. A reservation reduces availability to other sales, not the physical on-hand balance; recording preparation consumes the inputs and resolves their corresponding reservation in the same operation.
- Never allocate stock already reserved to another operation or claim missing quantities are reserved. Display unmet requirements and enforce Q8 before production. The final spec must keep output produced for an encargo committed to that encargo without reserving both the used ingredients and the resulting output as if both were still needed.
- Allow product/option changes and partial-quantity cancellation, as accepted in Q12. Preserve earlier versions and posted effects; recalculate affected price, balance, requirements, and reservations without rewriting the unaffected quantities or historical production. Changes requiring additional production follow stock checks and the normal preparation workflow.
- Apply Q9 and Q10 to affected prepared quantities. Release only unused reservations for cancelled quantities; do not restore used ingredients. If a price reduction leaves payments above the revised order amount, expose the excess for explicit refund/retention resolution under Q9 while retaining the original payments.
- Require full payment when completing encargo delivery, as accepted in Q13. Allow collection of the remaining balance at pickup or home delivery; dispatching an order for delivery is not itself proof of completed handover or payment. Advances contribute to the paid amount and are not charged or counted again.
- On cancellation, let the responsible person choose the advance refund amount and require a reason, as accepted in Q9. Record the actor, amount, and time while retaining original payment and refund entries. Support no refund, a partial refund, or a full refund; reject an amount exceeding the paid amount less refunds already recorded.
- Make refund recording idempotent and protect the refundable amount against concurrent operations. Distinguish a recorded refund from any external payment execution; payment-provider integration is not implied. The refund decision does not itself return goods to inventory or recreate consumed ingredients.
- Keep encargo confirmation, preparation scheduling, production, dispatch/handover, and payment concepts distinguishable. Specify state transitions consistent with Q7 and Q11–Q13; advance collection must be possible before delivery, and completed delivery must reject an unpaid balance. Do not impose the existing table-order payment sequence on this workflow.

### Order lifecycle and availability

- Integrate inventory into order creation, added/removed items, preparation changes, delivery/reversal of delivery, cancellation, and payment according to the accepted posting policies.
- For immediate orders, reserve the required ingredients or existing prepared products on confirmation, as accepted in Q15. An additional item must obtain its own required reservation before acceptance; existing commitments cannot be allocated again.
- Starting immediate preparation consumes the reserved recipe ingredients and resolves that reservation atomically. Repeating preparation transitions, marking the item ready, delivering it, or collecting payment must not consume those ingredients again.
- A product already in prepared stock is reserved on confirmation and physically deducted at handover. Cancellation before handover releases its commitment; cancellation after preparation starts follows the recorded physical state and the Q10 disposition rules, rather than reconstructing ingredients.
- The final spec must reconcile immediate preparations and recorded production for later sale through explicit input/output provenance, including any recoverable prepared output from a cancelled immediate order. The selected recipe/product configuration must identify the physical stock used, independently of fulfillmentMode.
- Ensure payment does not consume stock again when an earlier event already posted consumption. A delivery-status correction also does not itself prove goods returned to stock.
- Release unused reservations or restore only physically recoverable goods. Prepared/consumed food must not automatically become available ingredients on cancellation.
- For cancelled encargos with already-prepared products, record the responsible person's disposition by product and quantity, as accepted in Q10: keep for another sale, waste, or own consumption. Allow mixed destinations, retain the originating encargo/production references, and account for each affected prepared quantity exactly once.
- Keeping a prepared quantity for sale preserves its physical stock or records only a justified recovery if an earlier movement removed it; releasing a commitment must not create an extra receipt. Waste and own consumption remove the corresponding prepared stock once, with their separate reasons. Use the selected posting model to avoid duplicating an earlier physical exit. No disposition reverses ingredient consumption or implies a monetary refund.
- Keep movement provenance when order lines are removed; line deletion must not cascade-delete inventory history.
- Show useful shortages to the operator and refresh affected menu availability after sales, receipts, adjustments, and corrections. Other open sessions must recover from stale availability; server-side validation is authoritative.
- Keep manual product disabling independent of inventory availability. Receiving stock must not automatically enable a product deliberately disabled by an admin.

### Costs and reporting

- Retain receipt costs and the valuation applied to consumption, with explicit currency, unit cost versus movement total, precision, and rounding rules.
- Apply Q19 moving weighted-average valuation per shared stock item, using ingredient and packaging materials as the product cost basis. A receipt updates the current quantity/value and average; outgoing movements preserve the cost applied when posted, regardless of which eligible physical lot was selected.
- Show current estimated recipe material cost separately from historical posted material cost. Label the comparison to selling price as margin over materials, not total business profit. A material-cost increase does not itself publish a new selling price.
- Preserve historical costs when purchase prices or recipes change. Unknown opening costs must remain explicitly unknown/incomplete until resolved, rather than silently becoming zero.
- Compare recipe-derived theoretical usage with observed usage between physical counts, accounting for receipts, production, returns, waste, own consumption, and other supported movements. Report waste and own consumption distinctly and avoid counting either again as unexplained variance.
- Ingredient consumption calculated from recipes remains theoretical physical usage; the ledger and counts provide the reconciliation process. A stock ledger is not a complete accounting system.
- Distinguish money collected/refunded from encargo fulfillment totals. Date new cash entries by their actual payment/refund events and associate them with the applicable cash session; an advance received on one date and a balance received later must each be counted once in the correct period. Specify how externally collected home-delivery payments are attributed without inventing an online payment integration.

### Price and cost changes over time — database contract

The user explicitly raised this after Q19. Current code preserves an order line's final `unitPrice` (including modifiers), but overwrites `product.price` and `modifier.priceDelta` without catalog price history. There are no implemented receipt-cost, inventory-valuation, recipe-version, or cost-movement tables. The following is the proposed implementation contract, not a claim that the deployed database already provides it:

| Record | Information to preserve |
| --- | --- |
| Current selling price and price-change history | Keep the active product/option price available to the catalog and record each change with previous/new amount, currency, effective/recorded time, actor, and reason. Update the active value and its history atomically. Suggested names: `product_price_change` and equivalent option-price history. |
| Agreed order-line revision | Snapshot the actual agreed final unit price, selected option amounts, currency, quantity and descriptions; retain price-source/revision references when available. The snapshot remains sufficient for custom quotes even when no catalog revision matches it. Subsequent explicit revisions preserve the previous agreement. |
| Receipt line | Record the actual purchase amount, entered quantity/unit, conversion factor, normalized unit/total material cost, receipt date/source, and lot allocation. A later purchase has its own cost record; a supplier's quoted current price is not the cost of all existing stock. |
| Stock valuation and movement | Maintain current quantity/value for weighted-average valuation transactionally, and preserve the unit/total cost applied to each posted movement with its source. Updating today's average never overwrites yesterday's consumption valuation. |
| Recipe/production revision | Preserve the recipe/options/quantities and input valuation actually applied to a preparation. Keep source/output lot lineage and the value transferred to produced goods or portions; current recipe estimates are a separate calculation. |

- **Selling prices and material costs are independent.** Admin changing a menu price affects new pricing; it does not change purchase history or inventory cost. New purchase costs update the moving average and current recipe estimates; they do not automatically publish a higher menu price. An optional supplier quote/reference price must remain distinguishable from an actual receipt cost.
- **Price history is not a replacement for transaction snapshots.** Store the amount actually agreed on each order-line revision and the cost actually applied on each movement, even when both reference historical versions. Payment/refund records preserve their own actual amounts. Reports and reprints must not join today's catalog or receipt price to recompute past monetary values.
- **Confirmed encargos (Q20 accepted):** preserve agreed line prices through later catalog changes. Price new or explicitly changed quantities through a visible revision, keeping unaffected quantities and prior payments intact. Recalculate the balance from the accepted revision and payments; a refund uses the applicable agreement and Q9 approval, not today's menu price.
- **Money and cost precision:** preserve the existing integer minor-unit contract for selling/payment amounts unless an explicit migration changes it. Use exact bounded decimal costs and quantities, decimal-string APIs, and specified conversion/rounding for fractional-unit material valuation. Higher-precision unit costs must not be rounded to a payment cent before multiplication/aggregation.
- **Corrections and dates:** preserve original receipt/movement entries and record linked corrections. A later correction must have an explicit valuation-adjustment policy rather than silently rewriting prior sales margins. This scope records price changes when applied; scheduled future prices and retroactive price-list edits are not implied. Price-history rollout starts with the known current value; do not fabricate older unsold catalog prices or missing purchase costs.
- **Existing price invariant:** `order_item.unitPrice` already includes selected modifier deltas. Preserve that meaning or migrate it explicitly; downstream totals must not add the deltas twice. Static inspection found `receipt/format-receipt.ts` currently adds them again, a presentation inconsistency to resolve when verifying the shared historical-price contract. Product descriptions currently come from live catalog data, while modifier descriptions are already copied to orders; new agreement snapshots should preserve the displayed description too.

## Decisions to settle in the focused interview

| ID | Remaining behavior decision | Confirmed basis and recommendation to evaluate |
| --- | --- | --- |
| D1 | Specify reservation-to-consumption/output transitions for the accepted posting events. | Q11 governs future encargos; Q15 reserves immediate orders on confirmation, consumes recipe inputs at preparation start, and deducts already-prepared stock at handover. Q6 governs recorded production for later sale. The remaining work is a coherent implementation of these events, including reservations and lot provenance without duplicate effects. |
| D2 | How are accepted partial cancellation and disposition represented under the selected posting model? | Q12 settled product/option changes and partial-quantity cancellation with history and recalculated price, balance, and reservations. Q10 applies disposition by affected prepared quantity to resale, waste, or own consumption; inputs stay consumed. Q9 applies explicit discretionary refunds with a reason and preserved history. Remaining work is a coherent revision/posting workflow and permissions. |
| D3 | Specify receipt cost normalization, exact valuation/rounding, and traceable corrections. | Q19 selects moving weighted-average valuation per item and ingredient/packaging material costs, with historical posted values preserved and margin-over-materials labeling. Current recipe estimates and historical costs remain distinct. Complete the price/cost persistence contract below; do not re-evaluate the selected costing method. |
| D4 | What is the whole-to-portion interaction and quantity contract? | Q6 settled explicit production: record quantities obtained, deduct recipe inputs, and receive products once. Whole/portion sales, variable yield, and non-sale exits are confirmed. The quantity proposal below and exact conversion interaction remain to be incorporated into the final spec; individual counts are configuration data. |
| D5 | Specify the operation/query permission matrix and refund authorization workflow. | Q14 accepted the role table above; Q8 prohibits stock-check bypass. Preserve admin-only configuration, adjustments, cost access, and refund approval; cocina/caja/mesera have their accepted operational responsibilities. Remaining work is explicit enforcement and reviewable UI behavior. |
| D6 | How will existing balances and already-debited active orders be migrated safely? | Inspect persisted state and propose a controlled cutoff or an explicit legacy-order handling strategy. Preserve tracked/untracked behavior and never consume active-order stock twice. |
| D7 | What concrete states and recording steps implement the accepted encargo lifecycle? | Q7 allows confirmation without an advance. Q9–Q10 govern refunds and prepared-product disposition. Q11 defines reservation timing; Q12 allows changes/partial cancellation; Q13 requires full payment at completed delivery and permits balance collection at pickup or home delivery. Q14 assigns operational roles. Specify the transitions and interfaces consistently with these decisions. |
| D8 | Specify date interpretation, alerts, allocation, and reservation revalidation. | Q16 requires tracking/alerts; Q17 blocks expired lots while preserving physical stock until explicit removal; Q18 selects earliest-expiry eligible lots for planned use/handover, permits another valid lot actually used, and requires reassignment/shortage reporting if reserved stock becomes ineligible. |
| D9 | Specify agreed-price snapshots and explicit quote revisions. | Q20 confirms preservation of agreed encargo line prices through catalog changes. New or explicitly modified quantities receive a revised quote with history; unaffected quantities, payments, and posted stock costs remain intact. |

Only decisions explicitly marked as accepted or settled in this table are confirmed; the remaining recommendations are proposals. Record the selected rules in the final spec and avoid conflicting defaults across tickets. Prototype only if a behavioral question cannot be settled in conversation.

Q17–Q19 adopt expiry blocking, expiry-first eligible-lot allocation, and moving weighted-average material costs. Supporting primary sources describe patterns rather than Alina's business authority: [Odoo expiry tracking](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/product_management/product_tracking/expiration_dates.html), [Odoo FEFO](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/shipping_receiving/removal_strategies/fefo.html), [Odoo valuation](https://github.com/odoo/documentation/blob/19.0/content/applications/inventory_and_mrp/inventory/inventory_valuation/cheat_sheet.rst), and [ERPNext production/repacking](https://docs.frappe.io/erpnext/stock-entry). Alina uses recorded expiry for selection; it does not adopt Odoo's additional removal-date configuration. Research is retained in `docs/research/inventory-lots-expiry-costing.md`.

## Quantity representation proposal (researched, not yet a final spec decision)

The current code represents product stock and low-stock thresholds as integers, validates integer inputs, and uses `parseInt`/unit-step form inputs. It also overwrites balances through the admin stock update. The proposed model changes both representation and stock-change provenance:

- **Canonical units:** use one base unit per stock item: grams for mass, millilitres for volume, and units for count. Accept configured purchase/display units such as kg or litres and convert to the base unit. Supplier pack sizes are item-specific data; preserve the entered quantity, unit, and conversion factor on the receipt. Mass-to-volume or count-to-weight conversions require an explicit item-specific relationship, not a universal factor.
- **Exact decimals:** use bounded PostgreSQL `NUMERIC` for inventory balances, recipe and movement quantities, and thresholds; `NUMERIC(20,6)` is a proposed starting precision, not a requirement that staff enter six decimal places. Validate allowed measurement increments separately from storage scale.
- **End-to-end precision:** retain Drizzle's default numeric string mapping, canonical decimal strings over API boundaries, and decimal.js arithmetic constructed from strings. Declare decimal.js as a direct application dependency if adopted. Remove integer parsing and implicit float arithmetic from authoritative inventory quantity paths. Audit numeric arrays and JSON snapshots/aggregations too: the installed driver can convert those numeric values into floating-point numbers even when scalar numerics are strings.
- **Counted sales:** keep integer order-line quantities for products sold by unit or portion. Fractional recipe inputs do not imply fractional counted sales. Add measured retail sales only if required separately.
- **Posting and rounding:** validate finite values, range, permitted increments, and entered precision before storage; do not rely on implicit database rounding. Aggregate recipe demand per stock item before explicit rounding and use exactly that posted quantity for both stock sufficiency and movement updates. Cost precision and rounding are separate from quantity precision, with residual allocation where division is inexact.
- **Movements and production:** receipts add stock; accepted production consumes inputs and receives products; sale/waste/own consumption removes the appropriate physical stock once. Whole-to-portion conversion records its variable output while conserving the source quantity/cost. Current balances remain transactionally maintained from auditable movements; stock correction is an adjustment based on a count.
- **Alternative considered:** scaled integers (for example milligrams or millionths of a unit) are also exact on a fixed grid. They require scale/range discipline, explicit serialization for large integers, and rounding for divisions/costs. Bounded decimals are the recommendation for Alina's variable units and recipes; no workload benchmark justifies claiming one storage type universally faster or better.

Primary support: [PostgreSQL exact numeric types](https://www.postgresql.org/docs/current/datatype-numeric.html), [Drizzle numeric mapping](https://orm.drizzle.team/docs/column-types#numeric), [node-postgres type handling](https://node-postgres.com/features/types), [decimal.js](https://mikemcl.github.io/decimal.js/), and [ERPNext purchase-unit conversion](https://docs.frappe.io/erpnext/purchasing-in-different-unit). The research note is `docs/research/inventory-quantity-model.md`; this issue includes the essential recommendation and does not require that local note to be published before implementation planning.

## Integrity requirements

- Use exact quantity/cost arithmetic with a documented decimal precision and conversion policy; avoid binary floating-point accumulation for authoritative balances and costs. Whole-unit goods should enforce their quantity rules.
- Movements carry stock-item identity, signed quantity or an equally unambiguous direction convention, unit, valuation where known, effective/recorded times, actor/reason, and source operation/line identity. Corrections reference the original operation.
- Movement history explains the current balance from an explicit opening entry. A stored current balance is maintained in the same database transaction as its movements, not edited through a second path.
- Use append-only business corrections/reversals. Preserve original quantities, conversion factors, and cost provenance; do not recompute a historical reversal using today's recipe or price.
- Commit applicable order-state changes, reservations, movements, and balances atomically. Failures leave no partial order or stock mutation.
- Protect reservation availability, encargo revisions, and completed-delivery payment checks against concurrent changes. Preparation consumes its own allocated inputs without subtracting the same reservation twice; other operations cannot spend them. A partial cancellation must preserve the unaffected quantity and its commitments. Ledger and payment history remain authoritative after retries or revisions.
- Protect concurrent sales and sale-versus-cancellation races with transactional state validation and row updates/locks. Aggregate demand and acquire shared stock rows in a consistent order.
- Make business operations idempotent, including order creation and added items. Retrying a timed-out operation must not create another order or another consumption. Define conflict behavior when a key is reused with a different payload.
- Counts need a defined cutoff or a reviewed recount procedure so a sale during counting is not erased by a stale absolute balance.
- Enforce permissions and stock policy on the server. Inventory and costing data exposed through queries or realtime channels must obey the same permissions as mutations.
- Centralize these rules in one cohesive inventory module behind a small interface used by existing order/admin procedures. Prefer the current database and transaction model; an event bus or separate inventory service is not justified by this scope.

## Migration and rollout

1. Inspect actual persisted product stock, units, availability flags, active orders, and relevant historical data. Do not infer kitchen counters represent raw ingredients. For newly lot-tracked opening stock, obtain the actual lot quantity/date breakdown during cutover; mark missing facts explicitly rather than inventing old lot identities, production dates, or expiry dates.
2. Define the conversion/mapping for every non-null legacy counter, including zero and kitchen-required products. Preserve explicitly untracked behavior for null counters unless reconfigured deliberately.
3. Seed auditable opening balances at a documented cutoff; do not fabricate prior purchases, recipe consumption, or missing costs. Identify legacy orders already debited and apply D6 consistently.
4. Migrate callers and user-facing availability to the unified inventory authority. If rollout requires temporary schema coexistence, document ownership so each operation has exactly one authoritative writer and one stock effect.
5. Reconcile migrated quantities, opening entries, tracked products, active orders, and historical order totals. Provide a repeatable local verification and a reviewed production cutover procedure.
6. Remove obsolete stock writes, helpers, UI assumptions, and legacy columns once migration and consumers permit. Define rollback limits: after new inventory writes, reverting must preserve those movements rather than restore an older database state blindly.

## Acceptance scenarios for the final spec

Each checkbox becomes a behavior test where appropriate. Scenarios depending on D1–D9 must adopt the explicit selected policy.

- [ ] Receiving any configured ingredient in its purchase unit converts to the correct canonical quantity with a traceable receipt and the agreed valuation.
- [ ] The same ingredient used by multiple business lines has one stock identity and one reconciled balance.
- [ ] A product's fulfillment mode can differ from its inventory policy without changing the stock identity or introducing a duplicate counter.
- [ ] Ordering multiple units of any configured recipe product applies its recipe/options at the chosen event, scaled by the actual ordered quantity.
- [ ] Products from different business lines sharing an ingredient or prepared component draw from the same stock pool; availability is not independently allocated to each product.
- [ ] A tracked product with an incomplete recipe is visibly invalid; an intentionally untracked product remains sellable according to its manual availability.
- [ ] Concurrent attempts to use the last available quantity are guarded atomically; insufficient stock blocks the sale or production rather than allowing a negative balance.
- [ ] Repeating order creation, item addition, consumption, cancellation, receipt, or adjustment with the same operation key applies its effect once; a conflicting payload is rejected explicitly.
- [ ] A failure after some ingredients have been processed rolls back the entire inventory/order operation.
- [ ] Removing or cancelling an unused pending item releases/restores exactly its commitment under the selected policy.
- [ ] Cancelling prepared food never creates usable raw ingredients; classifying already-consumed ingredients as waste does not debit physical stock twice.
- [ ] Cancelling an encargo with prepared products lets the responsible person split affected quantities among another sale, waste, and own consumption. Allocations reconcile to the affected prepared quantity; unprepared quantities do not generate finished stock.
- [ ] Retaining prepared goods for another sale leaves only the physical quantity available, without an extra receipt. Waste and own consumption account for their respective prepared quantities once with distinct reasons and links to the original encargo/production. Retries, concurrent cancellation, or disposition correction cannot duplicate stock effects; corrections preserve history.
- [ ] Removing/cancelling one complete line affects only that line and retains its original movement context. Partial-quantity cancellation is supported: only the selected quantity is cancelled, with the remainder and its commitments preserved.
- [ ] Payment and delivery-status corrections do not duplicate physical consumption or imply an unrecorded return.
- [ ] A recipe or purchase-price edit leaves earlier consumption quantities and costs unchanged; an active order follows the documented recipe-snapshot policy.
- [ ] A new receipt at a different unit cost preserves the earlier receipt cost, updates the current weighted average, and leaves already-posted consumption values unchanged. A changed supplier quote alone does not revalue physical stock.
- [ ] A product or modifier price update records its history and affects newly priced lines; previously agreed line prices, collected payments, and historical sale amounts remain unchanged under D9. Catalog update and price-history creation cannot diverge under failures or concurrent writes.
- [ ] Current estimated material margins use current recipe/cost data; historical margins use the agreed sale amount and original posted costs. Modifiers are included exactly once in totals and receipts. Unknown historic values are explicitly unknown rather than reconstructed from today's prices.
- [ ] Recording a physical count writes the correct adjustment and handles intervening sales according to the count-cutoff policy.
- [ ] A receipt refreshes affected ingredient/product availability while a manually disabled product stays disabled.
- [ ] Ledger totals reconcile with balances; historical movements remain readable after related products, modifiers, or order lines are archived/removed.
- [ ] Stock-changing and cost-reading operations enforce Q14 on the server and through realtime exposure. Cocina can record production/non-sale exits but cannot read costs; caja can manage encargos/payments but cannot authorize its own refunds; mesera can take orders/encargos and record delivery without gaining inventory-adjustment or payment privileges. Admin can perform all accepted operations.
- [ ] A caja refund requires a matching admin authorization; retries, concurrent execution, or a changed amount cannot reuse it to issue another or larger refund. Changes to ordinary caja settings do not grant new administrative permissions.
- [ ] Reports distinguish theoretical usage, observed usage, waste, own consumption, unexplained variance, and incomplete cost data.
- [ ] Migration preserves tracked zero/nonzero stock, untracked products, historical sales totals, and the correct remaining effect of active legacy orders.
- [ ] A generic production record follows the selected D4 workflow and preserves the relationship between inputs and output without duplicate consumption on later sale.
- [ ] The agreed whole-to-portion conversion supports variable configured/recorded yields, preserves stock and costs, and prevents the same physical goods remaining sellable both whole and as portions.
- [ ] Discarding ingredients, whole products, or portions reduces the correct current stock once with a waste reason; own consumption does the same with its distinguishable reason and no customer sale.
- [ ] An encargo can contain multiple different products, customer name/phone, fulfillment date, and delivery details when applicable, without requiring a table or a cake-specific product type.
- [ ] A responsible person can confirm an encargo without an advance. Paid amount and outstanding balance remain visible; recording a variable advance and later settling the remainder does not count the advance twice.
- [ ] Cancelling an encargo lets the responsible person record no refund, a partial refund, or a full refund of the advance, with a reason and a preserved payment/refund history. Refund totals cannot exceed the paid amount; retries or concurrent requests cannot duplicate a refund or exceed the remaining refundable amount.
- [ ] Encargo confirmation records requirements and shortages without automatically reducing current available stock. Scheduling preparation reserves quantities atomically; another sale cannot use those reservations, and no reservation creates or consumes physical stock.
- [ ] Recording encargo preparation consumes its reserved ingredients once, resolves the input reservations, and keeps the resulting output assigned to the encargo. Cancelling unprepared quantities releases only their unused commitments; prepared quantities follow Q10.
- [ ] Editing encargo products/options or partially cancelling quantities preserves history, recalculates affected price/balance/requirements/reservations, and leaves unaffected quantities intact. Existing payments and production are not overwritten; prepared quantities affected by the change follow Q9 and Q10.
- [ ] A revised price below payments already recorded exposes the excess for an explicit Q9 resolution. Retrying or concurrently applying a revision cannot duplicate refunds, reservations, or stock effects.
- [ ] Encargo delivery completion rejects an unpaid balance. Recording the remainder at pickup or home delivery permits completion when the full amount is paid, counting advances once. Dispatch and completed handover remain distinguishable.
- [ ] Concurrent payment/refund, revision, and delivery-completion requests cannot bypass the full-payment requirement or apply stock/payment effects twice; table-order payment behavior is preserved outside the explicitly changed inventory rules.
- [ ] An advance and a later balance payment appear in their actual cash-event periods exactly once; a refund has its own event and does not overwrite the original receipt. Encargo creation date does not move later collections into an earlier cash report.
- [ ] Fractional ingredient receipts, recipe quantities, and movements round-trip without truncation or floating-point drift, while count-only sales continue enforcing whole units.
- [ ] A blocked operation leaves no partial stock/order/production effect; a responsible person can record a verified count adjustment and retry the operation, with both correction and subsequent effects traceable.
- [ ] Quantity parsing rejects non-finite values and unsupported precision/increments. Purchase-unit conversion preserves the original entered amount and conversion factor after later configuration changes.
- [ ] Confirming an immediate order reserves its full shared demand; concurrent orders cannot allocate the same last available quantity. Starting preparation consumes the reserved recipe inputs once; subsequent ready/delivery/payment events do not repeat consumption.
- [ ] Confirming an order for already-prepared goods reserves them without changing physical on-hand stock. Handover removes the goods once; cancellation before handover releases their reservation.
- [ ] Two receipts or preparations of the same stock item with different expiry dates retain separate lot quantities and dates, with an aggregate balance that reconciles to the lots.
- [ ] Lot-tracked ingredient consumption and prepared output preserve their source/output lot links. Portion conversion, cancellation recovery, waste, own consumption, and adjustments retain the affected lot references without creating duplicate quantities.
- [ ] Staff can view remaining quantities by lot and upcoming-expiry alerts. Date edits are traceable and do not silently change historical movement context. Q17 blocks expired stock from new reservations, preparation, and handover; Q18 reassignment retains valid commitments and reports missing quantities.
- [ ] Expiry-first allocation uses the earliest eligible lots for the planned use/handover date and can split demand across lots. Selecting another valid lot records that selection without consuming stock reserved to another operation.
- [ ] Reaching an expiry date never silently deletes the recorded physical quantity. An explicit removal accounts for the affected lot quantity once, and depleted/archived lot history remains readable.
- [ ] Cancellation recovery or portion conversion cannot make an expired physical quantity eligible by silently clearing or resetting its source expiry. Any documented date correction follows administrative authorization and traceable history.

## Validation strategy

- Test observable inventory behavior through the inventory module and existing order/admin procedure interfaces. Prefer transaction-backed Postgres integration tests for atomicity, concurrency, idempotency, migration, and reconciliation; mocks alone cannot demonstrate these properties.
- Use focused unit tests for demand aggregation, unit conversion, modifier effects, and valuation where they cover meaningful independent behavior.
- Add browser coverage for an admin receipt/recipe setup and an order → preparation/delivery → cancellation/count workflow selected by the final policy. Include error recovery and availability refresh in a second session where relevant.
- Preserve existing order, delivery, payment, report, and receipt behavior outside the explicitly changed inventory rules. Follow repository typing, linting, and formatting requirements.
- Run database/E2E validation only against a disposable local database. The existing user seed and Playwright global setup delete transactional order data; consult the project's local development instructions before using them.

## Candidate delivery slices

This is a planning outline, not a published or approved ticket breakdown. Finalize granularity and dependencies after the interview/spec. Each slice should deliver a verifiable behavior across persistence, procedures, UI, and tests rather than separate schema/API/UI tickets.

| Slice | End-to-end result | Initial dependency |
| --- | --- | --- |
| 1 | Admin can create a stock item, receive quantities/costs and applicable lots/expiry dates, and inspect balances, lot quantities, alerts, and movement history. | Operational decisions and spec complete. |
| 2 | Sell a direct-stock product with the chosen commitment/consumption, shortage, return, and cancellation behavior. Include the legacy-order migration strategy before enabling it. | 1. |
| 3 | Sell generic recipe products with shared ingredients and selected options through their agreed preparation workflow. | 2. |
| 4 | Reconcile a physical count and record waste or own consumption of ingredients/products/portions without double counting. | 2. |
| 5 | Inspect recipe costs, historical ingredient margins, and usage/variance reports with the agreed permissions. | 3 and 4. |
| 6 | Complete cutover reconciliation, active-order checks, cross-session regression coverage, and removal of obsolete stock paths. | 3, 4, and 5. |

Revisit this outline after the confirmed interview answers. Add vertical work for generic production/whole-to-portion conversion from D4 and advance orders for any products with variable advances from D7, with their actual dependencies. These capabilities are not covered by merely implementing the existing table-order path. Required lot tracking must be integrated into receipts, reservations, consumption, production, conversion, removals, and migration; it is not an add-on after aggregate-only stock has shipped. Exact product recipes, portion counts, and advance amounts are configuration data.

## Proposed scope exclusions

Confirm these during refinement: supplier purchasing workflows beyond receipts, accounts payable, general-ledger/fiscal integration, multiple warehouses/branches and transfers, automated procurement, hardware integrations, and arbitrary recursive production planning. Production and whole/portion workflows are addressed by D4. Generic advance orders and variable advance payments are required; their concrete lifecycle is addressed by D7. Q16 explicitly includes lot/expiry tracking and upcoming-expiry alerts; only its remaining operating rules belong to D8.

## Evidence and references

Code links are pinned investigation evidence, not required implementation locations; re-check maintained source before coding:

- [Product stock and fulfillment schema](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/db/src/schema/pos.ts#L27).
- [Conditional stock deduction](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/helpers.ts#L191).
- [Order creation stock effect](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/mutations.ts#L157), [item removal](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/mutations.ts#L374), and [order cancellation](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/mutations.ts#L823).
- [Admin stock overwrite](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/products.ts#L164) and [order/modifier persistence](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/db/src/schema/orders.ts).
- [Current delivery mutation](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/mutations.ts#L569), [full-order payment](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/mutations.ts#L744), and [report date filtering](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/report-queries.ts#L111) show the existing table-order assumptions that must not define encargo payment history.
- [Persisted order price](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/db/src/schema/orders.ts#L58), [server price including modifiers](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/packages/api/src/routers/orders/helpers.ts#L138), and [receipt line calculation](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/apps/web/src/components/receipt/format-receipt.ts#L41) establish the existing final-unit-price invariant and the receipt inconsistency found during price-history review.
- [Local database/E2E operating instructions](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/docs/local-dev.md) and [repository test safety rules](https://github.com/yersonargotev/alina/blob/a084cd714fe834fd7e2c7516892302341ac74181/AGENTS.md).
- [ERPNext item model](https://docs.frappe.io/erpnext/item) demonstrates a common identity for raw materials and finished goods.
- [Restaurant365 recipes](https://docs.restaurant365.com/docs/recipe-items-page) covers recipe ingredients, yield, subrecipes, and inventory preparations.
- [Restaurant365 actual versus theoretical analysis](https://docs.restaurant365.com/docs/actual-vs-theoretical-analysis) distinguishes recipe-based usage from counted usage and waste.
- [Odoo units of measure](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/inventory/product_management/configure/uom.html) documents purchase/inventory unit conversion.
- [ERPNext immutable ledger](https://docs.frappe.io/erpnext/immutable-ledger-in-erpnext) illustrates traceable reversals while retaining original history.
- [PostgreSQL numeric types](https://www.postgresql.org/docs/current/datatype-numeric.html) and [locking](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-DEADLOCKS) support the exact-arithmetic and concurrency requirements.

These external systems establish useful patterns, not a requirement to adopt a vendor or reproduce an ERP schema. This issue contains the relevant evaluation context and does not depend on unpublished local research files.
