import { Badge } from "@pan-de-yuca/ui/components/badge";
import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@pan-de-yuca/ui/components/dialog";
import { Input } from "@pan-de-yuca/ui/components/input";
import { Label } from "@pan-de-yuca/ui/components/label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/categorias")({
  component: AdminCategorias,
});

interface CategoryFormData {
  color: string;
  name: string;
  sortOrder: string;
}

const EMPTY_FORM: CategoryFormData = {
  name: "",
  color: "#6366f1",
  sortOrder: "0",
};

function AdminCategorias() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CategoryFormData>(EMPTY_FORM);

  const categoriesQuery = useQuery(trpc.categories.list.queryOptions());
  const productsQuery = useQuery(
    trpc.products.list.queryOptions({ onlyAvailable: false })
  );

  const categories = categoriesQuery.data ?? [];
  const products = productsQuery.data ?? [];

  // Count products per category
  const productCountMap = new Map<string, number>();
  for (const p of products) {
    const count = productCountMap.get(p.categoryId) ?? 0;
    productCountMap.set(p.categoryId, count + 1);
  }

  const invalidateCategories = () => {
    queryClient.invalidateQueries({
      queryKey: trpc.categories.list.queryKey(),
    });
  };

  const createCategory = useMutation(
    trpc.categories.create.mutationOptions({
      onSuccess: () => {
        invalidateCategories();
        setDialogOpen(false);
        setForm(EMPTY_FORM);
        toast.success("Categoria creada");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const updateCategory = useMutation(
    trpc.categories.update.mutationOptions({
      onSuccess: () => {
        invalidateCategories();
        setDialogOpen(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
        toast.success("Categoria actualizada");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const reorderCategories = useMutation(
    trpc.categories.reorder.mutationOptions({
      onSuccess: () => {
        invalidateCategories();
        toast.success("Orden actualizado");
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

  const handleOpenEdit = (cat: {
    color: string | null;
    id: string;
    name: string;
    sortOrder: number;
  }) => {
    setEditingId(cat.id);
    setForm({
      name: cat.name,
      color: cat.color ?? "#6366f1",
      sortOrder: String(cat.sortOrder),
    });
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (editingId) {
      updateCategory.mutate({
        id: editingId,
        name: form.name,
        color: form.color,
      });
    } else {
      createCategory.mutate({
        name: form.name,
        color: form.color,
        sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
      });
    }
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) {
      return;
    }

    const newOrder = categories.map((cat, i) => {
      if (i === index) {
        return { id: cat.id, sortOrder: categories[i - 1].sortOrder };
      }
      if (i === index - 1) {
        return { id: cat.id, sortOrder: categories[index].sortOrder };
      }
      return { id: cat.id, sortOrder: cat.sortOrder };
    });

    reorderCategories.mutate(newOrder);
  };

  const handleMoveDown = (index: number) => {
    if (index >= categories.length - 1) {
      return;
    }

    const newOrder = categories.map((cat, i) => {
      if (i === index) {
        return { id: cat.id, sortOrder: categories[i + 1].sortOrder };
      }
      if (i === index + 1) {
        return { id: cat.id, sortOrder: categories[index].sortOrder };
      }
      return { id: cat.id, sortOrder: cat.sortOrder };
    });

    reorderCategories.mutate(newOrder);
  };

  const isPending = createCategory.isPending || updateCategory.isPending;

  if (categoriesQuery.isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-muted-foreground text-sm">Cargando categorias...</p>
      </div>
    );
  }

  return (
    <div className="p-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="font-bold text-xl">Categorias</h1>

        <Dialog onOpenChange={setDialogOpen} open={dialogOpen}>
          <DialogTrigger
            render={
              <Button onClick={handleOpenCreate} size="sm">
                <Plus aria-hidden="true" className="mr-1 size-4" />
                Nueva Categoria
              </Button>
            }
          />
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {editingId ? "Editar Categoria" : "Nueva Categoria"}
              </DialogTitle>
              <DialogDescription>
                {editingId
                  ? "Modifique los datos de la categoria."
                  : "Complete los datos de la nueva categoria."}
              </DialogDescription>
            </DialogHeader>

            <form className="grid gap-3" onSubmit={handleSubmit}>
              <div className="grid gap-1.5">
                <Label htmlFor="category-name">Nombre</Label>
                <Input
                  id="category-name"
                  onChange={(e) =>
                    setForm((f) => ({ ...f, name: e.target.value }))
                  }
                  placeholder="Nombre de la categoria"
                  required
                  value={form.name}
                />
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="category-color">Color</Label>
                <div className="flex items-center gap-2">
                  <input
                    className="h-8 w-10 cursor-pointer border border-input"
                    id="category-color"
                    onChange={(e) =>
                      setForm((f) => ({ ...f, color: e.target.value }))
                    }
                    type="color"
                    value={form.color}
                  />
                  <Input
                    maxLength={7}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, color: e.target.value }))
                    }
                    placeholder="#000000"
                    value={form.color}
                  />
                </div>
              </div>

              {editingId ? null : (
                <div className="grid gap-1.5">
                  <Label htmlFor="category-sort">Orden</Label>
                  <Input
                    id="category-sort"
                    min="0"
                    onChange={(e) =>
                      setForm((f) => ({ ...f, sortOrder: e.target.value }))
                    }
                    type="number"
                    value={form.sortOrder}
                  />
                </div>
              )}

              <DialogFooter>
                <Button disabled={isPending} type="submit">
                  {isPending && "Guardando..."}
                  {!isPending && editingId && "Guardar cambios"}
                  {!(isPending || editingId) && "Crear categoria"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {categories.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay categorias registradas
        </p>
      ) : (
        <div className="space-y-3">
          {categories.map((cat, index) => (
            <Card key={cat.id}>
              <CardHeader className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div
                      className="size-5 rounded-sm border"
                      style={{ backgroundColor: cat.color ?? "#6366f1" }}
                    />
                    <CardTitle className="text-sm">{cat.name}</CardTitle>
                  </div>
                  <Badge variant="secondary">
                    {productCountMap.get(cat.id) ?? 0} productos
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-0 pb-3">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground text-xs">
                    Orden: {cat.sortOrder}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      aria-label="Mover arriba"
                      disabled={index === 0 || reorderCategories.isPending}
                      onClick={() => handleMoveUp(index)}
                      size="sm"
                      variant="ghost"
                    >
                      <ArrowUp aria-hidden="true" className="size-3" />
                    </Button>
                    <Button
                      aria-label="Mover abajo"
                      disabled={
                        index >= categories.length - 1 ||
                        reorderCategories.isPending
                      }
                      onClick={() => handleMoveDown(index)}
                      size="sm"
                      variant="ghost"
                    >
                      <ArrowDown aria-hidden="true" className="size-3" />
                    </Button>
                    <Button
                      onClick={() => handleOpenEdit(cat)}
                      size="sm"
                      variant="outline"
                    >
                      <Pencil aria-hidden="true" className="mr-1 size-3" />
                      Editar
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
