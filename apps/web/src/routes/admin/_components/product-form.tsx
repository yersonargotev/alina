import { Button } from "@alina/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@alina/ui/components/field";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@alina/ui/components/select";
import { Separator } from "@alina/ui/components/separator";

import {
  FULFILLMENT_MODE_LABELS,
  INVENTORY_POLICY_LABELS,
} from "../productos.helpers";
import type { InventoryPolicy, ProductFormData } from "../productos.helpers";

interface Category {
  id: string;
  name: string;
}

interface ProductFormDialogProps {
  /** Extra footer controls while editing, such as the product's other dialogs */
  actions?: React.ReactNode;
  categories: Category[];
  editingId: string | null;
  form: ProductFormData;
  isPending: boolean;
  onOpenChange: (open: boolean) => void;
  onPriceChangeReason: (reason: string) => void;
  onSetForm: (updater: (prev: ProductFormData) => ProductFormData) => void;
  onSubmit: (e: React.SubmitEvent) => void;
  open: boolean;
  priceChanged: boolean;
  priceChangeReason: string;
  sharedStock?: boolean;
}

function stockHelpText(sharedStock: boolean, policy: InventoryPolicy) {
  if (sharedStock) {
    return "Existencias gestionadas en Inventario compartido";
  }
  if (policy === "recipe") {
    return "Existencias según la receta publicada";
  }
  if (policy === "untracked") {
    return "Sin inventario: no se descuenta stock";
  }
  return "Inventario (opcional — dejar vacio para stock ilimitado)";
}

interface FulfillmentModeFieldProps {
  onValueChange: (value: ProductFormData["fulfillmentMode"]) => void;
  value: ProductFormData["fulfillmentMode"];
}

export function FulfillmentModeField({
  value,
  onValueChange,
}: FulfillmentModeFieldProps) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="product-fulfillment-mode">Tipo de entrega</Label>
      <Select
        onValueChange={(next) => onValueChange(next ?? value)}
        value={value}
      >
        <SelectTrigger className="w-full" id="product-fulfillment-mode">
          <SelectValue>{FULFILLMENT_MODE_LABELS[value]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="kitchen_required">
            {FULFILLMENT_MODE_LABELS.kitchen_required}
          </SelectItem>
          <SelectItem value="ready_to_serve">
            {FULFILLMENT_MODE_LABELS.ready_to_serve}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

interface InventoryPolicyFieldProps {
  disabled?: boolean;
  onValueChange: (value: InventoryPolicy) => void;
  value: InventoryPolicy;
}

export function InventoryPolicyField({
  value,
  onValueChange,
  disabled = false,
}: InventoryPolicyFieldProps) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="product-inventory-policy">Política de inventario</Label>
      <Select
        disabled={disabled}
        onValueChange={(next) => onValueChange(next ?? value)}
        value={value}
      >
        <SelectTrigger className="w-full" id="product-inventory-policy">
          <SelectValue>{INVENTORY_POLICY_LABELS[value]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="legacy">
            {INVENTORY_POLICY_LABELS.legacy}
          </SelectItem>
          <SelectItem value="untracked">
            {INVENTORY_POLICY_LABELS.untracked}
          </SelectItem>
          <SelectItem value="recipe">
            {INVENTORY_POLICY_LABELS.recipe}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * Product create/edit dialog with form fields.
 */
export function ProductFormDialog({
  actions,
  open,
  onOpenChange,
  editingId,
  form,
  onSetForm,
  onSubmit,
  isPending,
  categories,
  sharedStock = false,
  priceChangeReason,
  priceChanged,
  onPriceChangeReason,
}: ProductFormDialogProps) {
  const submitButton = (
    <Button
      className="w-full sm:w-auto"
      disabled={isPending}
      form="product-form"
      type="submit"
    >
      {isPending && "Guardando..."}
      {!isPending && editingId && "Guardar cambios"}
      {!(isPending || editingId) && "Crear producto"}
    </Button>
  );

  return (
    <ResponsiveDialog
      description={
        editingId
          ? "Modifique los datos del producto."
          : "Complete los datos del nuevo producto."
      }
      footer={
        actions ? (
          <>
            {actions}
            {submitButton}
          </>
        ) : (
          submitButton
        )
      }
      onOpenChange={onOpenChange}
      open={open}
      title={editingId ? "Editar Producto" : "Nuevo Producto"}
    >
      <form className="grid gap-3" id="product-form" onSubmit={onSubmit}>
        <div className="grid gap-1.5">
          <Label htmlFor="product-name">Nombre</Label>
          <Input
            id="product-name"
            onChange={(e) => onSetForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Nombre del producto"
            required
            value={form.name}
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="product-price">Precio (USD)</Label>
          <Input
            id="product-price"
            min="0.01"
            onChange={(e) =>
              onSetForm((f) => ({ ...f, price: e.target.value }))
            }
            placeholder="0.00"
            required
            step="0.01"
            type="number"
            value={form.price}
          />
        </div>

        {editingId ? (
          <FieldGroup>
            <Field data-disabled={isPending}>
              <FieldLabel htmlFor="product-price-reason">
                {priceChanged
                  ? "Motivo del cambio de precio"
                  : "Motivo del cambio de precio (opcional)"}
              </FieldLabel>
              <Input
                disabled={isPending}
                id="product-price-reason"
                maxLength={500}
                onChange={(event) => onPriceChangeReason(event.target.value)}
                required={priceChanged}
                value={priceChangeReason}
              />
              <FieldDescription>
                Obligatorio únicamente si cambia el precio.
              </FieldDescription>
            </Field>
          </FieldGroup>
        ) : null}

        <div className="grid gap-1.5">
          <Label htmlFor="product-category">Categoria</Label>
          <Select
            onValueChange={(value) =>
              onSetForm((f) => ({ ...f, categoryId: value ?? "" }))
            }
            required
            value={form.categoryId || null}
          >
            <SelectTrigger className="w-full" id="product-category">
              <SelectValue placeholder="Seleccionar categoria" />
            </SelectTrigger>
            <SelectContent>
              {categories.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {cat.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <FulfillmentModeField
          onValueChange={(value) =>
            onSetForm((f) => ({ ...f, fulfillmentMode: value }))
          }
          value={form.fulfillmentMode}
        />

        {editingId && sharedStock ? (
          <p className="text-muted-foreground text-sm">
            Política de inventario: existencias físicas. Independiente del tipo
            de entrega.
          </p>
        ) : null}
        {editingId && !sharedStock ? (
          <InventoryPolicyField
            disabled={isPending}
            onValueChange={(value) =>
              onSetForm((f) => ({ ...f, inventoryPolicy: value }))
            }
            value={
              form.inventoryPolicy === "direct_stock"
                ? "legacy"
                : form.inventoryPolicy
            }
          />
        ) : null}

        <div className="grid gap-1.5">
          <Label htmlFor="product-description">Descripcion (opcional)</Label>
          <Input
            id="product-description"
            onChange={(e) =>
              onSetForm((f) => ({ ...f, description: e.target.value }))
            }
            placeholder="Descripcion del producto"
            value={form.description}
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="product-image">URL imagen (opcional)</Label>
          <Input
            id="product-image"
            onChange={(e) =>
              onSetForm((f) => ({ ...f, image: e.target.value }))
            }
            placeholder="https://..."
            type="url"
            value={form.image}
          />
        </div>

        {sharedStock || form.inventoryPolicy !== "legacy" ? (
          <p className="text-muted-foreground text-sm">
            {stockHelpText(sharedStock, form.inventoryPolicy)}
          </p>
        ) : (
          <>
            <Separator className="my-1" />
            <p className="text-muted-foreground text-xs font-medium">
              {stockHelpText(sharedStock, form.inventoryPolicy)}
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="product-stock">Stock actual</Label>
                <Input
                  id="product-stock"
                  min="0"
                  onChange={(e) =>
                    onSetForm((f) => ({ ...f, stockCount: e.target.value }))
                  }
                  placeholder="Ilimitado"
                  step="1"
                  type="number"
                  value={form.stockCount}
                />
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="product-low-stock">Alerta baja</Label>
                <Input
                  id="product-low-stock"
                  min="0"
                  onChange={(e) =>
                    onSetForm((f) => ({
                      ...f,
                      lowStockThreshold: e.target.value,
                    }))
                  }
                  placeholder="Sin alerta"
                  step="1"
                  type="number"
                  value={form.lowStockThreshold}
                />
              </div>
            </div>
          </>
        )}
      </form>
    </ResponsiveDialog>
  );
}
