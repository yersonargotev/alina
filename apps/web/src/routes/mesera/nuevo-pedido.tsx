import { useRealtimeTable } from "@pan-de-yuca/realtime";
import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import {
  ProductSelector,
  type SelectedItem,
} from "@pan-de-yuca/ui/components/pos/product-selector";
import { TableGrid } from "@pan-de-yuca/ui/components/pos/table-grid";
import { Separator } from "@pan-de-yuca/ui/components/separator";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ShoppingCart, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

interface NuevoPedidoSearch {
  tableId?: string;
}

export const Route = createFileRoute("/mesera/nuevo-pedido")({
  component: NuevoPedido,
  validateSearch: (search: Record<string, unknown>): NuevoPedidoSearch => ({
    tableId: typeof search.tableId === "string" ? search.tableId : undefined,
  }),
});

/**
 * Formats a price from cents to display format (e.g., 1550 -> "15.50").
 */
const formatPrice = (cents: number): string => (cents / 100).toFixed(2);

function NuevoPedido() {
  const { tableId: initialTableId } = Route.useSearch();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [selectedTableId, setSelectedTableId] = useState<string | undefined>(
    initialTableId
  );
  const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);
  const [orderNotes, setOrderNotes] = useState("");

  // Fetch tables
  const tablesQuery = useQuery(trpc.tables.getWithActiveOrders.queryOptions());

  // Fetch categories with products
  const categoriesQuery = useQuery(trpc.categories.list.queryOptions());
  const productsQuery = useQuery(
    trpc.products.list.queryOptions({ onlyAvailable: true })
  );

  // Realtime: refresh products availability
  useRealtimeTable({ table: "product" }, () => {
    queryClient.invalidateQueries({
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
        })),
    }));
  }, [categoriesQuery.data, productsQuery.data]);

  // Product map for looking up names and prices
  const productMap = useMemo(() => {
    const products = productsQuery.data ?? [];
    return new Map(products.map((p) => [p.id, p]));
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

  const handleProductSelect = useCallback(
    (productId: string, quantity: number) => {
      setSelectedItems((prev) => {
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

  const totalAmount = useMemo(() => {
    let total = 0;
    for (const item of selectedItems) {
      const product = productMap.get(item.productId);
      if (product) {
        total += product.price * item.quantity;
      }
    }
    return total;
  }, [selectedItems, productMap]);

  const createOrder = useMutation(
    trpc.orders.create.mutationOptions({
      onSuccess: (data) => {
        toast.success("Pedido creado exitosamente");
        queryClient.invalidateQueries({
          queryKey: trpc.orders.getByTable.queryKey(),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.tables.getWithActiveOrders.queryKey(),
        });
        navigate({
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

    if (selectedItems.length === 0) {
      toast.error("Agregue al menos un producto");
      return;
    }

    createOrder.mutate({
      tableId: selectedTableId,
      items: selectedItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
      notes: orderNotes || undefined,
    });
  };

  const isLoading =
    tablesQuery.isLoading ||
    categoriesQuery.isLoading ||
    productsQuery.isLoading;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-muted-foreground text-sm">Cargando...</p>
      </div>
    );
  }

  return (
    <div className="p-4">
      <div className="mb-4 flex items-center gap-2">
        <Button
          aria-label="Volver"
          onClick={() => navigate({ to: "/mesera" })}
          size="sm"
          variant="ghost"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
        </Button>
        <h1 className="font-bold text-xl">Nuevo Pedido</h1>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* Left: Table selection + Product selection */}
        <div className="space-y-6">
          {/* Table selection */}
          {selectedTableId ? (
            <div className="flex items-center gap-2">
              <span className="font-medium text-sm">
                Mesa:{" "}
                {tables.find((t) => t.id === selectedTableId)?.label ??
                  `Mesa ${tables.find((t) => t.id === selectedTableId)?.number}`}
              </span>
              <Button
                onClick={() => setSelectedTableId(undefined)}
                size="sm"
                variant="outline"
              >
                Cambiar
              </Button>
            </div>
          ) : (
            <div>
              <h2 className="mb-3 font-semibold text-lg">Seleccionar Mesa</h2>
              <TableGrid
                onTableSelect={setSelectedTableId}
                selectedTableId={selectedTableId}
                tables={tables}
              />
            </div>
          )}

          {/* Product selection */}
          {selectedTableId && (
            <div>
              <h2 className="mb-3 font-semibold text-lg">
                Seleccionar Productos
              </h2>
              <ProductSelector
                categories={categoriesWithProducts}
                onProductSelect={handleProductSelect}
                selectedItems={selectedItems}
              />
            </div>
          )}
        </div>

        {/* Right: Order summary */}
        {selectedTableId && (
          <Card className="sticky top-4 h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShoppingCart aria-hidden="true" className="size-5" />
                Resumen del Pedido
              </CardTitle>
            </CardHeader>

            <Separator />

            <CardContent>
              {selectedItems.length === 0 ? (
                <p className="py-4 text-center text-muted-foreground text-sm">
                  Agregue productos al pedido
                </p>
              ) : (
                <ul className="space-y-2">
                  {selectedItems.map((item) => {
                    const product = productMap.get(item.productId);
                    if (!product) {
                      return null;
                    }

                    return (
                      <li
                        className="flex items-center justify-between gap-2 text-sm"
                        key={item.productId}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-muted-foreground">
                            {item.quantity}x
                          </span>
                          <span>{product.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">
                            ${formatPrice(product.price * item.quantity)}
                          </span>
                          <Button
                            aria-label={`Quitar ${product.name}`}
                            onClick={() =>
                              handleProductSelect(item.productId, 0)
                            }
                            size="sm"
                            variant="ghost"
                          >
                            <Trash2
                              aria-hidden="true"
                              className="size-3 text-destructive"
                            />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {selectedItems.length > 0 && (
                <>
                  <Separator className="my-3" />
                  <div className="flex justify-between font-semibold">
                    <span>Total</span>
                    <span>${formatPrice(totalAmount)}</span>
                  </div>
                </>
              )}

              {/* Order notes */}
              <div className="mt-4">
                <label
                  className="mb-1 block font-medium text-sm"
                  htmlFor="order-notes"
                >
                  Notas (opcional)
                </label>
                <textarea
                  className="h-20 w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  id="order-notes"
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Instrucciones especiales..."
                  value={orderNotes}
                />
              </div>
            </CardContent>

            <CardFooter>
              <Button
                className="w-full"
                disabled={selectedItems.length === 0 || createOrder.isPending}
                onClick={handleCreateOrder}
                size="lg"
              >
                {createOrder.isPending ? "Creando..." : "Crear Pedido"}
              </Button>
            </CardFooter>
          </Card>
        )}
      </div>
    </div>
  );
}
