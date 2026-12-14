# Inventory cutover acceptance

Scope: [issue #21](https://github.com/yersonargotev/alina/issues/21), governed by the [unified inventory specification](../specs/unified-inventory.md). Operator procedure: [corte de inventario](../cutover/inventario-corte.md).

| Acceptance | Implementation and observable proof |
| --- | --- |
| Review every legacy tracked product, including zero; preserve untracked nulls; never infer that a kitchen counter is ingredients | `inventory.cutoverReview` classifies `legacy_tracked` vs `untracked`; notes warn that kitchen counters are not ingredients. Mapping activation never copies `stockCount`. |
| Explicit resolution of already-debited active orders; no auto-cancel or second consumption | Activation and finalize refuse those orders with a Spanish blocker. The rehearsal cancels a leftover kitchen order through `orders.cancel`, then activates; unified stock is not consumed for the legacy debit. Ready leftover orders are resolved by delivery and payment, not auto-cancel. |
| Rehearse openings, lots/dates, incomplete costs, price-history openings, without fabricating history | Openings use `inventory.receive` with known lots/relative dates or explicit null cost. Historical order totals stay on recorded price history after later catalog edits. |
| Migrated items already exclude legacy writers; remove leftover paths only after every consumer uses the unified authority | `#7` mapping disables `products.updateStock` and order counter writes per article. Finalize classifies remaining null counters as untracked and refuses leftover counter writes. Admin stock fields hide unless the product is still legacy. |
| One writer per physical item; no surviving double balance | Temporary coexistence: unmapped tracked products keep the counter; mapped/recipe/untracked products do not. Finalize leaves no independent leftover writer. |
| Operator-reviewable cutoff with refusal and recovery | Inventory **Corte de inventario** panel plus `docs/cutover/inventario-corte.md`. Tests cover refusal of preconditions and recovery after explicit order resolution. |
| Rollback before new writes; snapshot restore is not application rollback after movements | `rollbackCutover` succeeds only without reservations or operational movements **after the close**. `rollbackDirectStock` still refuses if that article already has operational writes. After post-close movements they refuse and cite snapshot restoration. |
| Real-procedure suite and critical journeys | `cutover.integration.ts` plus the existing integration suite. Browser: inventory cutover panel on the disposable e2e target. |
| End-to-end quantity/value/lot/history invariants | Integration rehearsal: receipt → production/portions → immediate sale and encargo → revision/payment/handover → reports and cash events. |

## Repeatable validation

`bun -F @alina/api test:integration` creates a temporary libSQL `file:` database, applies the generated migrations (the cutover schema is part of the baseline), runs the cutover suites, then removes the database.

`bun packages/api/integration/run.ts --e2e` runs the browser suite against its own disposable database. Apply production cutover only under separate operational authorization.
