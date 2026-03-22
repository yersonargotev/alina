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
import { Separator } from "@pan-de-yuca/ui/components/separator";
import { CardGridSkeleton } from "@pan-de-yuca/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  Package,
  Pencil,
  Plus,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from "lucide-react";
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
  lowStockThreshold: string;
  name: string;
  price: string;
  stockCount: string;
}

const EMPTY_FORM: ProductFormData = {
  name: "",
  price: "",
  categoryId: "",
  description: "",
  image: "",
  stockCount: "",
  lowStockThreshold: "",
};

interface ModifierData {
  id: string;
  isAvailable: boolean;
  name: string;
  priceDelta: number;
  sortOrder: number;
}

interface ModifierGroupData {
  id: string;
  isActive: boolean;
  maxSelect: number;
  minSelect: number;
  modifiers: ModifierData[];
  name: string;
  sortOrder: number;
}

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

  // Modifier group mutations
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

  // Modifier mutations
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

  const isPending = createProduct.isPending || updateProduct.isPending;

  if (productsQuery.isLoading) {
    return <CardGridSkeleton cards={6} />;
  }

  const currentProduct = modifierProductId
    ? products.find((p) => p.id === modifierProductId)
    : null;
  const modifierGroups = (currentProduct?.modifierGroups ??
    []) as ModifierGroupData[];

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

      {/* Product create/edit dialog */}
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
                  setForm((f) => ({ ...f, stockCount: e.target.value }))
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
                  setForm((f) => ({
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

      {/* Modifier management dialog */}
      <ResponsiveDialog
        description="Administre los grupos de modificadores y sus opciones."
        onOpenChange={setModifierDialogOpen}
        open={modifierDialogOpen}
        title={`Modificadores — ${modifierProductName}`}
      >
        <div className="grid gap-3">
          {/* Existing modifier groups */}
          {modifierGroups.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground text-sm">
              No hay grupos de modificadores
            </p>
          ) : (
            modifierGroups.map((group) => (
              <ModifierGroupCard
                addingModifierToGroup={addingModifierToGroup}
                createModifier={createModifier}
                deleteModifier={deleteModifier}
                deleteModifierGroup={deleteModifierGroup}
                expanded={expandedGroups.has(group.id)}
                group={group}
                key={group.id}
                newModifierName={newModifierName}
                newModifierPrice={newModifierPrice}
                onCreateModifier={handleCreateModifier}
                onSetAddingModifierToGroup={setAddingModifierToGroup}
                onSetNewModifierName={setNewModifierName}
                onSetNewModifierPrice={setNewModifierPrice}
                onToggleExpanded={() => toggleGroupExpanded(group.id)}
              />
            ))
          )}

          {/* Add new group form */}
          <Separator />
          <p className="font-medium text-sm">Agregar grupo</p>
          <div className="grid gap-2">
            <Input
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Nombre del grupo (ej: Tamano)"
              value={newGroupName}
            />
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1">
                <Label className="text-xs" htmlFor="new-group-min">
                  Min. seleccion
                </Label>
                <Input
                  id="new-group-min"
                  min="0"
                  onChange={(e) => setNewGroupMinSelect(e.target.value)}
                  type="number"
                  value={newGroupMinSelect}
                />
              </div>
              <div className="grid gap-1">
                <Label className="text-xs" htmlFor="new-group-max">
                  Max. seleccion
                </Label>
                <Input
                  id="new-group-max"
                  min="1"
                  onChange={(e) => setNewGroupMaxSelect(e.target.value)}
                  type="number"
                  value={newGroupMaxSelect}
                />
              </div>
            </div>
            <Button
              disabled={!newGroupName.trim() || createModifierGroup.isPending}
              onClick={handleCreateGroup}
              size="sm"
            >
              <Plus aria-hidden="true" className="mr-1 size-3" />
              Agregar grupo
            </Button>
          </div>
        </div>
      </ResponsiveDialog>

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

/**
 * Product card with stock badge, modifier count, and action buttons.
 */
function ProductCard({
  product,
  categoryName,
  onEdit,
  onModifiers,
  onToggleAvailability,
  togglePending,
}: {
  categoryName: string;
  onEdit: () => void;
  onModifiers: () => void;
  onToggleAvailability: () => void;
  product: {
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
          <div className="flex gap-1">
            {product.stockCount === null ? null : (
              <Badge variant={stockVariant}>Stock: {product.stockCount}</Badge>
            )}
            <Badge variant={product.isAvailable ? "default" : "destructive"}>
              {product.isAvailable ? "Disponible" : "No disponible"}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="mb-3 flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{categoryName}</span>
          <span className="font-bold">${formatPrice(product.price)}</span>
        </div>

        {modGroupCount > 0 ? (
          <p className="mb-2 text-muted-foreground text-xs">
            {modGroupCount} grupo(s) de modificadores
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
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

/**
 * Displays a modifier group with its modifiers, and controls to add/delete.
 */
function ModifierGroupCard({
  group,
  expanded,
  onToggleExpanded,
  deleteModifierGroup,
  addingModifierToGroup,
  onSetAddingModifierToGroup,
  newModifierName,
  newModifierPrice,
  onSetNewModifierName,
  onSetNewModifierPrice,
  onCreateModifier,
  createModifier,
  deleteModifier,
}: {
  addingModifierToGroup: string | null;
  createModifier: { isPending: boolean };
  deleteModifier: {
    isPending: boolean;
    mutate: (input: { id: string }) => void;
  };
  deleteModifierGroup: {
    isPending: boolean;
    mutate: (input: { id: string }) => void;
  };
  expanded: boolean;
  group: ModifierGroupData;
  newModifierName: string;
  newModifierPrice: string;
  onCreateModifier: (groupId: string) => void;
  onSetAddingModifierToGroup: (groupId: string | null) => void;
  onSetNewModifierName: (name: string) => void;
  onSetNewModifierPrice: (price: string) => void;
  onToggleExpanded: () => void;
}) {
  const constraintLabel =
    group.minSelect > 0
      ? `Requerido (${group.minSelect}-${group.maxSelect})`
      : `Opcional (max ${group.maxSelect})`;

  return (
    <div className="rounded-sm border">
      <button
        className="flex w-full items-center justify-between px-3 py-2 text-left"
        onClick={onToggleExpanded}
        type="button"
      >
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown aria-hidden="true" className="size-4" />
          ) : (
            <ChevronRight aria-hidden="true" className="size-4" />
          )}
          <span className="font-medium text-sm">{group.name}</span>
          <Badge variant="secondary">{constraintLabel}</Badge>
        </div>
        <div className="flex items-center gap-1">
          <Badge variant="outline">{group.modifiers.length} opcion(es)</Badge>
          <Button
            className="size-8"
            disabled={deleteModifierGroup.isPending}
            onClick={(e) => {
              e.stopPropagation();
              deleteModifierGroup.mutate({ id: group.id });
            }}
            size="sm"
            variant="ghost"
          >
            <Trash2 aria-hidden="true" className="size-3 text-destructive" />
          </Button>
        </div>
      </button>

      {expanded ? (
        <div className="border-t px-3 py-2">
          {group.modifiers.length === 0 ? (
            <p className="py-2 text-center text-muted-foreground text-xs">
              Sin opciones
            </p>
          ) : (
            <ul className="space-y-1">
              {group.modifiers.map((mod) => (
                <li
                  className="flex items-center justify-between py-1 text-sm"
                  key={mod.id}
                >
                  <div className="flex items-center gap-2">
                    <span>{mod.name}</span>
                    {mod.priceDelta === 0 ? null : (
                      <Badge variant="secondary">
                        +${formatPrice(mod.priceDelta)}
                      </Badge>
                    )}
                    {mod.isAvailable ? null : (
                      <Badge variant="destructive">No disponible</Badge>
                    )}
                  </div>
                  <Button
                    className="size-7"
                    disabled={deleteModifier.isPending}
                    onClick={() => deleteModifier.mutate({ id: mod.id })}
                    size="sm"
                    variant="ghost"
                  >
                    <Trash2
                      aria-hidden="true"
                      className="size-3 text-destructive"
                    />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <Separator className="my-2" />

          {addingModifierToGroup === group.id ? (
            <div className="grid gap-2">
              <Input
                onChange={(e) => onSetNewModifierName(e.target.value)}
                placeholder="Nombre (ej: Grande)"
                value={newModifierName}
              />
              <Input
                min="0"
                onChange={(e) => onSetNewModifierPrice(e.target.value)}
                placeholder="Precio extra (USD)"
                step="0.01"
                type="number"
                value={newModifierPrice}
              />
              <div className="flex gap-2">
                <Button
                  disabled={!newModifierName.trim() || createModifier.isPending}
                  onClick={() => onCreateModifier(group.id)}
                  size="sm"
                >
                  Agregar
                </Button>
                <Button
                  onClick={() => {
                    onSetAddingModifierToGroup(null);
                    onSetNewModifierName("");
                    onSetNewModifierPrice("0");
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button
              onClick={() => {
                onSetAddingModifierToGroup(group.id);
                onSetNewModifierName("");
                onSetNewModifierPrice("0");
              }}
              size="sm"
              variant="outline"
            >
              <Plus aria-hidden="true" className="mr-1 size-3" />
              Agregar opcion
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
