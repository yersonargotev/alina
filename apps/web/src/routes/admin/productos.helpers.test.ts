import { describe, expect, it } from "bun:test";

import {
  buildProductMutationPayload,
  EMPTY_PRODUCT_FORM,
  filterProducts,
  getInventorySummary,
  toProductFormData,
} from "./productos.helpers";
import type { ProductListRow } from "./productos.helpers";

const row = (overrides: Partial<ProductListRow> = {}): ProductListRow => ({
  categoryId: "cat-1",
  fulfillmentMode: "kitchen_required",
  id: "prod-1",
  isAvailable: true,
  lowStockThreshold: null,
  name: "Empanada",
  price: 1200,
  stockCount: null,
  ...overrides,
});

describe("productos.helpers", () => {
  it("defaults new products to kitchen_required", () => {
    expect(EMPTY_PRODUCT_FORM.fulfillmentMode).toBe("kitchen_required");
  });

  it("hydrates edit form with persisted ready_to_serve mode", () => {
    const form = toProductFormData({
      categoryId: "cat-1",
      description: "Botella fría",
      fulfillmentMode: "ready_to_serve",
      image: "https://example.com/jugo.png",
      lowStockThreshold: 2,
      name: "Jugo embotellado",
      price: 850,
      stockCount: 5,
    });

    expect(form.fulfillmentMode).toBe("ready_to_serve");
    expect(form.inventoryPolicy).toBe("legacy");
    expect(form.price).toBe("8.50");
    expect(form.stockCount).toBe("5");
    expect(form.lowStockThreshold).toBe("2");
  });

  it("builds mutation payloads with fulfillmentMode", () => {
    const payload = buildProductMutationPayload({
      ...EMPTY_PRODUCT_FORM,
      categoryId: "cat-1",
      description: "Lista para entregar",
      fulfillmentMode: "ready_to_serve",
      image: "https://example.com/alfajor.png",
      name: "Alfajor",
      price: "3.50",
    });

    expect(payload).toEqual({
      categoryId: "cat-1",
      description: "Lista para entregar",
      fulfillmentMode: "ready_to_serve",
      image: "https://example.com/alfajor.png",
      name: "Alfajor",
      price: 350,
    });
  });

  it("summarizes each inventory policy for the list", () => {
    expect(
      getInventorySummary(
        row({ availableUnits: "3", inventoryPolicy: "direct_stock" })
      )
    ).toEqual({ label: "Disponibles: 3", tone: "info" });
    expect(
      getInventorySummary(
        row({ inventoryPolicy: "recipe", recipeStatus: "missing" })
      )
    ).toEqual({ label: "Receta inválida", tone: "destructive" });
    expect(
      getInventorySummary(
        row({ inventoryPolicy: "recipe", recipeStatus: "valid" })
      ).label
    ).toBe("Receta");
    expect(
      getInventorySummary(row({ inventoryPolicy: "untracked" })).label
    ).toBe("Sin inventario");
    expect(getInventorySummary(row()).label).toBe("Sin configurar");
    expect(
      getInventorySummary(row({ lowStockThreshold: 2, stockCount: 1 }))
    ).toEqual({ label: "Stock: 1", tone: "warning" });
  });

  it("filters products by category and accent-insensitive name", () => {
    const products = [
      row({ id: "a", name: "Café americano" }),
      row({ categoryId: "cat-2", id: "b", name: "Torta de café" }),
      row({ id: "c", name: "Jugo" }),
    ];

    expect(
      filterProducts(products, { categoryId: "all", query: "cafe" }).map(
        (product) => product.id
      )
    ).toEqual(["a", "b"]);
    expect(
      filterProducts(products, { categoryId: "cat-1", query: " CAFÉ " }).map(
        (product) => product.id
      )
    ).toEqual(["a"]);
  });
});
