import { Badge } from "@pan-de-yuca/ui/components/badge";
import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import { Input } from "@pan-de-yuca/ui/components/input";
import { Label } from "@pan-de-yuca/ui/components/label";
import { ResponsiveDialog } from "@pan-de-yuca/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@pan-de-yuca/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, ToggleLeft, ToggleRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/productos")({
  component: AdminProductos,
});

/**
 * Formats a price from cents to display format (e.g., 1550 -> "15.50").
 */
const formatPrice = (cents: number): string => {
  return (cents / 100).toFixed(2);
};

interface ProductFormData {
  categoryId: string;
  description: string;
  image: string;
  name: string;
  price: string;
}

const EMPTY_FORM: ProductFormData = {
  name: "",
  price: "",
  categoryId: "",
  description: "",
  image: "",
};

function AdminProductos() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormData>(EMPTY_FORM);

  const productsQuery = useQuery(
    trpc.products.list.queryOptions({ onlyAvailable: false })
  );
  const categoriesQuery = useQuery(trpc.categories.list.queryOptions());

  const products = productsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];

  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const invalidateProducts = () => {
    queryClient.invalidateQueries({
      queryKey: trpc.products.list.queryKey(),
    });
  };

  const createProduct = useMutation(
    trpc.products.create.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        setDialogOpen(false);
        setForm(EMPTY_FORM);
        toast.success("Producto creado");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const updateProduct = useMutation(
    trpc.products.update.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        setDialogOpen(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
        toast.success("Producto actualizado");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const toggleAvailability = useMutation(
    trpc.products.toggleAvailability.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        toast.success("Disponibilidad actualizada");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const handleOpenCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const handleOpenEdit = (product: {
    categoryId: string;
    description: string | null;
    id: string;
    image: string | null;
    name: string;
    price: number;
  }) => {
    setEditingId(product.id);
    setForm({
      name: product.name,
      price: formatPrice(product.price),
      categoryId: product.categoryId,
      description: product.description ?? "",
      image: product.image ?? "",
    });
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const priceInCents = Math.round(Number.parseFloat(form.price) * 100);

    if (Number.isNaN(priceInCents) || priceInCents <= 0) {
      toast.error("Ingrese un precio valido");
      return;
    }

    if (!form.categoryId) {
      toast.error("Seleccione una categoria");
      return;
    }

    const payload = {
      name: form.name,
      price: priceInCents,
      categoryId: form.categoryId,
      description: form.description || undefined,
      image: form.image || undefined,
    };

    if (editingId) {
      updateProduct.mutate({ id: editingId, ...payload });
    } else {
      createProduct.mutate(payload);
    }
  };

  const isPending = createProduct.isPending || updateProduct.isPending;

  if (productsQuery.isLoading) {
    return <CardGridSkeleton cards={6} />;
  }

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
    <div className="p-3 md:p-4">
      <div className="mb-3 flex items-center justify-between md:mb-4">
        <h1 className="font-bold text-lg md:text-xl">Productos</h1>

        <Button onClick={handleOpenCreate} size="sm">
          <Plus aria-hidden="true" className="mr-1 size-4" />
          <span className="hidden sm:inline">Nuevo Producto</span>
          <span className="sm:hidden">Nuevo</span>
        </Button>
      </div>

      <ResponsiveDialog
        description={
          editingId
            ? "Modifique los datos del producto."
            : "Complete los datos del nuevo producto."
        }
        footer={submitButton}
        onOpenChange={setDialogOpen}
        open={dialogOpen}
        title={editingId ? "Editar Producto" : "Nuevo Producto"}
      >
        <form className="grid gap-3" id="product-form" onSubmit={handleSubmit}>
          <div className="grid gap-1.5">
            <Label htmlFor="product-name">Nombre</Label>
            <Input
              id="product-name"
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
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
                setForm((f) => ({ ...f, price: e.target.value }))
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
            <select
              className="h-9 min-h-11 w-full rounded-none border border-input bg-transparent px-2.5 py-1 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
              id="product-category"
              onChange={(e) =>
                setForm((f) => ({ ...f, categoryId: e.target.value }))
              }
              required
              value={form.categoryId}
            >
              <option value="">Seleccionar categoria</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="product-description">Descripcion (opcional)</Label>
            <Input
              id="product-description"
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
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
                setForm((f) => ({ ...f, image: e.target.value }))
              }
              placeholder="https://..."
              type="url"
              value={form.image}
            />
          </div>
        </form>
      </ResponsiveDialog>

      {products.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay productos registrados
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => (
            <Card key={product.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{product.name}</CardTitle>
                  <Badge
                    variant={product.isAvailable ? "default" : "destructive"}
                  >
                    {product.isAvailable ? "Disponible" : "No disponible"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="mb-3 flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {categoryMap.get(product.categoryId) ?? "Sin categoria"}
                  </span>
                  <span className="font-bold">
                    ${formatPrice(product.price)}
                  </span>
                </div>

                <div className="flex gap-2">
                  <Button
                    className="min-h-11"
                    onClick={() => handleOpenEdit(product)}
                    size="sm"
                    variant="outline"
                  >
                    <Pencil aria-hidden="true" className="mr-1 size-3" />
                    Editar
                  </Button>
                  <Button
                    className="min-h-11"
                    disabled={toggleAvailability.isPending}
                    onClick={() =>
                      toggleAvailability.mutate({ id: product.id })
                    }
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
          ))}
        </div>
      )}
    </div>
  );
}
