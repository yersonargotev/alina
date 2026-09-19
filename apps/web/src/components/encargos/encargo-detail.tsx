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
import type { ReactNode } from "react";

import { useTRPC } from "@/utils/trpc";
import {
  CONFIRMATION_LABEL,
  channelLabel,
  HANDOVER_LABEL,
  PAYMENT_LABEL,
  PaymentSummary,
  preparationLabel,
  preparationTone,
  StateBadge,
} from "./encargo-copy";
import {
  EncargoLots,
  EncargoProductions,
  EncargoRequirements,
} from "./encargo-progress";

function listPath(basePath: "/caja" | "/mesera" | "/cocina") {
  if (basePath === "/mesera") {
    return "/mesera/encargos" as const;
  }
  if (basePath === "/caja") {
    return "/caja/encargos" as const;
  }
  return "/cocina/encargos" as const;
}

export function EncargoDetail({
  basePath,
  encargoId,
  actions,
}: {
  actions?: ReactNode;
  basePath: "/caja" | "/mesera" | "/cocina";
  encargoId: string;
}) {
  const trpc = useTRPC();
  const detailQuery = useQuery(
    trpc.encargos.detail.queryOptions({ id: encargoId })
  );
  const listTo = listPath(basePath);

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
        <StateBadge
          label={preparationLabel(
            encargo.preparation.status,
            encargo.preparation.covered
          )}
          tone={preparationTone(
            encargo.preparation.status,
            encargo.preparation.covered
          )}
        />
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
            {encargo.preparation.status === "pending"
              ? "Confirmado. La programación en cocina reserva existencias."
              : `Preparación ${preparationLabel(encargo.preparation.status, encargo.preparation.covered).toLowerCase()}. Entrega y cobro se registran en pasos posteriores.`}
          </p>
        </CardContent>
      </Card>
      {actions}
      <EncargoRequirements encargo={encargo} />
      <EncargoLots encargo={encargo} />
      <EncargoProductions encargo={encargo} />
    </div>
  );
}
