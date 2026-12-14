import { afterEach, describe, expect, it } from "bun:test";

import { installJsdom } from "@/test/jsdom";

import type { ProductListRow } from "../productos.helpers";
import type { ProductRowActions } from "./product-list";

installJsdom();

// React DOM must load after jsdom, so the list and Testing Library come in late.
const { cleanup, fireEvent, render, within } =
  await import("@testing-library/react");
const { ProductsDataList } = await import("./product-list");

afterEach(() => {
  cleanup();
});

const CATEGORIES = [
  { id: "cat-1", name: "Bebidas" },
  { id: "cat-2", name: "Pastelería" },
  { id: "cat-3", name: "Sin productos" },
];

const PRODUCTS: ProductListRow[] = [
  {
    availableUnits: "3",
    categoryId: "cat-1",
    fulfillmentMode: "ready_to_serve",
    id: "prod-1",
    inventoryPolicy: "direct_stock",
    isAvailable: true,
    lowStockThreshold: null,
    modifierGroups: [],
    name: "Jugo embotellado",
    price: 850,
    stockCount: null,
  },
  {
    categoryId: "cat-2",
    fulfillmentMode: "kitchen_required",
    id: "prod-2",
    inventoryPolicy: "recipe",
    isAvailable: false,
    lowStockThreshold: null,
    modifierGroups: [{}, {}],
    name: "Torta de café",
    price: 2500,
    recipeStatus: "missing",
    stockCount: null,
  },
];

const noop = () => {
  // noop
};

const makeActions = (
  overrides: Partial<ProductRowActions<ProductListRow>> = {}
): ProductRowActions<ProductListRow> => ({
  onHistory: noop,
  onModifiers: noop,
  onRecipe: noop,
  onStockMapping: noop,
  onToggleAvailability: noop,
  togglePending: false,
  ...overrides,
});

const renderList = (
  actions = makeActions(),
  onEdit: (product: ProductListRow) => void = noop
) =>
  render(
    <ProductsDataList
      actions={actions}
      categories={CATEGORIES}
      onEdit={onEdit}
      products={PRODUCTS}
    />
  );

const table = (view: ReturnType<typeof render>) =>
  within(view.getByRole("table", { name: "Productos" }));

describe("ProductsDataList", () => {
  it("shows price, category, delivery, inventory and availability", () => {
    const view = renderList();
    const rows = table(view).getAllByRole("row");
    const juice = within(rows[1]);
    const cake = within(rows[2]);

    expect(juice.getByText("$8.50")).toBeTruthy();
    expect(juice.getByText("Bebidas")).toBeTruthy();
    expect(juice.getByText("Listo para entregar")).toBeTruthy();
    expect(juice.getByText("Disponibles: 3")).toBeTruthy();
    expect(juice.getByText("Disponible")).toBeTruthy();
    expect(cake.getByText("Requiere cocina")).toBeTruthy();
    expect(cake.getByText("Receta inválida")).toBeTruthy();
    expect(cake.getByText("No disponible")).toBeTruthy();
    expect(cake.getByText("2 grupos de modificadores")).toBeTruthy();
  });

  it("filters by category pill and by name", () => {
    const view = renderList();

    expect(view.queryByRole("button", { name: /^Sin productos/ })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /^Pastelería/ }));
    expect(table(view).getAllByRole("row")).toHaveLength(2);
    expect(table(view).getByText("Torta de café")).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: /^Todos/ }));
    fireEvent.change(
      view.getByRole("searchbox", { name: "Buscar producto por nombre" }),
      { target: { value: "jugo" } }
    );
    expect(table(view).getAllByRole("row")).toHaveLength(2);
    expect(table(view).getByText("Jugo embotellado")).toBeTruthy();

    fireEvent.change(
      view.getByRole("searchbox", { name: "Buscar producto por nombre" }),
      { target: { value: "pizza" } }
    );
    expect(
      view.getAllByText("No hay productos que coincidan con los filtros").length
    ).toBeGreaterThan(0);
  });

  it("edits from the row and keeps the row menu off the row click", async () => {
    const edited: string[] = [];
    const view = renderList(makeActions(), (product) => {
      edited.push(product.id);
    });

    fireEvent.click(table(view).getAllByRole("button", { name: "Editar" })[0]);
    expect(edited).toEqual(["prod-1"]);

    fireEvent.click(
      view.getByRole("button", { name: "Más acciones para Torta de café" })
    );
    fireEvent.click(
      await view.findByRole("menuitem", { name: "Historial de precios" })
    );
    expect(edited).toEqual(["prod-1"]);
  });

  it("offers the stock link only to products without stock or recipe", async () => {
    const mapped: string[] = [];
    const view = render(
      <ProductsDataList
        actions={makeActions({
          onStockMapping: (product) => mapped.push(product.id),
        })}
        categories={CATEGORIES}
        onEdit={noop}
        products={[{ ...PRODUCTS[0], id: "prod-3", inventoryPolicy: "legacy" }]}
      />
    );

    fireEvent.click(
      view.getByRole("button", { name: "Más acciones para Jugo embotellado" })
    );
    fireEvent.click(
      await view.findByRole("menuitem", { name: "Vincular inventario" })
    );
    expect(mapped).toEqual(["prod-3"]);
  });
});
