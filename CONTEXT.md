# Alina

Alina is a pastry business with four business lines: coffee service, bakery, custom cakes, and breakfast service. All four share ingredient and product stocks; products from any line can be ordered in advance.

## Language

**Business line**: A part of Alina's offering with its own products and preparation or ordering workflow. The four lines are Cafetería, Panadería, Pastelería, and Restaurante; the term does not imply a separate company or inventory.

**Coffee service (Cafetería)**: On-site preparation of coffee drinks such as cappuccino, americano, and latte.

**Bakery (Panadería)**: Preparation of baked goods including pan de yuca, almojabanas, and cakes such as orange, Basque cheesecake, lemon, and carrot cake.

**Custom cakes (Pastelería)**: Cakes made to order with customer-specific customizations.

**Breakfast service (Restaurante)**: Preparation and sale of the breakfast menu. This is one business line within Alina.

**Product**: A menu or made-to-order offering sold to a customer, with its own selling price and fulfillment needs. _Avoid_: Stock item when referring to a customer-facing offering.

**Ingredient (Insumo)**: A material received from a supplier and used to prepare products. Ingredient names and recipe quantities are configurable business data. _Avoid_: Product-specific material types in the general domain model.

**Portion**: A saleable part of a whole product. The number of portions varies with the product or preparation rather than having a single fixed value for Alina.

**Product option**: A selectable characteristic or customization of a product. Its configuration determines the relevant price or recipe effect.

**Advance order (Encargo)**: An order for one or more products to be fulfilled on an agreed date, with customer contact information and delivery information when applicable. It can include any product and is not restricted to cakes. _Avoid_: Custom cake order or table order as a synonym for all encargos; pedido, which can also mean a table order.

**Advance payment (Adelanto)**: A payment made toward an encargo before its remaining balance is settled. Its amount is entered for the order rather than fixed to a universal amount or percentage.

**Refund (Devolución de dinero)**: Money returned against a recorded payment. Refunding a payment is distinct from returning physical goods to stock.

**Selling price**: The amount charged to a customer for a product or option. It is separate from the cost of the materials used to provide it.

**Agreed unit price**: The final price agreed for one unit on an order line, including its selected price-affecting options. It identifies the agreement for that line rather than the current catalog price.

**Purchase cost**: The actual cost recorded for a received quantity of an ingredient, packaging material, or other stock item. Different receipts of the same item can have different purchase costs.

**Moving weighted-average cost**: The valuation rate for a stock item based on its quantity and recorded stock value, updated as quantities and value are received. It is distinct from the purchase cost of any single physical lot.

**Margin over materials**: The difference between the selling amount and the applicable ingredient and packaging material cost. It does not represent total business profit.

**Stock item**: A physical article whose quantity is counted, such as coffee beans, milk, flour, or a finished baked good. The same stock item can supply several products. _Avoid_: Product when referring to an inventory quantity; supply as an umbrella term that excludes resale goods.

**Recipe**: The quantities of ingredients or prepared components required for a defined output. A direct resale product has a single-component consumption mapping.

**Lot (Lote)**: A distinguishable received or produced quantity of a stock item, with its own origin and applicable dates. Several lots of the same item can coexist with different remaining quantities and expiry dates.

**Expiry date (Fecha de vencimiento)**: The expiry date recorded for a particular lot. Different receipts or preparations of the same item can have different dates.

**First-expiring, first-out (FEFO)**: Allocation of eligible stock from the lots with the earliest recorded expiry, considering the planned use or handover date. Physical lot selection is distinct from monetary valuation.

**Future demand**: The product and ingredient requirements of confirmed encargos that must be covered for their agreed fulfillment. A requirement does not itself mean that physical stock has been reserved.

**Stock reservation**: An existing quantity set aside for an operation and unavailable to other operations. It remains physically on hand until consumed or handed over.

**Available stock**: Physical stock eligible for the relevant use or handover date that is not committed by an active reservation and can be allocated to another operation. Expired stock remains physically present but is not available.

**Production**: A recorded transformation of ingredients or prepared components into a quantity of products obtained. Those products are available for later sale or non-sale removal.

**Prepared-product disposition**: The destination of a prepared product quantity after its encargo is cancelled: kept for another sale, discarded as waste, or used for own consumption. Different quantities can have different destinations.

**Partial cancellation**: Cancellation of some ordered quantities while the remaining quantities continue to be part of the encargo.

**Completed delivery**: The completed handover of the encargo to the customer, at pickup or at the delivery destination. Dispatching it toward that destination is an earlier event.

**Stock movement**: A recorded change in the quantity of a stock item, with its business reason and origin. _Avoid_: Sale as an umbrella term for all inventory changes.

**Non-sale stock removal**: An inventory exit without a customer sale, including discarded goods and own consumption. It can apply to ingredients, whole products, or portions.

**Waste (Desperdicio)**: Ingredients, products, or portions discarded rather than sold or used in further production.

**Own consumption (Consumo propio)**: Ingredients, products, or portions used by the business or its people without a customer sale. It is a distinguishable reason for a non-sale stock removal.

**Fulfillment mode**: Whether a product requires kitchen preparation or can proceed directly to delivery. It is independent of the articles and quantities needed to fulfill the product.

**Theoretical consumption**: The quantity expected to be used according to the applicable recipe and product quantity. It does not establish the quantity physically used. _Avoid_: Actual consumption for a recipe-derived estimate.
