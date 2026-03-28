import { Button } from "@alina/ui/components/button";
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

export interface ProductFormData {
  categoryId: string;
  description: string;
  image: string;
  lowStockThreshold: string;
  name: string;
  price: string;
  stockCount: string;
}

export const EMPTY_FORM: ProductFormData = {
  name: "",
  price: "",
  categoryId: "",
  description: "",
  image: "",
  stockCount: "",
  lowStockThreshold: "",
};

interface Category {
  id: string;
  name: string;
}

interface ProductFormDialogProps {
  categories: Category[];
  editingId: string | null;
  form: ProductFormData;
  isPending: boolean;
  onOpenChange: (open: boolean) => void;
  onSetForm: (updater: (prev: ProductFormData) => ProductFormData) => void;
  onSubmit: (e: React.FormEvent) => void;
  open: boolean;
}

/**
 * Product create/edit dialog with form fields.
 */
export function ProductFormDialog({
  open,
  onOpenChange,
  editingId,
  form,
  onSetForm,
  onSubmit,
  isPending,
  categories,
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
      footer={submitButton}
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

        {/* Stock fields */}
        <Separator className="my-1" />
        <p className="font-medium text-muted-foreground text-xs">
          Inventario (opcional — dejar vacio para stock ilimitado)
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
      </form>
    </ResponsiveDialog>
  );
}
