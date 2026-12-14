import { useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import { ToneBadge } from "@alina/ui/components/data-list";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ModifierPickerSheet } from "@alina/ui/components/pos/modifier-picker-sheet";
import type { ModifierSelection } from "@alina/ui/components/pos/modifier-picker-sheet";
import { ProductSelector } from "@alina/ui/components/pos/product-selector";
import type {
  ProductData,
  SelectedItem,
} from "@alina/ui/components/pos/product-selector";
import { TableGrid } from "@alina/ui/components/pos/table-grid";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@alina/ui/components/sheet";
import { OrderFormSkeleton } from "@alina/ui/components/skeletons/order-form-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ShoppingCart, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

interface NuevoPedidoSearch {
  tableId?: string;
}

export const Route = createFileRoute("/mesera/nuevo-pedido")({
  component: NuevoPedido,
  // The summary bar pins to the bottom on mobile; the shell lifts its nav pill
  staticData: { mobileBottomBar: true },
  validateSearch: (search: Record<string, unknown>): NuevoPedidoSearch => ({
    tableId: typeof search.tableId === "string" ? search.tableId : undefined,
  }),
});

/** An order line item, potentially with modifier selections. */
interface OrderLineItem {
  /** Unique key for React rendering (productId for simple, generated for modified) */
  key: string;
  modifiers: ModifierSelection[];
  productId: string;
  quantity: number;
}

function NuevoPedido() {
  const { tableId: initialTableId } = Route.useSearch();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const submission = useOperationId();

  const [selectedTableId, setSelectedTableId] = useState<string | undefined>(
    initialTableId
  );
  /** Items without modifiers use SelectedItem (productId+quantity).
   *  Items with modifiers are tracked in orderLineItems. */
  const [simpleItems, setSimpleItems] = useState<SelectedItem[]>([]);
  const [modifiedItems, setModifiedItems] = useState<OrderLineItem[]>([]);
  const [orderNotes, setOrderNotes] = useState("");

  // Modifier picker state
  const [pickerProduct, setPickerProduct] = useState<ProductData | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Fetch tables
  const tablesQuery = useQuery(trpc.tables.getWithActiveOrders.queryOptions());

  // Fetch categories with products
  const categoriesQuery = useQuery(trpc.categories.list.queryOptions());
  const productsQuery = useQuery(
    trpc.products.list.queryOptions(
      { onlyAvailable: true },
      { refetchInterval: 5000 }
    )
  );

  // Realtime: refresh products availability
  useRealtimeTopic("product", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.products.list.queryKey(),
    });
  });

  // Build categories with products for ProductSelector
  const categoriesWithProducts = useMemo(() => {
    const categories = categoriesQuery.data ?? [];
    const products = productsQuery.data ?? [];

    return categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      color: cat.color,
      products: products
        .filter((p) => p.categoryId === cat.id)
        .map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          image: p.image,
          isAvailable: p.isAvailable,
          stockCount: p.stockCount,
          availableUnits: p.availableUnits,
          inventoryPolicy: p.inventoryPolicy,
          recipeStatus: p.recipeStatus,
          lowStockThreshold: p.lowStockThreshold,
          modifierGroups: (p.modifierGroups ?? [])
            .filter((g) => g.isActive)
            .map((g) => ({
              id: g.id,
              name: g.name,
              minSelect: g.minSelect,
              maxSelect: g.maxSelect,
              modifiers: g.modifiers.map((m) => ({
                id: m.id,
                name: m.name,
                priceDelta: m.priceDelta,
                isAvailable: m.isAvailable,
              })),
            })),
        })),
    }));
  }, [categoriesQuery.data, productsQuery.data]);

  // Product map for looking up names and prices
  const productMap = useMemo(() => {
    const products = productsQuery.data ?? [];
    return new Map(
      products.map((p) => [
        p.id,
        {
          ...p,
          fulfillmentMode: (p as { fulfillmentMode?: string }).fulfillmentMode,
        },
      ])
    );
  }, [productsQuery.data]);

  // Tables data for TableGrid
  const tables = useMemo(
    () =>
      tablesQuery.data?.map((table) => ({
        id: table.id,
        number: table.number,
        label: table.label,
        capacity: table.capacity,
        activeOrders: table.orders.length,
      })) ?? [],
    [tablesQuery.data]
  );

  // Simple product select (no modifiers)
  const handleProductSelect = useCallback(
    (productId: string, quantity: number) => {
      setSimpleItems((prev) => {
        if (quantity <= 0) {
          return prev.filter((item) => item.productId !== productId);
        }

        const existing = prev.find((item) => item.productId === productId);
        if (existing) {
          return prev.map((item) =>
            item.productId === productId ? { ...item, quantity } : item
          );
        }

        return [...prev, { productId, quantity }];
      });
    },
    []
  );

  // Open modifier picker for a product
  const handleModifierProduct = useCallback((product: ProductData) => {
    setPickerProduct(product);
    setPickerOpen(true);
  }, []);

  // Handle modifier picker confirm
  const handleModifierConfirm = useCallback(
    (selections: ModifierSelection[]) => {
      if (!pickerProduct) {
        return;
      }

      const lineItem: OrderLineItem = {
        key: `${pickerProduct.id}-${Date.now()}`,
        productId: pickerProduct.id,
        quantity: 1,
        modifiers: selections,
      };

      setModifiedItems((prev) => [...prev, lineItem]);
      setPickerProduct(null);
    },
    [pickerProduct]
  );

  // Remove a modified item
  const handleRemoveModifiedItem = useCallback((key: string) => {
    setModifiedItems((prev) => prev.filter((item) => item.key !== key));
  }, []);

  // Compute total including modifier deltas
  const totalAmount = useMemo(() => {
    let total = 0;

    // Simple items (no modifiers)
    for (const item of simpleItems) {
      const product = productMap.get(item.productId);
      if (product) {
        total += product.price * item.quantity;
      }
    }

    // Modified items
    for (const item of modifiedItems) {
      const product = productMap.get(item.productId);
      if (product) {
        let unitPrice = product.price;
        for (const mod of item.modifiers) {
          unitPrice += mod.priceDelta;
        }
        total += unitPrice * item.quantity;
      }
    }

    return total;
  }, [simpleItems, modifiedItems, productMap]);

  const allItems = [...simpleItems, ...modifiedItems];

  const createOrder = useMutation(
    trpc.orders.create.mutationOptions({
      onSuccess: (data) => {
        submission.reset();
        toast.success("Pedido creado exitosamente");
        void queryClient.invalidateQueries({
          queryKey: trpc.orders.getByTable.queryKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.tables.getWithActiveOrders.queryKey(),
        });
        if (!data.tableId) {
          return;
        }
        void navigate({
          to: "/mesera/mesa/$tableId",
          params: { tableId: data.tableId },
        });
      },
      onError: (error) => {
        toast.error(`Error al crear pedido: ${error.message}`);
      },
    })
  );

  const handleCreateOrder = () => {
    if (!selectedTableId) {
      toast.error("Seleccione una mesa");
      return;
    }

    if (allItems.length === 0) {
      toast.error("Agregue al menos un producto");
      return;
    }

    const items = [
      // Simple items (no modifiers)
      ...simpleItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
      // Modified items (with modifiers)
      ...modifiedItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        modifiers: item.modifiers.map((m) => ({ modifierId: m.modifierId })),
      })),
    ];

    const payload = {
      tableId: selectedTableId,
      items,
      notes: orderNotes || undefined,
    };
    createOrder.mutate({
      ...payload,
      operationId: submission.forPayload(payload),
    });
  };

  const isLoading =
    tablesQuery.isLoading ||
    categoriesQuery.isLoading ||
    productsQuery.isLoading;

  const [showSummary, setShowSummary] = useState(false);

  const itemCount =
    simpleItems.reduce((sum, item) => sum + item.quantity, 0) +
    modifiedItems.reduce((sum, item) => sum + item.quantity, 0);

  const selectedTable = tables.find((t) => t.id === selectedTableId);
  const selectedTableName = selectedTable
    ? (selectedTable.label ?? `Mesa ${selectedTable.number}`)
    : undefined;

  const header = (
    <PageHeader
      actions={
        selectedTableId ? (
          <Button
            onClick={() => setSelectedTableId(undefined)}
            variant="outline"
          >
            Cambiar mesa
          </Button>
        ) : null
      }
      description={
        selectedTableId
          ? `Mesa: ${selectedTableName ?? "sin nombre"}`
          : "Elige la mesa y agrega los productos."
      }
      eyebrow={
        <Link
          aria-label="Volver a mesas"
          className="hover:text-foreground rounded-control -ml-1 inline-flex min-h-11 items-center gap-1 px-1 font-medium"
          to="/mesera"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Mesas
        </Link>
      }
      title="Nuevo pedido"
    />
  );

  if (isLoading) {
    return (
      <Page>
        {header}
        {/* The skeleton's own header row duplicates PageHeader */}
        <OrderFormSkeleton className="p-0 md:p-0 [&>div:first-child]:hidden" />
      </Page>
    );
  }

  const orderSummaryContent = (
    <>
      {allItems.length === 0 ? (
        <p className="text-muted-foreground py-4 text-center text-sm">
          Agregue productos al pedido
        </p>
      ) : (
        <ul className="divide-border divide-y">
          {/* Simple items */}
          {simpleItems.map((item) => {
            const product = productMap.get(item.productId);
            if (!product) {
              return null;
            }

            return (
              <li
                className="flex items-center justify-between gap-2 py-1 text-sm"
                key={item.productId}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-muted-foreground font-medium tabular-nums">
                    {item.quantity}x
                  </span>
                  <span className="min-w-0">{product.name}</span>
                  {product.fulfillmentMode === "ready_to_serve" && (
                    <ToneBadge tone="success">Listo</ToneBadge>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-muted-foreground whitespace-nowrap tabular-nums">
                    ${formatPrice(product.price * item.quantity)}
                  </span>
                  <Button
                    aria-label={`Quitar ${product.name}`}
                    onClick={() => handleProductSelect(item.productId, 0)}
                    size="icon"
                    variant="ghost"
                  >
                    <Trash2 aria-hidden="true" className="text-destructive" />
                  </Button>
                </div>
              </li>
            );
          })}

          {/* Modified items */}
          {modifiedItems.map((item) => {
            const product = productMap.get(item.productId);
            if (!product) {
              return null;
            }

            let unitPrice = product.price;
            for (const mod of item.modifiers) {
              unitPrice += mod.priceDelta;
            }

            return (
              <li className="py-1 text-sm" key={item.key}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-muted-foreground font-medium tabular-nums">
                      {item.quantity}x
                    </span>
                    <span className="min-w-0">{product.name}</span>
                    {product.fulfillmentMode === "ready_to_serve" && (
                      <ToneBadge tone="success">Listo</ToneBadge>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-muted-foreground whitespace-nowrap tabular-nums">
                      ${formatPrice(unitPrice * item.quantity)}
                    </span>
                    <Button
                      aria-label={`Quitar ${product.name} personalizado`}
                      onClick={() => handleRemoveModifiedItem(item.key)}
                      size="icon"
                      variant="ghost"
                    >
                      <Trash2 aria-hidden="true" className="text-destructive" />
                    </Button>
                  </div>
                </div>
                {item.modifiers.length > 0 && (
                  <div className="mb-2 ml-7 flex flex-wrap gap-1">
                    {item.modifiers.map((mod) => (
                      <span
                        className="bg-muted text-muted-foreground rounded-control px-2 py-0.5 text-xs"
                        key={mod.modifierId}
                      >
                        {mod.name}
                        {mod.priceDelta > 0 &&
                          ` +$${formatPrice(mod.priceDelta)}`}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {allItems.length > 0 && (
        <div className="border-border mt-2 flex justify-between border-t pt-3 text-base font-semibold">
          <span>Total</span>
          <span className="whitespace-nowrap tabular-nums">
            ${formatPrice(totalAmount)}
          </span>
        </div>
      )}

      {/* Order notes */}
      <div className="mt-4">
        <label
          className="mb-1.5 block text-sm font-medium"
          htmlFor="order-notes"
        >
          Notas (opcional)
        </label>
        <textarea
          className="border-input bg-card placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-24 w-full resize-none rounded-2xl border px-4 py-3 text-base outline-none focus-visible:ring-2 md:text-sm"
          id="order-notes"
          onChange={(e) => setOrderNotes(e.target.value)}
          placeholder="Instrucciones especiales…"
          value={orderNotes}
        />
      </div>

      <Button
        className="mt-4 w-full"
        disabled={allItems.length === 0 || createOrder.isPending}
        onClick={handleCreateOrder}
        size="lg"
      >
        {createOrder.isPending ? "Creando..." : "Crear pedido"}
      </Button>
    </>
  );

  return (
    // Room under the content for the mobile summary bar and the lifted nav pill
    <Page className="pb-24 md:pb-8">
      {header}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {selectedTableId ? (
          <section aria-labelledby="products-heading">
            <h2 className="mb-3 text-lg font-semibold" id="products-heading">
              Seleccionar productos
            </h2>
            <ProductSelector
              categories={categoriesWithProducts}
              onModifierProduct={handleModifierProduct}
              onProductSelect={handleProductSelect}
              selectedItems={simpleItems}
            />
          </section>
        ) : (
          <section aria-labelledby="table-heading" className="lg:col-span-2">
            <h2 className="mb-3 text-lg font-semibold" id="table-heading">
              Seleccionar mesa
            </h2>
            <TableGrid
              onTableSelect={setSelectedTableId}
              selectedTableId={selectedTableId}
              tables={tables}
            />
          </section>
        )}

        {/* Desktop: Order summary sidebar */}
        {selectedTableId && (
          <section
            aria-labelledby="summary-heading"
            className="bg-card ring-border rounded-surface shadow-surface sticky top-4 hidden h-fit p-5 ring-1 md:block"
          >
            <h2
              className="mb-3 flex items-center gap-2 text-lg font-semibold"
              id="summary-heading"
            >
              <ShoppingCart aria-hidden="true" className="size-5" />
              Resumen del pedido
            </h2>
            {orderSummaryContent}
          </section>
        )}
      </div>

      {/* Mobile: fixed bottom summary bar */}
      {selectedTableId && allItems.length > 0 && (
        <div className="bg-card border-border fixed inset-x-0 bottom-0 z-20 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
          <Button
            className="w-full justify-between"
            onClick={() => setShowSummary(true)}
            size="lg"
          >
            <span className="flex items-center gap-2">
              <ShoppingCart aria-hidden="true" />
              {itemCount} {itemCount === 1 ? "ítem" : "ítems"}
            </span>
            <span className="tabular-nums">${formatPrice(totalAmount)}</span>
          </Button>
        </div>
      )}

      {/* Mobile: bottom Sheet with full order summary */}
      <Sheet onOpenChange={setShowSummary} open={showSummary} side="bottom">
        <SheetContent className="max-h-[80vh] overflow-auto" side="bottom">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <ShoppingCart aria-hidden="true" className="size-5" />
              Resumen del pedido
            </SheetTitle>
          </SheetHeader>
          <div className="pb-[env(safe-area-inset-bottom)]">
            {orderSummaryContent}
          </div>
        </SheetContent>
      </Sheet>

      {/* Modifier picker sheet */}
      {pickerProduct && (
        <ModifierPickerSheet
          groups={pickerProduct.modifierGroups}
          onConfirm={handleModifierConfirm}
          onOpenChange={setPickerOpen}
          open={pickerOpen}
          product={{
            id: pickerProduct.id,
            name: pickerProduct.name,
            price: pickerProduct.price,
          }}
        />
      )}
    </Page>
  );
}
