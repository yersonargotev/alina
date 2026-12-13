import { describe, expect, it } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { ProductCard } from "./product-card";

const noop = () => {
  // noop
};

describe("ProductCard", () => {
  it("renders ready_to_serve badge", () => {
    const html = renderToStaticMarkup(
      <ProductCard
        categoryName="Bebidas"
        onEdit={noop}
        onModifiers={noop}
        onToggleAvailability={noop}
        product={{
          fulfillmentMode: "ready_to_serve",
          isAvailable: true,
          lowStockThreshold: null,
          modifierGroups: [],
          name: "Jugo",
          price: 850,
          stockCount: null,
        }}
        togglePending={false}
      />
    );

    expect(html).toContain("Listo para entregar");
  });

  it("renders kitchen_required badge", () => {
    const html = renderToStaticMarkup(
      <ProductCard
        categoryName="Cocina"
        onEdit={noop}
        onModifiers={noop}
        onToggleAvailability={noop}
        product={{
          fulfillmentMode: "kitchen_required",
          isAvailable: true,
          lowStockThreshold: null,
          modifierGroups: [],
          name: "Empanada",
          price: 1200,
          stockCount: null,
        }}
        togglePending={false}
      />
    );

    expect(html).toContain("Requiere cocina");
  });

  it("renders an invalid recipe badge", () => {
    const html = renderToStaticMarkup(
      <ProductCard
        categoryName="Pastelería"
        onEdit={noop}
        onModifiers={noop}
        onToggleAvailability={noop}
        product={{
          fulfillmentMode: "kitchen_required",
          inventoryPolicy: "recipe",
          recipeStatus: "missing",
          isAvailable: true,
          lowStockThreshold: null,
          modifierGroups: [],
          name: "Torta",
          price: 2500,
          stockCount: null,
        }}
        togglePending={false}
      />
    );

    expect(html).toContain("Receta inválida");
  });
});
