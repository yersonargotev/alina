import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { formatPrice } from "@alina/ui/lib/utils";
import { Package, Pencil, ToggleLeft, ToggleRight } from "lucide-react";

import { FULFILLMENT_MODE_LABELS } from "../productos.helpers";
import type { FulfillmentMode } from "../productos.helpers";

function ProductPolicyBadges({
  product,
  stockVariant,
}: {
  product: {
    availableUnits?: string | null;
    fulfillmentMode: FulfillmentMode;
    inventoryPolicy?: "legacy" | "direct_stock" | "untracked" | "recipe";
    isAvailable: boolean;
    recipeStatus?: "valid" | "invalid" | "missing" | null;
    stockCount: number | null;
  };
  stockVariant: "destructive" | "secondary";
}) {
  const showLegacyStock =
    product.inventoryPolicy !== "direct_stock" &&
    product.inventoryPolicy !== "recipe" &&
    product.inventoryPolicy !== "untracked" &&
    product.stockCount !== null;
  return (
    <div className="flex gap-1">
      {product.inventoryPolicy === "direct_stock" ? (
        <Badge variant="secondary">Disponibles: {product.availableUnits}</Badge>
      ) : null}
      {product.inventoryPolicy === "recipe" ? (
        <Badge
          variant={
            product.recipeStatus === "valid" ? "secondary" : "destructive"
          }
        >
          {product.recipeStatus === "valid" ? "Receta" : "Receta inválida"}
        </Badge>
      ) : null}
      {product.inventoryPolicy === "untracked" ? (
        <Badge variant="outline">Sin inventario</Badge>
      ) : null}
      {showLegacyStock ? (
        <Badge variant={stockVariant}>Stock: {product.stockCount}</Badge>
      ) : null}
      <Badge variant="outline">
        {FULFILLMENT_MODE_LABELS[product.fulfillmentMode]}
      </Badge>
      <Badge variant={product.isAvailable ? "default" : "destructive"}>
        {product.isAvailable ? "Disponible" : "No disponible"}
      </Badge>
    </div>
  );
}

/**
 * Product card with stock badge, modifier count, and action buttons.
 */
export function ProductCard({
  product,
  categoryName,
  onEdit,
  onHistory,
  onRecipe,
  onStockMapping,
  onModifiers,
  onToggleAvailability,
  togglePending,
}: {
  categoryName: string;
  onEdit: () => void;
  onHistory?: () => void;
  onRecipe?: () => void;
  onStockMapping?: () => void;
  onModifiers: () => void;
  onToggleAvailability: () => void;
  product: {
    fulfillmentMode: FulfillmentMode;
    inventoryPolicy?: "legacy" | "direct_stock" | "untracked" | "recipe";
    availableUnits?: string | null;
    recipeStatus?: "valid" | "invalid" | "missing" | null;
    isAvailable: boolean;
    lowStockThreshold: number | null;
    modifierGroups: unknown[];
    name: string;
    price: number;
    stockCount: number | null;
  };
  togglePending: boolean;
}) {
  const modGroupCount = product.modifierGroups.length;
  const stockVariant =
    product.lowStockThreshold !== null &&
    product.stockCount !== null &&
    product.stockCount <= product.lowStockThreshold
      ? "destructive"
      : "secondary";

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm">{product.name}</CardTitle>
          <ProductPolicyBadges product={product} stockVariant={stockVariant} />
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-3 flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{categoryName}</span>
          <span className="font-bold">${formatPrice(product.price)}</span>
        </div>

        {modGroupCount > 0 ? (
          <p className="text-muted-foreground mb-2 text-xs">
            {modGroupCount} grupo(s) de modificadores
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {onStockMapping &&
          product.inventoryPolicy !== "direct_stock" &&
          product.inventoryPolicy !== "recipe" ? (
            <Button onClick={onStockMapping} size="sm" variant="outline">
              Vincular inventario
            </Button>
          ) : null}
          {onRecipe && product.inventoryPolicy !== "direct_stock" ? (
            <Button onClick={onRecipe} size="sm" variant="outline">
              Receta
            </Button>
          ) : null}
          {onHistory ? (
            <Button
              className="min-h-11"
              onClick={onHistory}
              size="sm"
              variant="outline"
            >
              Historial de precios
            </Button>
          ) : null}
          <Button
            className="min-h-11"
            onClick={onEdit}
            size="sm"
            variant="outline"
          >
            <Pencil aria-hidden="true" className="mr-1 size-3" />
            Editar
          </Button>
          <Button
            className="min-h-11"
            onClick={onModifiers}
            size="sm"
            variant="outline"
          >
            <Package aria-hidden="true" className="mr-1 size-3" />
            Modificadores
          </Button>
          <Button
            className="min-h-11"
            disabled={togglePending}
            onClick={onToggleAvailability}
            size="sm"
            variant="ghost"
          >
            {product.isAvailable ? (
              <ToggleRight aria-hidden="true" className="mr-1 size-3" />
            ) : (
              <ToggleLeft aria-hidden="true" className="mr-1 size-3" />
            )}
            {product.isAvailable ? "Desactivar" : "Activar"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
