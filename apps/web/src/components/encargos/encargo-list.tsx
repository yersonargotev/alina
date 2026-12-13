import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { useTRPC } from "@/utils/trpc";

import {
  CANCELLED_LABEL,
  CONFIRMATION_LABEL,
  channelLabel,
  EXCESS_LABEL,
  handoverLabel,
  handoverTone,
  PaymentSummary,
  paymentLabel,
  paymentTone,
  preparationLabel,
  preparationTone,
  REFUND_PENDING_LABEL,
  RETAINED_LABEL,
  StateBadge,
} from "./encargo-copy";

function EncargoStateBadges({
  cancellation,
  handover,
  payment,
  preparation,
  refundAuthorization,
}: {
  cancellation: { status: "active" | "cancelled" };
  handover: { status: "pending" | "dispatched" | "completed" };
  payment: {
    excessAmount: number;
    retainedAmount: number;
    status: "unpaid" | "partial" | "paid";
  };
  preparation: {
    covered: boolean;
    status: "pending" | "scheduled" | "in_progress" | "ready";
  };
  refundAuthorization: { status: "pending" | "executed" | "superseded" } | null;
}) {
  const cancelled = cancellation.status === "cancelled";
  let moneyBadge = (
    <StateBadge
      label={paymentLabel(payment.status)}
      tone={paymentTone(payment.status)}
    />
  );
  if (refundAuthorization?.status === "pending") {
    moneyBadge = <StateBadge label={REFUND_PENDING_LABEL} tone="pay" />;
  } else if (payment.excessAmount > 0) {
    moneyBadge = <StateBadge label={EXCESS_LABEL} tone="pay" />;
  } else if (payment.retainedAmount > 0) {
    moneyBadge = <StateBadge label={RETAINED_LABEL} tone="ok" />;
  }
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <StateBadge label={CONFIRMATION_LABEL} tone="ok" />
      {cancelled ? (
        <StateBadge label={CANCELLED_LABEL} tone="stop" />
      ) : (
        <StateBadge
          label={preparationLabel(preparation.status, preparation.covered)}
          tone={preparationTone(preparation.status, preparation.covered)}
        />
      )}
      {cancelled ? null : (
        <StateBadge
          label={handoverLabel(handover.status)}
          tone={handoverTone(handover.status)}
        />
      )}
      {moneyBadge}
    </div>
  );
}

function detailPath(basePath: "/caja" | "/mesera" | "/cocina") {
  if (basePath === "/mesera") {
    return "/mesera/encargo/$encargoId" as const;
  }
  if (basePath === "/caja") {
    return "/caja/encargo/$encargoId" as const;
  }
  return "/cocina/encargo/$encargoId" as const;
}

export function EncargoList({
  basePath,
}: {
  basePath: "/caja" | "/mesera" | "/cocina";
}) {
  const trpc = useTRPC();
  const listQuery = useQuery(trpc.encargos.list.queryOptions());
  const newTo =
    basePath === "/mesera" ? "/mesera/nuevo-encargo" : "/caja/nuevo-encargo";

  if (listQuery.isLoading) {
    return <CardGridSkeleton />;
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Encargos</h1>
        {basePath === "/cocina" ? null : (
          <Button render={<Link to={newTo} />}>
            <Plus aria-hidden="true" className="size-4" />
            Nuevo encargo
          </Button>
        )}
      </div>
      {listQuery.data?.length ? (
        <div className="grid gap-3">
          {listQuery.data.map((row) => {
            const detailTo = detailPath(basePath);
            return (
              <Link
                className="focus-visible:ring-ring block rounded-lg focus-visible:ring-2 focus-visible:outline-none"
                key={row.id}
                params={{ encargoId: row.id }}
                to={detailTo}
              >
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-base">
                        {row.customerName}
                      </CardTitle>
                      <p className="text-muted-foreground text-sm">
                        {row.customerPhone} · {row.fulfillmentDate} ·{" "}
                        {channelLabel(row.fulfillmentChannel)}
                      </p>
                    </div>
                    <EncargoStateBadges
                      cancellation={row.cancellation}
                      handover={row.handover}
                      payment={row.payment}
                      preparation={row.preparation}
                      refundAuthorization={row.refundAuthorization}
                    />
                  </CardHeader>
                  <CardContent>
                    <PaymentSummary
                      allocatedAmount={row.payment.allocatedAmount}
                      balance={row.payment.balance}
                      collectedAmount={row.payment.collectedAmount}
                      excessAmount={row.payment.excessAmount}
                      paidAmount={row.payment.paidAmount}
                      refundedAmount={row.payment.refundedAmount}
                      retainedAmount={row.payment.retainedAmount}
                      totalAmount={row.payment.totalAmount}
                    />
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          No hay encargos confirmados.
        </p>
      )}
    </div>
  );
}
