import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import { ScrollArea } from "@alina/ui/components/scroll-area";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@alina/ui/components/tabs";
import { cn, formatPrice } from "@alina/ui/lib/utils";
import { AlertTriangle, Minus, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";

import type { ModifierGroupData } from "./modifier-picker-sheet";

interface ProductData {
  availableUnits?: string | null;
  id: string;
  image: string | null;
  inventoryPolicy?: "legacy" | "untracked" | "direct_stock" | "recipe";
  isAvailable: boolean;
  lowStockThreshold: number | null;
  modifierGroups: ModifierGroupData[];
  name: string;
  price: number;
  recipeStatus?: "valid" | "invalid" | "missing" | null;
  stockCount: number | null;
}

interface CategoryData {
  color: string | null;
  id: string;
  name: string;
  products: ProductData[];
}

interface SelectedItem {
  productId: string;
  quantity: number;
}

interface ProductSelectorProps {
  allowUncoveredDemand?: boolean;
  categories: CategoryData[];
  className?: string;
  onModifierProduct?: (product: ProductData) => void;
  onProductSelect: (productId: string, quantity: number) => void;
  selectedItems: SelectedItem[];
}

function offeringOutOfStock(
  product: ProductData,
  allowUncoveredDemand = false
) {
  if (product.inventoryPolicy === "recipe") {
    return product.recipeStatus !== "valid";
  }
  if (allowUncoveredDemand || product.inventoryPolicy === "untracked") {
    return false;
  }
  if (product.availableUnits === null || product.availableUnits === undefined) {
    return product.stockCount !== null && product.stockCount <= 0;
  }
  return BigInt(product.availableUnits) === 0n;
}
function ProductCardActions({
  product,
  quantity,
  isOutOfStock,
  hasModifiers,
  onModifierProduct,
  onProductSelect,
}: {
  hasModifiers: boolean;
  isOutOfStock: boolean;
  onModifierProduct?: (product: ProductData) => void;
  onProductSelect: (productId: string, quantity: number) => void;
  product: ProductData;
  quantity: number;
}) {
  const isDisabled = !product.isAvailable || isOutOfStock;

  if (isDisabled) {
    return (
      <span className="text-destructive text-xs">
        {isOutOfStock ? "Agotado" : "No disponible"}
      </span>
    );
  }

  if (hasModifiers) {
    return (
      <Button
        aria-label={`Personalizar ${product.name}`}
        className="min-h-11 w-full"
        onClick={() => onModifierProduct?.(product)}
        size="sm"
        variant="outline"
      >
        <Plus aria-hidden="true" className="mr-1 size-3" />
        Personalizar
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        aria-label={`Quitar ${product.name}`}
        className="min-h-11 min-w-11"
        disabled={quantity === 0}
        onClick={() => onProductSelect(product.id, quantity - 1)}
        size="sm"
        variant="outline"
      >
        <Minus aria-hidden="true" className="size-3" />
      </Button>
      <span className="min-w-[2ch] text-center text-sm font-medium">
        {quantity}
      </span>
      <Button
        aria-label={`Agregar ${product.name}`}
        className="min-h-11 min-w-11"
        onClick={() => onProductSelect(product.id, quantity + 1)}
        size="sm"
        variant="outline"
      >
        <Plus aria-hidden="true" className="size-3" />
      </Button>
    </div>
  );
}

/** Renders stock badge for a product. */
function StockBadge({ product }: { product: ProductData }) {
  if (
    product.inventoryPolicy === "recipe" &&
    product.recipeStatus !== "valid"
  ) {
    return <Badge variant="destructive">Receta inválida</Badge>;
  }
  if (product.availableUnits !== null && product.availableUnits !== undefined) {
    return (
      <Badge variant="secondary">Disponibles: {product.availableUnits}</Badge>
    );
  }
  const isOutOfStock = offeringOutOfStock(product);
  const isLowStock =
    product.stockCount !== null &&
    product.lowStockThreshold !== null &&
    product.stockCount > 0 &&
    product.stockCount <= product.lowStockThreshold;

  if (isLowStock) {
    return (
      <Badge className="gap-0.5 text-[10px]" variant="destructive">
        <AlertTriangle aria-hidden="true" className="size-2.5" />
        {product.stockCount}
      </Badge>
    );
  }

  if (product.stockCount !== null && !isOutOfStock) {
    return (
      <Badge className="text-[10px]" variant="secondary">
        {product.stockCount}
      </Badge>
    );
  }

  return null;
}

/**
 * Product grid selector with category tabs, search filtering,
 * and quantity controls. Used by mesera to build orders.
 */
export function ProductSelector({
  allowUncoveredDemand = false,
  categories,
  onProductSelect,
  onModifierProduct,
  selectedItems,
  className,
}: ProductSelectorProps) {
  const [searchQuery, setSearchQuery] = useState("");

  const selectedMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of selectedItems) {
      map.set(item.productId, item.quantity);
    }
    return map;
  }, [selectedItems]);

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) {
      return categories;
    }

    const query = searchQuery.toLowerCase().trim();
    return categories
      .map((category) => ({
        ...category,
        products: category.products.filter((product) =>
          product.name.toLowerCase().includes(query)
        ),
      }))
      .filter((category) => category.products.length > 0);
  }, [categories, searchQuery]);

  const defaultCategory = filteredCategories[0]?.id ?? "";

  return (
    <div className={cn("@container flex flex-col gap-3", className)}>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <input
          aria-label="Buscar productos"
          className="border-input bg-background placeholder:text-muted-foreground focus-visible:ring-ring h-9 w-full rounded-md border px-3 py-1 pl-9 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar producto..."
          type="search"
          value={searchQuery}
        />
      </div>

      {filteredCategories.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          No se encontraron productos
        </p>
      ) : (
        <Tabs defaultValue={defaultCategory} key={defaultCategory}>
          <ScrollArea className="w-full">
            <TabsList>
              {filteredCategories.map((category) => (
                <TabsTrigger key={category.id} value={category.id}>
                  {category.name}
                  {category.color ? (
                    <span
                      aria-hidden="true"
                      className="ml-1 inline-block size-2 rounded-full"
                      style={{ backgroundColor: category.color }}
                    />
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>
          </ScrollArea>

          {filteredCategories.map((category) => (
            <TabsContent key={category.id} value={category.id}>
              <div className="grid grid-cols-2 gap-2 @sm:grid-cols-2 @md:grid-cols-3 @lg:grid-cols-4">
                {category.products.map((product) => {
                  const quantity = selectedMap.get(product.id) ?? 0;
                  const isOutOfStock = offeringOutOfStock(
                    product,
                    allowUncoveredDemand
                  );
                  const isDisabled = !product.isAvailable || isOutOfStock;
                  const hasModifiers = product.modifierGroups.length > 0;

                  return (
                    <div
                      className={cn(
                        "flex flex-col gap-1.5 rounded-lg border p-3 transition-colors",
                        isDisabled
                          ? "border-muted bg-muted/50 cursor-not-allowed opacity-50"
                          : "border-border bg-card hover:border-primary/30",
                        quantity > 0 &&
                          !isDisabled &&
                          "border-primary/50 bg-primary/5"
                      )}
                      key={product.id}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="line-clamp-2 text-sm leading-tight font-medium">
                          {product.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <StockBadge product={product} />
                          {quantity > 0 ? (
                            <Badge className="shrink-0" variant="default">
                              {quantity}
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <span className="text-muted-foreground text-xs font-semibold">
                        ${formatPrice(product.price)}
                      </span>

                      <ProductCardActions
                        hasModifiers={hasModifiers}
                        isOutOfStock={isOutOfStock}
                        onModifierProduct={onModifierProduct}
                        onProductSelect={onProductSelect}
                        product={product}
                        quantity={quantity}
                      />
                    </div>
                  );
                })}
              </div>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

export type { CategoryData, ProductData, ProductSelectorProps, SelectedItem };
