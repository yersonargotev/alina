import { Button } from "@alina/ui/components/button";
import {
  DataList,
  DataListToolbar,
  ToneBadge,
} from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@alina/ui/components/dropdown-menu";
import { formatPrice } from "@alina/ui/lib/utils";
import {
  CookingPot,
  PackageOpen,
  Ellipsis,
  History,
  Layers,
  Link2,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";
import { useState } from "react";

import {
  filterProducts,
  FULFILLMENT_MODE_LABELS,
  getInventorySummary,
} from "../productos.helpers";
import type { ProductListRow } from "../productos.helpers";

/** The per-product dialogs and the availability toggle */
export interface ProductRowActions<T extends ProductListRow> {
  onHistory: (product: T) => void;
  onModifiers: (product: T) => void;
  onRecipe: (product: T) => void;
  onStockMapping: (product: T) => void;
  onToggleAvailability: (product: T) => void;
  togglePending: boolean;
}

export const productPrice = (product: ProductListRow) =>
  `$${formatPrice(product.price)}`;

export const modifierGroupsLabel = (product: ProductListRow) => {
  const count = product.modifierGroups?.length ?? 0;
  if (count === 0) {
    return null;
  }
  return count === 1
    ? "1 grupo de modificadores"
    : `${count} grupos de modificadores`;
};

export function ProductAvailabilityBadge({
  product,
}: {
  product: ProductListRow;
}) {
  return (
    <ToneBadge tone={product.isAvailable ? "success" : "muted"}>
      {product.isAvailable ? "Disponible" : "No disponible"}
    </ToneBadge>
  );
}

export function ProductInventoryBadge({
  product,
}: {
  product: ProductListRow;
}) {
  const summary = getInventorySummary(product);
  return <ToneBadge tone={summary.tone}>{summary.label}</ToneBadge>;
}

/**
 * Modifiers, recipe, stock link, price history and availability. Lives in a
 * table cell and in the edit dialog, so the trigger and the popup keep their
 * clicks from reaching the row underneath (React events bubble through the
 * menu's portal).
 */
export function ProductActionsMenu<T extends ProductListRow>({
  actions,
  className,
  compact = false,
  product,
}: {
  actions: ProductRowActions<T>;
  className?: string;
  /** An icon button for table rows instead of a labeled one */
  compact?: boolean;
  product: T;
}) {
  const select = (handler: (product: T) => void) => () => handler(product);
  const policy = product.inventoryPolicy;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        onClick={(event) => event.stopPropagation()}
        render={
          compact ? (
            <Button
              aria-label={`Más acciones para ${product.name}`}
              className={className}
              size="icon-sm"
              variant="ghost"
            />
          ) : (
            <Button className={className} variant="outline" />
          )
        }
      >
        <Ellipsis aria-hidden="true" />
        {compact ? null : "Más acciones"}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-56"
        onClick={(event) => event.stopPropagation()}
      >
        <DropdownMenuItem onClick={select(actions.onModifiers)}>
          <Layers aria-hidden="true" />
          Modificadores
        </DropdownMenuItem>
        {policy === "direct_stock" ? null : (
          <DropdownMenuItem onClick={select(actions.onRecipe)}>
            <CookingPot aria-hidden="true" />
            Receta
          </DropdownMenuItem>
        )}
        {policy === "direct_stock" || policy === "recipe" ? null : (
          <DropdownMenuItem onClick={select(actions.onStockMapping)}>
            <Link2 aria-hidden="true" />
            Vincular inventario
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={select(actions.onHistory)}>
          <History aria-hidden="true" />
          Historial de precios
        </DropdownMenuItem>
        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuItem
          disabled={actions.togglePending}
          onClick={select(actions.onToggleAvailability)}
        >
          {product.isAvailable ? (
            <ToggleRight aria-hidden="true" />
          ) : (
            <ToggleLeft aria-hidden="true" />
          )}
          {product.isAvailable ? "Desactivar" : "Activar"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const productColumnsFor = <T extends ProductListRow>({
  actions,
  categoryName,
}: {
  actions: ProductRowActions<T>;
  categoryName: (product: T) => string;
}): DataListColumn<T>[] => [
  {
    key: "name",
    header: "Producto",
    className: "max-w-72",
    cell: (product) => {
      const modifiers = modifierGroupsLabel(product);
      return (
        <div className="min-w-0">
          <p className="truncate font-medium">{product.name}</p>
          {modifiers ? (
            <p className="text-muted-foreground truncate text-xs">
              {modifiers}
            </p>
          ) : null}
        </div>
      );
    },
  },
  {
    key: "category",
    header: "Categoría",
    hideBelow: "lg",
    cell: (product) => (
      <span className="text-muted-foreground whitespace-nowrap">
        {categoryName(product)}
      </span>
    ),
  },
  {
    key: "fulfillment",
    header: "Entrega",
    hideBelow: "xl",
    cell: (product) => (
      <span className="text-muted-foreground whitespace-nowrap">
        {FULFILLMENT_MODE_LABELS[product.fulfillmentMode]}
      </span>
    ),
  },
  {
    key: "inventory",
    header: "Inventario",
    cell: (product) => <ProductInventoryBadge product={product} />,
  },
  {
    key: "availability",
    header: "Estado",
    cell: (product) => <ProductAvailabilityBadge product={product} />,
  },
  {
    key: "price",
    header: "Precio",
    align: "right",
    cell: (product) => (
      <span className="font-medium whitespace-nowrap">
        {productPrice(product)}
      </span>
    ),
  },
  {
    key: "more",
    header: <span className="sr-only">Más acciones</span>,
    className: "w-px pr-0",
    cell: (product) => (
      <ProductActionsMenu actions={actions} compact product={product} />
    ),
  },
];

/** The catalog as a DataList: category pills, a name search and the row menu */
export function ProductsDataList<T extends ProductListRow>({
  actions,
  categories,
  onEdit,
  products,
}: {
  actions: ProductRowActions<T>;
  categories: { id: string; name: string }[];
  onEdit: (product: T) => void;
  products: T[];
}) {
  const [categoryId, setCategoryId] = useState("all");
  const [query, setQuery] = useState("");

  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name])
  );
  const categoryName = (product: T) =>
    categoryNames.get(product.categoryId) ?? "Sin categoría";

  const rows = filterProducts(products, { categoryId, query });
  // Counts follow the search, so each pill says what clicking it would show
  const searched = filterProducts(products, { categoryId: "all", query });
  const counts = new Map<string, number>();
  for (const product of searched) {
    counts.set(product.categoryId, (counts.get(product.categoryId) ?? 0) + 1);
  }
  const hasFilters = query.trim().length > 0 || categoryId !== "all";

  return (
    <DataList
      aria-label="Productos"
      card={(product) => ({
        amount: productPrice(product),
        badge: <ProductAvailabilityBadge product={product} />,
        meta: getInventorySummary(product).label,
        subtitle: `${categoryName(product)} · ${FULFILLMENT_MODE_LABELS[product.fulfillmentMode]}`,
        title: product.name,
      })}
      columns={productColumnsFor({ actions, categoryName })}
      empty={
        <div className="text-center">
          <PackageOpen
            aria-hidden="true"
            className="text-muted-foreground mx-auto mb-3 size-10"
          />
          <p className="text-sm font-medium">
            {hasFilters
              ? "No hay productos que coincidan con los filtros"
              : "No hay productos registrados"}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {hasFilters
              ? "Prueba con otra categoría o nombre."
              : "Crea el primero con «Nuevo producto»."}
          </p>
        </div>
      }
      rowAction={{
        cardLabel: "Editar producto",
        label: "Editar",
        onSelect: onEdit,
      }}
      rowKey={(product) => product.id}
      rows={rows}
      toolbar={
        <DataListToolbar
          filter={categoryId}
          filterLabel="Filtrar por categoría"
          filters={[
            { value: "all", label: "Todos", count: searched.length },
            ...categories
              // An empty category is a dead click; keep it only while selected
              .filter(
                (category) =>
                  counts.has(category.id) || category.id === categoryId
              )
              .map((category) => ({
                value: category.id,
                label: category.name,
                count: counts.get(category.id) ?? 0,
              })),
          ]}
          onFilterChange={setCategoryId}
          onSearchChange={setQuery}
          search={query}
          searchLabel="Buscar producto por nombre"
          searchPlaceholder="Nombre del producto…"
        />
      }
      total={products.length}
    />
  );
}
