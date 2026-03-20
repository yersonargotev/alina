import { Badge } from "@pan-de-yuca/ui/components/badge";
import { Button } from "@pan-de-yuca/ui/components/button";
import { ScrollArea } from "@pan-de-yuca/ui/components/scroll-area";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@pan-de-yuca/ui/components/tabs";
import { cn } from "@pan-de-yuca/ui/lib/utils";
import { Minus, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";

interface ProductData {
  id: string;
  image: string | null;
  isAvailable: boolean;
  name: string;
  price: number;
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
  categories: CategoryData[];
  className?: string;
  onProductSelect: (productId: string, quantity: number) => void;
  selectedItems: SelectedItem[];
}

/**
 * Formats a price from cents to display format (e.g., 1550 -> "15.50").
 */
const formatPrice = (cents: number): string => {
  return (cents / 100).toFixed(2);
};

/**
 * Product grid selector with category tabs, search filtering,
 * and quantity controls. Used by mesera to build orders.
 */
export function ProductSelector({
  categories,
  onProductSelect,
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
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          aria-label="Buscar productos"
          className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 pl-9 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar producto..."
          type="search"
          value={searchQuery}
        />
      </div>

      {filteredCategories.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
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
              <div className="grid @lg:grid-cols-4 @md:grid-cols-3 @sm:grid-cols-2 grid-cols-2 gap-2">
                {category.products.map((product) => {
                  const quantity = selectedMap.get(product.id) ?? 0;
                  const isDisabled = !product.isAvailable;

                  return (
                    <div
                      className={cn(
                        "flex flex-col gap-1.5 rounded-lg border p-3 transition-colors",
                        isDisabled
                          ? "cursor-not-allowed border-muted bg-muted/50 opacity-50"
                          : "border-border bg-card hover:border-primary/30",
                        quantity > 0 &&
                          !isDisabled &&
                          "border-primary/50 bg-primary/5"
                      )}
                      key={product.id}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="line-clamp-2 font-medium text-sm leading-tight">
                          {product.name}
                        </span>
                        {quantity > 0 ? (
                          <Badge className="shrink-0" variant="default">
                            {quantity}
                          </Badge>
                        ) : null}
                      </div>

                      <span className="font-semibold text-muted-foreground text-xs">
                        ${formatPrice(product.price)}
                      </span>

                      {isDisabled ? (
                        <span className="text-destructive text-xs">
                          No disponible
                        </span>
                      ) : (
                        <div className="flex items-center gap-1">
                          <Button
                            aria-label={`Quitar ${product.name}`}
                            className="min-h-11 min-w-11"
                            disabled={quantity === 0}
                            onClick={() =>
                              onProductSelect(product.id, quantity - 1)
                            }
                            size="sm"
                            variant="outline"
                          >
                            <Minus aria-hidden="true" className="size-3" />
                          </Button>
                          <span className="min-w-[2ch] text-center font-medium text-sm">
                            {quantity}
                          </span>
                          <Button
                            aria-label={`Agregar ${product.name}`}
                            className="min-h-11 min-w-11"
                            onClick={() =>
                              onProductSelect(product.id, quantity + 1)
                            }
                            size="sm"
                            variant="outline"
                          >
                            <Plus aria-hidden="true" className="size-3" />
                          </Button>
                        </div>
                      )}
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
