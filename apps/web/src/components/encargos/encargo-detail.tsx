import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Separator } from "@alina/ui/components/separator";
import { OrderFormSkeleton } from "@alina/ui/components/skeletons/order-form-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { useTRPC } from "@/utils/trpc";
import {
  CONFIRMATION_LABEL,
  channelLabel,
  HANDOVER_LABEL,
  PAYMENT_LABEL,
  PaymentSummary,
  PREPARATION_LABEL,
  StateBadge,
} from "./encargo-copy";

export function EncargoDetail({
  basePath,
  encargoId,
}: {
  basePath: "/caja" | "/mesera";
  encargoId: string;
}) {
  const trpc = useTRPC();
  const detailQuery = useQuery(
    trpc.encargos.detail.queryOptions({ id: encargoId })
  );
  const listTo = basePath === "/mesera" ? "/mesera/encargos" : "/caja/encargos";

  if (detailQuery.isLoading) {
    return <OrderFormSkeleton />;
  }

  const encargo = detailQuery.data;
  if (!encargo) {
    return (
      <p className="p-4 text-muted-foreground text-sm">
        Encargo no encontrado.
      </p>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <div className="flex items-center gap-2">
        <Button render={<Link to={listTo} />} variant="ghost">
          <ArrowLeft aria-hidden="true" className="size-4" />
          Encargos
        </Button>
        <h1 className="font-semibold text-lg">{encargo.customerName}</h1>
      </div>
      <div className="flex flex-wrap gap-1">
        <StateBadge label={CONFIRMATION_LABEL} tone="ok" />
        <StateBadge label={PREPARATION_LABEL} tone="wait" />
        <StateBadge label={HANDOVER_LABEL} tone="wait" />
        <StateBadge label={PAYMENT_LABEL} tone="pay" />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Resumen del acuerdo</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <p>
            {encargo.customerName} · {encargo.customerPhone}
          </p>
          <p>
            {encargo.fulfillmentDate} ·{" "}
            {channelLabel(encargo.fulfillmentChannel)}
          </p>
          {encargo.deliveryAddress ? (
            <p>
              {encargo.deliveryAddress}
              {encargo.deliveryDetails ? ` · ${encargo.deliveryDetails}` : ""}
            </p>
          ) : null}
          <Separator />
          {encargo.agreement.lines.map((line) => (
            <div className="flex justify-between gap-3" key={line.orderItemId}>
              <div>
                <p className="font-medium">
                  {line.quantity} × {line.productName}
                </p>
                {line.options.length ? (
                  <p className="text-muted-foreground text-xs">
                    {line.options.map((option) => option.name).join(", ")}
                  </p>
                ) : null}
              </div>
              <p>${formatPrice(line.unitPrice * line.quantity)}</p>
            </div>
          ))}
          <Separator />
          <PaymentSummary
            balance={encargo.payment.balance}
            paidAmount={encargo.payment.paidAmount}
            totalAmount={encargo.payment.totalAmount}
          />
          <p className="text-muted-foreground text-xs">
            Confirmado. Preparación, entrega y cobro se registran en pasos
            posteriores. Este acuerdo no reserva existencias.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Requerimientos futuros</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          {encargo.requirements.length ? (
            encargo.requirements.map((row) => (
              <div className="flex justify-between gap-3" key={row.itemId}>
                <div>
                  <p className="font-medium">{row.itemName}</p>
                  <p className="text-muted-foreground text-xs">
                    Requerido {row.requiredQuantity} · Disponible{" "}
                    {row.availableQuantity} · Sin asignar{" "}
                    {row.allocatedQuantity}
                  </p>
                </div>
                {row.shortageQuantity === "0.000000" ? (
                  <p>Cubierto</p>
                ) : (
                  <p>Faltante {row.shortageQuantity}</p>
                )}
              </div>
            ))
          ) : (
            <p className="text-muted-foreground">
              Este encargo no genera insumos de inventario.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
