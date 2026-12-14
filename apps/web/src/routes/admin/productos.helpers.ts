import type { Tone } from "@alina/ui/lib/tone";
import { formatPrice } from "@alina/ui/lib/utils";

export type FulfillmentMode = "kitchen_required" | "ready_to_serve";
export type InventoryPolicy =
  | "legacy"
  | "untracked"
  | "direct_stock"
  | "recipe";

export interface ProductFormData {
  categoryId: string;
  description: string;
  fulfillmentMode: FulfillmentMode;
  image: string;
  inventoryPolicy: InventoryPolicy;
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
  inventoryPolicy?: InventoryPolicy;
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
  inventoryPolicy: "legacy",
  image: "",
  stockCount: "",
  lowStockThreshold: "",
};

export const FULFILLMENT_MODE_LABELS: Record<FulfillmentMode, string> = {
  kitchen_required: "Requiere cocina",
  ready_to_serve: "Listo para entregar",
};

export const INVENTORY_POLICY_LABELS: Record<InventoryPolicy, string> = {
  legacy: "Sin configurar",
  untracked: "Sin inventario",
  direct_stock: "Existencias físicas",
  recipe: "Receta",
};

export const toProductFormData = (
  product: ProductFormProduct
): ProductFormData => ({
  name: product.name,
  price: formatPrice(product.price),
  categoryId: product.categoryId,
  description: product.description ?? "",
  fulfillmentMode: product.fulfillmentMode,
  inventoryPolicy: product.inventoryPolicy ?? "legacy",
  image: product.image ?? "",
  stockCount: product.stockCount === null ? "" : String(product.stockCount),
  lowStockThreshold:
    product.lowStockThreshold === null ? "" : String(product.lowStockThreshold),
});

/** What the products list needs from each catalog row */
export interface ProductListRow {
  availableUnits?: string | null;
  categoryId: string;
  fulfillmentMode: FulfillmentMode;
  id: string;
  inventoryPolicy?: InventoryPolicy;
  isAvailable: boolean;
  lowStockThreshold: number | null;
  modifierGroups?: unknown[] | null;
  name: string;
  price: number;
  recipeStatus?: "valid" | "invalid" | "missing" | null;
  stockCount: number | null;
}

/** The inventory column: the product's policy and, when it has one, its stock */
export const getInventorySummary = (
  product: ProductListRow
): { label: string; tone: Tone } => {
  const policy = product.inventoryPolicy;
  if (policy === "direct_stock") {
    return {
      label: `Disponibles: ${product.availableUnits ?? "0"}`,
      tone: product.availableUnits === "0" ? "warning" : "info",
    };
  }
  if (policy === "recipe") {
    return product.recipeStatus === "valid"
      ? { label: "Receta", tone: "info" }
      : { label: "Receta inválida", tone: "destructive" };
  }
  if (policy === "untracked") {
    return { label: INVENTORY_POLICY_LABELS.untracked, tone: "muted" };
  }
  if (product.stockCount === null) {
    return { label: INVENTORY_POLICY_LABELS.legacy, tone: "muted" };
  }
  const low =
    product.lowStockThreshold !== null &&
    product.stockCount <= product.lowStockThreshold;
  return {
    label: `Stock: ${product.stockCount}`,
    tone: low ? "warning" : "muted",
  };
};

const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();

/** Category pill ("all" or a category id) plus a name search */
export const filterProducts = <T extends ProductListRow>(
  products: T[],
  filters: { categoryId: string; query: string }
): T[] => {
  const query = normalizeSearch(filters.query);
  return products.filter(
    (product) =>
      (filters.categoryId === "all" ||
        product.categoryId === filters.categoryId) &&
      (query.length === 0 || normalizeSearch(product.name).includes(query))
  );
};

export const buildProductMutationPayload = (form: ProductFormData) => ({
  name: form.name,
  price: Math.round(Number(form.price) * 100),
  categoryId: form.categoryId,
  description: form.description || undefined,
  fulfillmentMode: form.fulfillmentMode,
  image: form.image || undefined,
});
