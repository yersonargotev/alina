import { Button } from "@alina/ui/components/button";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { ModifierDialog } from "./_components/modifier-dialog";
import type { ModifierGroupData } from "./_components/modifier-group-card";
import { ProductCard } from "./_components/product-card";
import {
  EMPTY_FORM,
  type ProductFormData,
  ProductFormDialog,
} from "./_components/product-form";

export const Route = createFileRoute("/admin/productos")({
  component: AdminProductos,
});

function AdminProductos() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormData>(EMPTY_FORM);

  // Modifier management state
  const [modifierDialogOpen, setModifierDialogOpen] = useState(false);
  const [modifierProductId, setModifierProductId] = useState<string | null>(
    null
  );
  const [modifierProductName, setModifierProductName] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Add modifier group form state
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupMinSelect, setNewGroupMinSelect] = useState("0");
  const [newGroupMaxSelect, setNewGroupMaxSelect] = useState("1");

  // Add modifier form state
  const [addingModifierToGroup, setAddingModifierToGroup] = useState<
    string | null
  >(null);
  const [newModifierName, setNewModifierName] = useState("");
  const [newModifierPrice, setNewModifierPrice] = useState("0");

  const productsQuery = useQuery(
    trpc.products.list.queryOptions({ onlyAvailable: false })
  );
  const categoriesQuery = useQuery(trpc.categories.list.queryOptions());

  const products = productsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const invalidateProducts = () => {
    queryClient.invalidateQueries({ queryKey: trpc.products.list.queryKey() });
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

  const updateStock = useMutation(
    trpc.products.updateStock.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        toast.success("Stock actualizado");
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

  const createModifierGroup = useMutation(
    trpc.products.createModifierGroup.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        setNewGroupName("");
        setNewGroupMinSelect("0");
        setNewGroupMaxSelect("1");
        toast.success("Grupo creado");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const deleteModifierGroup = useMutation(
    trpc.products.deleteModifierGroup.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        toast.success("Grupo eliminado");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const createModifier = useMutation(
    trpc.products.createModifier.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        setAddingModifierToGroup(null);
        setNewModifierName("");
        setNewModifierPrice("0");
        toast.success("Modificador creado");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const deleteModifier = useMutation(
    trpc.products.deleteModifier.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        toast.success("Modificador eliminado");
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
    lowStockThreshold: number | null;
    name: string;
    price: number;
    stockCount: number | null;
  }) => {
    setEditingId(product.id);
    setForm({
      name: product.name,
      price: formatPrice(product.price),
      categoryId: product.categoryId,
      description: product.description ?? "",
      image: product.image ?? "",
      stockCount: product.stockCount === null ? "" : String(product.stockCount),
      lowStockThreshold:
        product.lowStockThreshold === null
          ? ""
          : String(product.lowStockThreshold),
    });
    setDialogOpen(true);
  };

  const handleOpenModifiers = (product: {
    id: string;
    modifierGroups: ModifierGroupData[];
    name: string;
  }) => {
    setModifierProductId(product.id);
    setModifierProductName(product.name);
    setExpandedGroups(new Set());
    setModifierDialogOpen(true);
  };

  const submitStockUpdate = (productId: string) => {
    const stockCountVal = form.stockCount.trim();
    if (stockCountVal === "") {
      return;
    }
    const stockCount = Number.parseInt(stockCountVal, 10);
    const lowStockThreshold = form.lowStockThreshold.trim()
      ? Number.parseInt(form.lowStockThreshold, 10)
      : undefined;
    if (!Number.isNaN(stockCount) && stockCount >= 0) {
      updateStock.mutate({ id: productId, stockCount, lowStockThreshold });
    }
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
      submitStockUpdate(editingId);
    } else {
      createProduct.mutate(payload);
    }
  };

  const handleCreateGroup = () => {
    if (!(modifierProductId && newGroupName.trim())) {
      return;
    }
    createModifierGroup.mutate({
      productId: modifierProductId,
      name: newGroupName.trim(),
      minSelect: Number.parseInt(newGroupMinSelect, 10) || 0,
      maxSelect: Number.parseInt(newGroupMaxSelect, 10) || 1,
    });
  };

  const handleCreateModifier = (groupId: string) => {
    if (!newModifierName.trim()) {
      return;
    }
    const priceDelta = Math.round(
      Number.parseFloat(newModifierPrice || "0") * 100
    );
    createModifier.mutate({
      groupId,
      name: newModifierName.trim(),
      priceDelta: Number.isNaN(priceDelta) ? 0 : priceDelta,
    });
  };

  const toggleGroupExpanded = (groupId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  if (productsQuery.isLoading) {
    return <CardGridSkeleton cards={6} />;
  }

  const currentProduct = modifierProductId
    ? products.find((p) => p.id === modifierProductId)
    : null;
  const modifierGroups = (currentProduct?.modifierGroups ??
    []) as ModifierGroupData[];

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

      <ProductFormDialog
        categories={categories}
        editingId={editingId}
        form={form}
        isPending={createProduct.isPending || updateProduct.isPending}
        onOpenChange={setDialogOpen}
        onSetForm={setForm}
        onSubmit={handleSubmit}
        open={dialogOpen}
      />

      <ModifierDialog
        addingModifierToGroup={addingModifierToGroup}
        createModifier={createModifier}
        createModifierGroup={createModifierGroup}
        deleteModifier={deleteModifier}
        deleteModifierGroup={deleteModifierGroup}
        expandedGroups={expandedGroups}
        modifierGroups={modifierGroups}
        modifierProductName={modifierProductName}
        newGroupMaxSelect={newGroupMaxSelect}
        newGroupMinSelect={newGroupMinSelect}
        newGroupName={newGroupName}
        newModifierName={newModifierName}
        newModifierPrice={newModifierPrice}
        onCreateGroup={handleCreateGroup}
        onCreateModifier={handleCreateModifier}
        onOpenChange={setModifierDialogOpen}
        onSetAddingModifierToGroup={setAddingModifierToGroup}
        onSetNewGroupMaxSelect={setNewGroupMaxSelect}
        onSetNewGroupMinSelect={setNewGroupMinSelect}
        onSetNewGroupName={setNewGroupName}
        onSetNewModifierName={setNewModifierName}
        onSetNewModifierPrice={setNewModifierPrice}
        onToggleGroupExpanded={toggleGroupExpanded}
        open={modifierDialogOpen}
      />

      {products.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay productos registrados
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => (
            <ProductCard
              categoryName={
                categoryMap.get(product.categoryId) ?? "Sin categoria"
              }
              key={product.id}
              onEdit={() => handleOpenEdit(product)}
              onModifiers={() =>
                handleOpenModifiers(
                  product as {
                    id: string;
                    modifierGroups: ModifierGroupData[];
                    name: string;
                  }
                )
              }
              onToggleAvailability={() =>
                toggleAvailability.mutate({ id: product.id })
              }
              product={product}
              togglePending={toggleAvailability.isPending}
            />
          ))}
        </div>
      )}
    </div>
  );
}
