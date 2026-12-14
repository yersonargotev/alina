import { useRealtimeTopic } from "@alina/realtime";
import { Button, buttonVariants } from "@alina/ui/components/button";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ModifierPickerSheet } from "@alina/ui/components/pos/modifier-picker-sheet";
import type { ModifierSelection } from "@alina/ui/components/pos/modifier-picker-sheet";
import { OrderCard } from "@alina/ui/components/pos/order-card";
import type { OrderData, UserRole } from "@alina/ui/components/pos/order-card";
import { ProductSelector } from "@alina/ui/components/pos/product-selector";
import type {
  ProductData,
  SelectedItem,
} from "@alina/ui/components/pos/product-selector";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@alina/ui/components/sheet";
import { TableDetailSkeleton } from "@alina/ui/components/skeletons/table-detail-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ClipboardList, Plus, ShoppingCart } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { OrderReservationsDialog } from "@/components/inventory/order-reservations-dialog";
import { createOptimisticHandlers } from "@/utils/optimistic";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

export const Route = createFileRoute("/mesera/mesa/$tableId")({
  component: MesaView,
});

const MESERA_ROLE: UserRole = "mesera";

const describeOrders = (count: number) => {
  if (count === 0) {
    return "Sin pedidos activos";
  }
  return count === 1 ? "1 pedido activo" : `${count} pedidos activos`;
};

/** A modified order line item with modifier selections. */
interface OrderLineItem {
  key: string;
  modifiers: ModifierSelection[];
  productId: string;
  quantity: number;
}

function MesaView() {
  const { tableId } = Route.useParams();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const delivery = useOperationId();

  // Sheet state for adding items to an existing order
  const [reservationOrder, setReservationOrder] = useState<OrderData | null>(
    null
  );
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [simpleItems, setSimpleItems] = useState<SelectedItem[]>([]);
  const [modifiedItems, setModifiedItems] = useState<OrderLineItem[]>([]);
  const [pickerProduct, setPickerProduct] = useState<ProductData | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const ordersQuery = useQuery(
    trpc.orders.getByTable.queryOptions({ tableId })
  );

  // Realtime: refresh when orders or items change for this table
  useRealtimeTopic("order", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    });
  });

  useRealtimeTopic("order_item", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    });
  });

  const deliverOptimistic = createOptimisticHandlers<
    OrderData[],
    { orderId: string }
  >({
    queryClient,
    queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    updater: (orders, { orderId }) =>
      orders.map((o) => (o.id === orderId ? { ...o, status: "delivered" } : o)),
  });

  const markDelivered = useMutation(
    trpc.orders.markDelivered.mutationOptions({
      ...deliverOptimistic,
      onSuccess: (_data, variables) => {
        delivery.reset(variables.operationId);
        toast.success("Pedido marcado como entregado");
      },
      onError: (err, vars, ctx) => {
        deliverOptimistic.onError(err, vars, ctx);
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const cancelOptimistic = createOptimisticHandlers<
    OrderData[],
    { orderId: string }
  >({
    queryClient,
    queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    updater: (orders, { orderId }) => orders.filter((o) => o.id !== orderId),
  });

  const cancelOrder = useMutation(
    trpc.orders.cancel.mutationOptions({
      ...cancelOptimistic,
      onSuccess: () => {
        toast.success("Pedido cancelado");
      },
      onError: (err, vars, ctx) => {
        cancelOptimistic.onError(err, vars, ctx);
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  // Queries for product selector sheet
  const categoriesQuery = useQuery(trpc.categories.list.queryOptions());
  const productsQuery = useQuery(
    trpc.products.list.queryOptions(
      { onlyAvailable: true },
      { refetchInterval: 5000 }
    )
  );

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

  const addItems = useMutation(
    trpc.orders.addItems.mutationOptions({
      onSuccess: () => {
        submission.reset();
        void queryClient.invalidateQueries({
          queryKey: trpc.orders.getByTable.queryKey({ tableId }),
        });
        setEditingOrderId(null);
        setSimpleItems([]);
        setModifiedItems([]);
        toast.success("Ítems agregados al pedido");
      },
      onError: (err) => {
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const removeItem = useMutation(
    trpc.orders.removeItem.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.orders.getByTable.queryKey({ tableId }),
        });
        toast.success("Ítem eliminado del pedido");
      },
      onError: (err) => {
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const markItemsDelivered = useMutation(
    trpc.orders.markItemsDelivered.mutationOptions({
      onSuccess: (_data, variables) => {
        delivery.reset(variables.operationId);
        void queryClient.invalidateQueries({
          queryKey: trpc.orders.getByTable.queryKey({ tableId }),
        });
        toast.success("Ítem(s) marcado(s) como entregado(s)");
      },
      onError: (err) => {
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const unmarkItemsDelivered = useMutation(
    trpc.orders.unmarkItemsDelivered.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.orders.getByTable.queryKey({ tableId }),
        });
        toast.success("Entrega revertida");
      },
      onError: (err) => {
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const handleAction = (action: string, orderId: string) => {
    if (action === "markDelivered") {
      markDelivered.mutate(delivery.withId({ orderId }));
    } else if (action === "cancel") {
      const target = orders.find((order) => order.id === orderId);
      if (target?.items.some((item) => item.preparationStatus === "ready")) {
        setReservationOrder(target);
        return;
      }
      cancelOrder.mutate({ orderId });
    } else if (action === "addItems") {
      setSimpleItems([]);
      setModifiedItems([]);
      setEditingOrderId(orderId);
    }
  };

  const handleItemAction = (
    action: string,
    itemId: string,
    orderId: string
  ) => {
    if (action === "removeItem") {
      removeItem.mutate({ orderItemId: itemId });
    } else if (action === "markItemDelivered") {
      markItemsDelivered.mutate(
        delivery.withId({ orderId, itemIds: [itemId] })
      );
    } else if (action === "unmarkItemDelivered") {
      unmarkItemsDelivered.mutate({ orderId, itemIds: [itemId] });
    }
  };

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

  const handleModifierProduct = useCallback((product: ProductData) => {
    setPickerProduct(product);
    setPickerOpen(true);
  }, []);

  const handleModifierConfirm = useCallback(
    (selections: ModifierSelection[]) => {
      if (!pickerProduct) {
        return;
      }
      setModifiedItems((prev) => [
        ...prev,
        {
          key: `${pickerProduct.id}-${Date.now()}`,
          productId: pickerProduct.id,
          quantity: 1,
          modifiers: selections,
        },
      ]);
      setPickerProduct(null);
    },
    [pickerProduct]
  );

  const handleConfirmAddItems = () => {
    if (!editingOrderId) {
      return;
    }
    const allItems = [
      ...simpleItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
      ...modifiedItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        modifiers: item.modifiers.map((m) => ({ modifierId: m.modifierId })),
      })),
    ];
    if (allItems.length === 0) {
      toast.error("Agregue al menos un producto");
      return;
    }
    const payload = { orderId: editingOrderId, items: allItems };
    addItems.mutate({
      ...payload,
      operationId: submission.forPayload(payload),
    });
  };

  const totalSelectedItems =
    simpleItems.reduce((sum, item) => sum + item.quantity, 0) +
    modifiedItems.length;

  const orders = ordersQuery.data ?? [];
  const tableInfo = orders[0]?.table;
  const tableLabel = tableInfo
    ? (tableInfo.label ?? `Mesa ${tableInfo.number}`)
    : "Mesa";

  const header = (
    <PageHeader
      actions={
        <Link
          className={buttonVariants()}
          search={{ tableId }}
          to="/mesera/nuevo-pedido"
        >
          <Plus aria-hidden="true" />
          Nuevo pedido
        </Link>
      }
      description={describeOrders(orders.length)}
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
      title={tableLabel}
    />
  );

  if (ordersQuery.isLoading) {
    return (
      <Page>
        {header}
        {/* The skeleton's own header row duplicates PageHeader */}
        <TableDetailSkeleton className="p-0 md:p-0 [&>div:first-child]:hidden" />
      </Page>
    );
  }

  return (
    <Page>
      {header}

      {orders.length === 0 ? (
        <div className="bg-card ring-border rounded-surface p-10 text-center shadow-sm ring-1">
          <ClipboardList
            aria-hidden="true"
            className="text-muted-foreground mx-auto mb-3 size-10"
          />
          <p className="text-sm font-medium">
            No hay pedidos activos para esta mesa
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            Crea un pedido para empezar a atenderla.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {orders.map((orderData) => (
            <div className="flex flex-col gap-2" key={orderData.id}>
              <OrderCard
                onAction={handleAction}
                onItemAction={handleItemAction}
                order={orderData}
                role={MESERA_ROLE}
              />
              <Button
                onClick={() => setReservationOrder(orderData)}
                variant="outline"
              >
                Reservas y lotes
              </Button>
            </div>
          ))}
        </div>
      )}

      {reservationOrder ? (
        <OrderReservationsDialog
          onClose={() => setReservationOrder(null)}
          order={reservationOrder}
        />
      ) : null}
      <Sheet
        onOpenChange={(open) => {
          if (!open) {
            setEditingOrderId(null);
            setSimpleItems([]);
            setModifiedItems([]);
          }
        }}
        open={editingOrderId !== null}
      >
        <SheetContent className="flex flex-col overflow-hidden" side="bottom">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <ShoppingCart aria-hidden="true" className="size-5" />
              Agregar ítems al pedido
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-auto py-4">
            <ProductSelector
              categories={categoriesWithProducts}
              onModifierProduct={handleModifierProduct}
              onProductSelect={handleProductSelect}
              selectedItems={simpleItems}
            />
          </div>
          <div className="border-t pt-4">
            <Button
              className="w-full"
              disabled={totalSelectedItems === 0 || addItems.isPending}
              onClick={handleConfirmAddItems}
              size="lg"
            >
              {addItems.isPending
                ? "Agregando..."
                : `Agregar ${totalSelectedItems > 0 ? totalSelectedItems : ""} ítem${totalSelectedItems === 1 ? "" : "s"}`}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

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
