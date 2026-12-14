import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import { DataList } from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowDown, ArrowUp, Plus, Tags } from "lucide-react";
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

const DEFAULT_COLOR = "#6366f1";

const EMPTY_FORM: CategoryFormData = {
  name: "",
  color: DEFAULT_COLOR,
  sortOrder: "0",
};

type Category = inferRouterOutputs<AppRouter>["categories"]["list"][number];

const productCountLabel = (count: number) =>
  count === 1 ? "1 producto" : `${count} productos`;

/** The category's own color, picked by the admin; data, not a design token */
function CategorySwatch({ color }: { color: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="ring-border size-5 shrink-0 rounded-full ring-1"
      style={{ backgroundColor: color ?? DEFAULT_COLOR }}
    />
  );
}

const categoryColumnsFor = ({
  categories,
  countFor,
  onMoveDown,
  onMoveUp,
  reorderPending,
}: {
  categories: Category[];
  countFor: (category: Category) => number;
  onMoveDown: (index: number) => void;
  onMoveUp: (index: number) => void;
  reorderPending: boolean;
}): DataListColumn<Category>[] => [
  {
    key: "name",
    header: "Categoría",
    cell: (category) => (
      <span className="flex items-center gap-3">
        <CategorySwatch color={category.color} />
        <span className="font-medium">{category.name}</span>
      </span>
    ),
  },
  {
    key: "products",
    header: "Productos",
    cell: (category) => (
      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
        {productCountLabel(countFor(category))}
      </span>
    ),
  },
  {
    key: "order",
    header: "Orden",
    hideBelow: "lg",
    cell: (category) => (
      <span className="text-muted-foreground tabular-nums">
        {category.sortOrder}
      </span>
    ),
  },
  {
    key: "move",
    header: <span className="sr-only">Reordenar</span>,
    className: "w-px pr-0",
    cell: (category) => {
      const index = categories.findIndex((entry) => entry.id === category.id);
      return (
        <span className="flex gap-1">
          <Button
            aria-label={`Subir ${category.name}`}
            disabled={index === 0 || reorderPending}
            onClick={(event) => {
              event.stopPropagation();
              onMoveUp(index);
            }}
            size="icon-sm"
            variant="ghost"
          >
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button
            aria-label={`Bajar ${category.name}`}
            disabled={index >= categories.length - 1 || reorderPending}
            onClick={(event) => {
              event.stopPropagation();
              onMoveDown(index);
            }}
            size="icon-sm"
            variant="ghost"
          >
            <ArrowDown aria-hidden="true" />
          </Button>
        </span>
      );
    },
  },
];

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
    void queryClient.invalidateQueries({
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
      color: cat.color ?? DEFAULT_COLOR,
      sortOrder: String(cat.sortOrder),
    });
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.SubmitEvent) => {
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
        sortOrder: Math.trunc(Number(form.sortOrder)) || 0,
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
  const editingIndex = editingId
    ? categories.findIndex((category) => category.id === editingId)
    : -1;

  const header = (
    <PageHeader
      actions={
        <Button onClick={handleOpenCreate}>
          <Plus aria-hidden="true" data-icon="inline-start" />
          Nueva categoría
        </Button>
      }
      description="Nombre, color y orden en que aparecen en el menú."
      title="Categorías"
    />
  );

  if (categoriesQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={4} />
      </Page>
    );
  }

  if (categoriesQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar las categorías.
        </p>
      </Page>
    );
  }

  const submitButton = (
    <Button
      className="w-full sm:w-auto"
      disabled={isPending}
      form="category-form"
      type="submit"
    >
      {isPending && "Guardando..."}
      {!isPending && editingId && "Guardar cambios"}
      {!(isPending || editingId) && "Crear categoria"}
    </Button>
  );

  // The table moves rows in place; on mobile the edit dialog does it
  const moveButtons =
    editingIndex >= 0 ? (
      <div className="flex gap-2 sm:mr-auto">
        <Button
          className="flex-1 sm:flex-none"
          disabled={editingIndex === 0 || reorderCategories.isPending}
          onClick={() => handleMoveUp(editingIndex)}
          variant="outline"
        >
          <ArrowUp aria-hidden="true" data-icon="inline-start" />
          Subir
        </Button>
        <Button
          className="flex-1 sm:flex-none"
          disabled={
            editingIndex >= categories.length - 1 || reorderCategories.isPending
          }
          onClick={() => handleMoveDown(editingIndex)}
          variant="outline"
        >
          <ArrowDown aria-hidden="true" data-icon="inline-start" />
          Bajar
        </Button>
      </div>
    ) : null;

  return (
    <Page>
      {header}

      <DataList
        aria-label="Categorías"
        card={(category) => ({
          badge: <CategorySwatch color={category.color} />,
          meta: `Orden: ${category.sortOrder}`,
          subtitle: productCountLabel(productCountMap.get(category.id) ?? 0),
          title: category.name,
        })}
        columns={categoryColumnsFor({
          categories,
          countFor: (category) => productCountMap.get(category.id) ?? 0,
          onMoveDown: handleMoveDown,
          onMoveUp: handleMoveUp,
          reorderPending: reorderCategories.isPending,
        })}
        empty={
          <div className="text-center">
            <Tags
              aria-hidden="true"
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">No hay categorías registradas</p>
            <p className="text-muted-foreground mt-1 text-sm">
              Crea la primera con «Nueva categoría».
            </p>
          </div>
        }
        rowAction={{
          cardLabel: "Editar categoría",
          label: "Editar",
          onSelect: handleOpenEdit,
        }}
        rowKey={(category) => category.id}
        rows={categories}
      />

      <ResponsiveDialog
        description={
          editingId
            ? "Modifique los datos de la categoria."
            : "Complete los datos de la nueva categoria."
        }
        footer={
          <>
            {moveButtons}
            {submitButton}
          </>
        }
        onOpenChange={setDialogOpen}
        open={dialogOpen}
        title={editingId ? "Editar Categoria" : "Nueva Categoria"}
      >
        <form className="grid gap-3" id="category-form" onSubmit={handleSubmit}>
          <div className="grid gap-1.5">
            <Label htmlFor="category-name">Nombre</Label>
            <Input
              id="category-name"
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Nombre de la categoria"
              required
              value={form.name}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="category-color">Color</Label>
            <div className="flex items-center gap-2">
              <input
                className="border-input h-8 w-10 cursor-pointer border"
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
        </form>
      </ResponsiveDialog>
    </Page>
  );
}
