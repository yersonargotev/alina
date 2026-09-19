import { describe, expect, it } from "bun:test";

import {
  buildProductMutationPayload,
  EMPTY_PRODUCT_FORM,
  toProductFormData,
} from "./productos.helpers";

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
});
