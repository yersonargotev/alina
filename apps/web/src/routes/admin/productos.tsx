import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import { Page, PageHeader } from "@alina/ui/components/page";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import { ModifierDialog } from "./_components/modifier-dialog";
import type { ModifierGroupData } from "./_components/modifier-group-card";
import { PriceHistoryDialog } from "./_components/price-history-dialog";
import { ProductFormDialog } from "./_components/product-form";
import {
  ProductActionsMenu,
  ProductsDataList,
} from "./_components/product-list";
import type { ProductRowActions } from "./_components/product-list";
import { RecipeDialog } from "./_components/recipe-dialog";
import { StockMappingDialog } from "./_components/stock-mapping-dialog";
import {
  buildProductMutationPayload,
  EMPTY_PRODUCT_FORM,
  toProductFormData,
} from "./productos.helpers";
import type { ProductFormData } from "./productos.helpers";

type Product = inferRouterOutputs<AppRouter>["products"]["list"][number];

export const Route = createFileRoute("/admin/productos")({
  component: AdminProductos,
});

function AdminProductos() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [mappingProduct, setMappingProduct] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [recipeProduct, setRecipeProduct] = useState<{
    id: string;
    modifierGroups: ModifierGroupData[];
    name: string;
  } | null>(null);
  const [historyProduct, setHistoryProduct] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [priceChangeReason, setPriceChangeReason] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [originalPrice, setOriginalPrice] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormData>(EMPTY_PRODUCT_FORM);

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
    trpc.products.list.queryOptions(
      { onlyAvailable: false },
      { refetchInterval: 5000 }
    )
  );
  const categoriesQuery = useQuery(trpc.categories.list.queryOptions());

  const products = productsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];

  const invalidateProducts = () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.products.list.queryKey(),
    });
    void queryClient.invalidateQueries({
      queryKey: trpc.products.priceHistory.queryKey(),
    });
  };

  const createProduct = useMutation(
    trpc.products.create.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
        setDialogOpen(false);
        setForm(EMPTY_PRODUCT_FORM);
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
        setForm(EMPTY_PRODUCT_FORM);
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

  const setInventoryPolicy = useMutation(
    trpc.inventory.setInventoryPolicy.mutationOptions({
      onSuccess: () => {
        invalidateProducts();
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
    setOriginalPrice(null);
    setPriceChangeReason("");
    setForm(EMPTY_PRODUCT_FORM);
    setDialogOpen(true);
  };

  const handleOpenEdit = (product: {
    categoryId: string;
    description: string | null;
    fulfillmentMode: "kitchen_required" | "ready_to_serve";
    id: string;
    image: string | null;
    inventoryPolicy?: "legacy" | "untracked" | "direct_stock" | "recipe";
    lowStockThreshold: number | null;
    name: string;
    price: number;
    stockCount: number | null;
  }) => {
    setEditingId(product.id);
    setOriginalPrice(product.price);
    setPriceChangeReason("");
    setForm(toProductFormData(product));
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
    const policy = products.find(
      (product) => product.id === productId
    )?.inventoryPolicy;
    if (
      policy === "direct_stock" ||
      policy === "recipe" ||
      policy === "untracked"
    ) {
      return;
    }
    const stockCountVal = form.stockCount.trim();
    if (stockCountVal === "") {
      return;
    }
    const stockCount = Math.trunc(Number(stockCountVal));
    const lowStockThreshold = form.lowStockThreshold.trim()
      ? Math.trunc(Number(form.lowStockThreshold))
      : undefined;
    if (!Number.isNaN(stockCount) && stockCount >= 0) {
      updateStock.mutate({ id: productId, stockCount, lowStockThreshold });
    }
  };

  const handleSubmit = (e: React.SubmitEvent) => {
    e.preventDefault();
    const priceInCents = Math.round(Number(form.price) * 100);
    if (Number.isNaN(priceInCents) || priceInCents <= 0) {
      toast.error("Ingrese un precio valido");
      return;
    }
    if (!form.categoryId) {
      toast.error("Seleccione una categoria");
      return;
    }
    const payload = buildProductMutationPayload(form);

    if (payload.price !== priceInCents) {
      toast.error("Ingrese un precio valido");
      return;
    }

    if (editingId) {
      if (payload.price !== originalPrice && !priceChangeReason.trim()) {
        toast.error("Indica el motivo del cambio de precio");
        return;
      }
      updateProduct.mutate({
        id: editingId,
        ...payload,
        reason: priceChangeReason.trim() || undefined,
      });
      if (
        form.inventoryPolicy === "untracked" ||
        form.inventoryPolicy === "recipe"
      ) {
        setInventoryPolicy.mutate({
          productId: editingId,
          policy: form.inventoryPolicy,
        });
      }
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
      minSelect: Math.trunc(Number(newGroupMinSelect)) || 0,
      maxSelect: Math.trunc(Number(newGroupMaxSelect)) || 1,
    });
  };

  const handleCreateModifier = (groupId: string) => {
    if (!newModifierName.trim()) {
      return;
    }
    const priceDelta = Math.round(Number(newModifierPrice || "0") * 100);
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

  const header = (
    <PageHeader
      actions={
        <Button onClick={handleOpenCreate}>
          <Plus aria-hidden="true" data-icon="inline-start" />
          Nuevo producto
        </Button>
      }
      description="Catálogo, precios, inventario y disponibilidad."
      title="Productos"
    />
  );

  if (productsQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={6} />
      </Page>
    );
  }

  if (productsQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar los productos.
        </p>
      </Page>
    );
  }

  const currentProduct = modifierProductId
    ? products.find((p) => p.id === modifierProductId)
    : null;
  const modifierGroups = (currentProduct?.modifierGroups ??
    []) as ModifierGroupData[];
  const editingProduct = editingId
    ? products.find((product) => product.id === editingId)
    : undefined;

  const rowActions: ProductRowActions<Product> = {
    onHistory: setHistoryProduct,
    onModifiers: handleOpenModifiers,
    onRecipe: (product) =>
      setRecipeProduct({
        id: product.id,
        name: product.name,
        modifierGroups: product.modifierGroups ?? [],
      }),
    onStockMapping: setMappingProduct,
    onToggleAvailability: (product) =>
      toggleAvailability.mutate({ id: product.id }),
    togglePending: toggleAvailability.isPending,
  };
  // From the edit dialog, another product dialog replaces the form
  const leaveForm =
    (open: (product: Product) => void) => (product: Product) => {
      setDialogOpen(false);
      open(product);
    };
  const dialogActions: ProductRowActions<Product> = {
    ...rowActions,
    onHistory: leaveForm(rowActions.onHistory),
    onModifiers: leaveForm(rowActions.onModifiers),
    onRecipe: leaveForm(rowActions.onRecipe),
    onStockMapping: leaveForm(rowActions.onStockMapping),
  };

  return (
    <Page>
      {header}

      <ProductsDataList
        actions={rowActions}
        categories={categories}
        onEdit={handleOpenEdit}
        products={products}
      />

      {mappingProduct ? (
        <StockMappingDialog
          onClose={() => setMappingProduct(null)}
          product={mappingProduct}
        />
      ) : null}
      {recipeProduct ? (
        <RecipeDialog
          onClose={() => setRecipeProduct(null)}
          product={recipeProduct}
        />
      ) : null}
      {historyProduct ? (
        <PriceHistoryDialog
          onClose={() => setHistoryProduct(null)}
          product={historyProduct}
        />
      ) : null}

      <ProductFormDialog
        actions={
          editingProduct ? (
            <ProductActionsMenu
              actions={dialogActions}
              className="w-full sm:mr-auto sm:w-auto"
              product={editingProduct}
            />
          ) : undefined
        }
        categories={categories}
        editingId={editingId}
        form={form}
        isPending={createProduct.isPending || updateProduct.isPending}
        onOpenChange={setDialogOpen}
        onPriceChangeReason={setPriceChangeReason}
        onSetForm={setForm}
        onSubmit={handleSubmit}
        open={dialogOpen}
        priceChanged={
          editingId !== null &&
          Math.round(Number(form.price) * 100) !== originalPrice
        }
        priceChangeReason={priceChangeReason}
        sharedStock={editingProduct?.inventoryPolicy === "direct_stock"}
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
    </Page>
  );
}
