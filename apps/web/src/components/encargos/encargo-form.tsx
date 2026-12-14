import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ModifierPickerSheet } from "@alina/ui/components/pos/modifier-picker-sheet";
import type { ModifierSelection } from "@alina/ui/components/pos/modifier-picker-sheet";
import { ProductSelector } from "@alina/ui/components/pos/product-selector";
import type {
  ProductData,
  SelectedItem,
} from "@alina/ui/components/pos/product-selector";
import { Separator } from "@alina/ui/components/separator";
import { OrderFormSkeleton } from "@alina/ui/components/skeletons/order-form-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import { money, PaymentSummary } from "./encargo-copy";

interface EncargoFormProps {
  basePath: "/caja" | "/mesera";
}

interface LineItem {
  key: string;
  modifiers: ModifierSelection[];
  productId: string;
  quantity: number;
}

export function EncargoForm({ basePath }: EncargoFormProps) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const submission = useOperationId();
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [fulfillmentDate, setFulfillmentDate] = useState("");
  const [channel, setChannel] = useState<"pickup" | "delivery">("pickup");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryDetails, setDeliveryDetails] = useState("");
  const [notes, setNotes] = useState("");
  const [simpleItems, setSimpleItems] = useState<SelectedItem[]>([]);
  const [modifiedItems, setModifiedItems] = useState<LineItem[]>([]);
  const [pickerProduct, setPickerProduct] = useState<ProductData | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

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
        .filter((row) => row.categoryId === cat.id)
        .map((row) => ({
          id: row.id,
          name: row.name,
          price: row.price,
          image: row.image,
          isAvailable: row.isAvailable,
          stockCount: row.stockCount,
          availableUnits: row.availableUnits,
          inventoryPolicy: row.inventoryPolicy,
          recipeStatus: row.recipeStatus,
          lowStockThreshold: row.lowStockThreshold,
          modifierGroups: (row.modifierGroups ?? [])
            .filter((group) => group.isActive)
            .map((group) => ({
              id: group.id,
              name: group.name,
              minSelect: group.minSelect,
              maxSelect: group.maxSelect,
              modifiers: group.modifiers.map((modifier) => ({
                id: modifier.id,
                name: modifier.name,
                priceDelta: modifier.priceDelta,
                isAvailable: modifier.isAvailable,
              })),
            })),
        })),
    }));
  }, [categoriesQuery.data, productsQuery.data]);

  const productMap = useMemo(
    () => new Map((productsQuery.data ?? []).map((row) => [row.id, row])),
    [productsQuery.data]
  );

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

  const totalAmount = useMemo(() => {
    let total = 0;
    for (const item of simpleItems) {
      const offering = productMap.get(item.productId);
      if (offering) {
        total += offering.price * item.quantity;
      }
    }
    for (const item of modifiedItems) {
      const offering = productMap.get(item.productId);
      if (!offering) {
        continue;
      }
      let unitPrice = offering.price;
      for (const modifier of item.modifiers) {
        unitPrice += modifier.priceDelta;
      }
      total += unitPrice * item.quantity;
    }
    return total;
  }, [simpleItems, modifiedItems, productMap]);

  const confirm = useMutation(
    trpc.encargos.confirm.mutationOptions({
      onSuccess: (data) => {
        submission.reset();
        toast.success("Encargo confirmado sin abono");
        void queryClient.invalidateQueries({
          queryKey: trpc.encargos.list.queryKey(),
        });
        if (basePath === "/mesera") {
          void navigate({
            to: "/mesera/encargo/$encargoId",
            params: { encargoId: data.id },
          });
          return;
        }
        void navigate({
          to: "/caja/encargo/$encargoId",
          params: { encargoId: data.id },
        });
      },
      onError: (error) => {
        toast.error(`No se pudo confirmar el encargo: ${error.message}`);
      },
    })
  );

  const header = (
    <PageHeader
      actions={
        <Button
          render={
            <Link
              to={
                basePath === "/mesera" ? "/mesera/encargos" : "/caja/encargos"
              }
            />
          }
          variant="outline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Encargos
        </Button>
      }
      description="Datos del cliente, fecha de entrega y productos. Se confirma sin abono."
      title="Nuevo encargo"
    />
  );

  if (categoriesQuery.isLoading || productsQuery.isLoading) {
    return (
      <Page>
        {header}
        <OrderFormSkeleton />
      </Page>
    );
  }

  const handleConfirm = () => {
    const items = [
      ...simpleItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
      ...modifiedItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        modifiers: item.modifiers.map((modifier) => ({
          modifierId: modifier.modifierId,
        })),
      })),
    ];
    const payload = {
      customerName,
      customerPhone,
      fulfillmentDate,
      fulfillmentChannel: channel,
      deliveryAddress:
        channel === "delivery" ? deliveryAddress || undefined : undefined,
      deliveryDetails:
        channel === "delivery" ? deliveryDetails || undefined : undefined,
      notes: notes || undefined,
      items,
    };
    confirm.mutate({
      ...payload,
      operationId: submission.forPayload(payload),
    });
  };

  return (
    <Page>
      {header}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>Cliente y entrega</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="encargo-name">Nombre del cliente</Label>
              <Input
                autoComplete="name"
                id="encargo-name"
                onChange={(event) => setCustomerName(event.target.value)}
                value={customerName}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="encargo-phone">Teléfono</Label>
              <Input
                autoComplete="tel"
                id="encargo-phone"
                inputMode="tel"
                onChange={(event) => setCustomerPhone(event.target.value)}
                type="tel"
                value={customerPhone}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="encargo-date">Fecha de cumplimiento</Label>
              <Input
                id="encargo-date"
                onChange={(event) => setFulfillmentDate(event.target.value)}
                type="date"
                value={fulfillmentDate}
              />
            </div>
            <fieldset className="grid gap-2">
              <legend className="text-xs font-medium">Entrega</legend>
              <div className="flex flex-wrap gap-2">
                <Button
                  aria-pressed={channel === "pickup"}
                  onClick={() => setChannel("pickup")}
                  type="button"
                  variant={channel === "pickup" ? "default" : "outline"}
                >
                  Recoger en tienda
                </Button>
                <Button
                  aria-pressed={channel === "delivery"}
                  onClick={() => setChannel("delivery")}
                  type="button"
                  variant={channel === "delivery" ? "default" : "outline"}
                >
                  Domicilio
                </Button>
              </div>
            </fieldset>
            {channel === "delivery" ? (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="encargo-address">Dirección</Label>
                  <Input
                    id="encargo-address"
                    onChange={(event) => setDeliveryAddress(event.target.value)}
                    value={deliveryAddress}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="encargo-details">Detalles de entrega</Label>
                  <Input
                    id="encargo-details"
                    onChange={(event) => setDeliveryDetails(event.target.value)}
                    value={deliveryDetails}
                  />
                </div>
              </>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="encargo-notes">Notas</Label>
              <Input
                id="encargo-notes"
                onChange={(event) => setNotes(event.target.value)}
                value={notes}
              />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Acuerdo</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <PaymentSummary
              balance={totalAmount}
              paidAmount={0}
              totalAmount={totalAmount}
            />
            <p className="text-muted-foreground text-xs">
              Se confirma sin abono. El registro de pagos no forma parte de esta
              toma del encargo.
            </p>
            {modifiedItems.map((item) => {
              const offering = productMap.get(item.productId);
              return (
                <div
                  className="flex items-start justify-between gap-2 text-sm"
                  key={item.key}
                >
                  <div>
                    <p className="font-medium">{offering?.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {item.modifiers
                        .map((modifier) => modifier.name)
                        .join(", ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="whitespace-nowrap tabular-nums">
                      {item.quantity} × ${formatPrice(offering?.price ?? 0)}
                    </span>
                    <Button
                      aria-label="Quitar producto"
                      onClick={() =>
                        setModifiedItems((prev) =>
                          prev.filter((row) => row.key !== item.key)
                        )
                      }
                      size="icon"
                      variant="ghost"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
            <Separator />
            <Button
              disabled={confirm.isPending}
              onClick={handleConfirm}
              type="button"
            >
              Confirmar sin abono · {money(totalAmount)}
            </Button>
          </CardContent>
        </Card>
      </div>
      <ProductSelector
        allowUncoveredDemand
        categories={categoriesWithProducts}
        onModifierProduct={(product) => {
          setPickerProduct(product);
          setPickerOpen(true);
        }}
        onProductSelect={handleProductSelect}
        selectedItems={simpleItems}
      />
      {pickerProduct ? (
        <ModifierPickerSheet
          groups={pickerProduct.modifierGroups}
          onConfirm={(selections) => {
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
          }}
          onOpenChange={setPickerOpen}
          open={pickerOpen}
          product={{
            id: pickerProduct.id,
            name: pickerProduct.name,
            price: pickerProduct.price,
          }}
        />
      ) : null}
    </Page>
  );
}
