import { formatPrice } from "@alina/ui/lib/utils";

export type FulfillmentMode = "kitchen_required" | "ready_to_serve";

export interface ProductFormData {
  categoryId: string;
  description: string;
  fulfillmentMode: FulfillmentMode;
  image: string;
  lowStockThreshold: string;
  name: string;
  price: string;
  stockCount: string;
}

export interface ProductFormProduct {
  categoryId: string;
  description: string | null;
  fulfillmentMode: FulfillmentMode;
  image: string | null;
  lowStockThreshold: number | null;
  name: string;
  price: number;
  stockCount: number | null;
}

export const EMPTY_PRODUCT_FORM: ProductFormData = {
  name: "",
  price: "",
  categoryId: "",
  description: "",
  fulfillmentMode: "kitchen_required",
  image: "",
  stockCount: "",
  lowStockThreshold: "",
};

export const FULFILLMENT_MODE_LABELS: Record<FulfillmentMode, string> = {
  kitchen_required: "Requiere cocina",
  ready_to_serve: "Listo para entregar",
};

export const toProductFormData = (
  product: ProductFormProduct
): ProductFormData => ({
  name: product.name,
  price: formatPrice(product.price),
  categoryId: product.categoryId,
  description: product.description ?? "",
  fulfillmentMode: product.fulfillmentMode,
  image: product.image ?? "",
  stockCount: product.stockCount === null ? "" : String(product.stockCount),
  lowStockThreshold:
    product.lowStockThreshold === null ? "" : String(product.lowStockThreshold),
});

export const buildProductMutationPayload = (form: ProductFormData) => ({
  name: form.name,
  price: Math.round(Number.parseFloat(form.price) * 100),
  categoryId: form.categoryId,
  description: form.description || undefined,
  fulfillmentMode: form.fulfillmentMode,
  image: form.image || undefined,
});
